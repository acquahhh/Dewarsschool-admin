
-- 1. teacher_assignments
CREATE TABLE IF NOT EXISTS public.teacher_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (teacher_id, class_id, subject_id)
);

ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage assignments" ON public.teacher_assignments
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Teachers view their assignments" ON public.teacher_assignments
  FOR SELECT TO authenticated
  USING (
    public.is_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.teachers t
      WHERE t.id = teacher_assignments.teacher_id AND t.user_id = auth.uid()
    )
  );

-- 2. helper: can this user (teacher) edit results for class+subject?
CREATE OR REPLACE FUNCTION public.teacher_can_edit_result(_user_id uuid, _class_id uuid, _subject_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.is_admin(_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.teacher_assignments ta
      JOIN public.teachers t ON t.id = ta.teacher_id
      WHERE t.user_id = _user_id
        AND ta.class_id = _class_id
        AND ta.subject_id = _subject_id
    );
$$;

-- 3. tighten results RLS
DROP POLICY IF EXISTS "Staff manage results" ON public.results;

CREATE POLICY "Admins manage all results" ON public.results
  FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Teachers insert assigned results" ON public.results
  FOR INSERT TO authenticated
  WITH CHECK (public.teacher_can_edit_result(auth.uid(), class_id, subject_id));

CREATE POLICY "Teachers update assigned results" ON public.results
  FOR UPDATE TO authenticated
  USING (public.teacher_can_edit_result(auth.uid(), class_id, subject_id))
  WITH CHECK (public.teacher_can_edit_result(auth.uid(), class_id, subject_id));

-- 4. classes flag + bills paid_at
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.bills ADD COLUMN IF NOT EXISTS paid_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_bills_student_type_status ON public.bills (student_id, bill_type, status);
CREATE INDEX IF NOT EXISTS idx_students_class ON public.students (current_class_id);
CREATE INDEX IF NOT EXISTS idx_results_class_subject ON public.results (class_id, subject_id);

-- mark bill paid_at when fully paid
CREATE OR REPLACE FUNCTION public.set_bill_paid_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' THEN
    NEW.paid_at := now();
  ELSIF NEW.status <> 'paid' THEN
    NEW.paid_at := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_bills_paid_at ON public.bills;
CREATE TRIGGER trg_bills_paid_at
  BEFORE UPDATE ON public.bills
  FOR EACH ROW EXECUTE FUNCTION public.set_bill_paid_at();

-- 5. seed classes (idempotent)
INSERT INTO public.classes (name, grade_level)
SELECT v.name, v.grade FROM (VALUES
  ('Nursery 1','Nursery'),('Nursery 2','Nursery'),
  ('KG 1','Kindergarten'),('KG 2','Kindergarten'),
  ('Primary 1','Primary'),('Primary 2','Primary'),('Primary 3','Primary'),
  ('Primary 4','Primary'),('Primary 5','Primary'),('Primary 6','Primary'),
  ('JHS 1','JHS'),('JHS 2','JHS'),('JHS 3','JHS')
) AS v(name, grade)
WHERE NOT EXISTS (SELECT 1 FROM public.classes c WHERE c.name = v.name);

-- 6. seed subjects (idempotent)
INSERT INTO public.subjects (name, code)
SELECT v.name, v.code FROM (VALUES
  ('English Language','ENG'),
  ('Mathematics','MATH'),
  ('Integrated Science','SCI'),
  ('Social Studies','SOC'),
  ('Information & Communications Technology','ICT'),
  ('Religious & Moral Education','RME'),
  ('Creative Arts','CRA'),
  ('Ghanaian Language','GHA'),
  ('French','FRE')
) AS v(name, code)
WHERE NOT EXISTS (SELECT 1 FROM public.subjects s WHERE s.name = v.name);
