-- Staff records, salary history, and HR letters / payslips delivered to staff.
-- Safe to run more than once.

-- ============ 1. More details on each staff member ============
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS position text;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS emergency_contact_name text;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS emergency_contact_phone text;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS emergency_contact_relation text;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS contract_type text;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS contract_start date;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS contract_end date;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS left_on date;

-- ============ 2. Salary history ============
CREATE TABLE IF NOT EXISTS public.salary_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  old_salary numeric(12,2),
  new_salary numeric(12,2),
  effective_date date NOT NULL DEFAULT current_date,
  reason text,
  changed_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_salary_changes_teacher ON public.salary_changes (teacher_id, effective_date);
ALTER TABLE public.salary_changes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read salary changes" ON public.salary_changes;
CREATE POLICY "Admins read salary changes" ON public.salary_changes
  FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid())
         OR EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = salary_changes.teacher_id AND t.user_id = auth.uid()));

-- Every change to a salary is recorded. The reason and date can be passed with
-- set_config('app.salary_reason' / 'app.salary_effective', ..., true) in the same transaction.
CREATE OR REPLACE FUNCTION public.record_salary_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.salary IS DISTINCT FROM OLD.salary THEN
    INSERT INTO public.salary_changes (teacher_id, old_salary, new_salary, effective_date, reason, changed_by)
    VALUES (NEW.id, OLD.salary, NEW.salary,
            COALESCE(NULLIF(current_setting('app.salary_effective', true), '')::date, current_date),
            NULLIF(current_setting('app.salary_reason', true), ''),
            auth.uid());
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_teachers_salary_history ON public.teachers;
CREATE TRIGGER trg_teachers_salary_history AFTER UPDATE OF salary ON public.teachers
  FOR EACH ROW EXECUTE FUNCTION public.record_salary_change();

-- Change a salary with a reason and date in one step (used by "Top up salary").
CREATE OR REPLACE FUNCTION public.set_staff_salary(_teacher_id uuid, _salary numeric, _effective date, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an administrator can change salaries.';
  END IF;
  IF _salary IS NULL OR _salary < 0 THEN
    RAISE EXCEPTION 'Enter a valid salary.';
  END IF;
  PERFORM set_config('app.salary_reason', COALESCE(_reason, ''), true);
  PERFORM set_config('app.salary_effective', COALESCE(_effective, current_date)::text, true);
  UPDATE public.teachers SET salary = _salary WHERE id = _teacher_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff member not found.'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_staff_salary(uuid, numeric, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_staff_salary(uuid, numeric, date, text) TO authenticated;

-- The starting salary of existing staff counts as their first entry.
INSERT INTO public.salary_changes (teacher_id, old_salary, new_salary, effective_date, reason, changed_by)
SELECT t.id, NULL, t.salary, COALESCE(t.employment_date, t.created_at::date), 'Starting salary', NULL
  FROM public.teachers t
 WHERE t.salary IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.salary_changes c WHERE c.teacher_id = t.id);

-- ============ 3. Letters and payslips delivered to staff ============
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS teacher_id uuid REFERENCES public.teachers(id) ON DELETE SET NULL;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS letter_date date;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS details jsonb;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS emailed_to text;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS email_error text;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS portal_at timestamptz;
ALTER TABLE public.letters ADD COLUMN IF NOT EXISTS read_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_letters_teacher ON public.letters (teacher_id, created_at DESC);

DROP POLICY IF EXISTS "Staff read own letters" ON public.letters;
CREATE POLICY "Staff read own letters" ON public.letters
  FOR SELECT TO authenticated
  USING (portal_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = letters.teacher_id AND t.user_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.mark_letter_read(_letter_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.letters l SET read_at = COALESCE(l.read_at, now())
   WHERE l.id = _letter_id
     AND EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = l.teacher_id AND t.user_id = auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.mark_letter_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_letter_read(uuid) TO authenticated;

-- A letter put on the portal also shows as a notification for that staff member.
CREATE OR REPLACE FUNCTION public.notify_letter()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid;
BEGIN
  IF NEW.portal_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.portal_at IS NULL) THEN
    SELECT user_id INTO uid FROM public.teachers WHERE id = NEW.teacher_id;
    IF uid IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, title, body)
      VALUES (uid, COALESCE(NEW.subject, 'New letter from the school office'),
              'Open My letters in the portal to read it.');
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_letters_notify ON public.letters;
CREATE TRIGGER trg_letters_notify AFTER INSERT OR UPDATE OF portal_at ON public.letters
  FOR EACH ROW EXECUTE FUNCTION public.notify_letter();

SELECT 'staff with salary history' AS step, count(DISTINCT teacher_id) FROM public.salary_changes;
