-- Weekly class assessments, result approval, report-card release to parents,
-- and admin account helpers that work without a service-role key.
-- Safe to run more than once.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ============ 1. Parent WhatsApp number ============
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS parent_whatsapp text;
UPDATE public.students
   SET parent_whatsapp = parent_phone
 WHERE parent_whatsapp IS NULL AND parent_phone IS NOT NULL AND parent_phone <> '';

-- ============ 2. One result per student / subject / term ============
DELETE FROM public.results r
 USING public.results r2
 WHERE r.student_id = r2.student_id
   AND r.subject_id = r2.subject_id
   AND r.trimester = r2.trimester
   AND r.academic_year = r2.academic_year
   AND (r.updated_at < r2.updated_at OR (r.updated_at = r2.updated_at AND r.id < r2.id));

CREATE UNIQUE INDEX IF NOT EXISTS results_student_subject_term_uniq
  ON public.results (student_id, subject_id, trimester, academic_year);

-- ============ 3. Approval workflow on results ============
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft';
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS approved_by uuid;
ALTER TABLE public.results ADD COLUMN IF NOT EXISTS approved_at timestamptz;
DO $$ BEGIN
  ALTER TABLE public.results ADD CONSTRAINT results_status_check
    CHECK (status IN ('draft', 'submitted', 'approved'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.grade_for(_score numeric)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _score >= 80 THEN 'A'
    WHEN _score >= 70 THEN 'B'
    WHEN _score >= 60 THEN 'C'
    WHEN _score >= 50 THEN 'D'
    WHEN _score >= 40 THEN 'E'
    ELSE 'F'
  END
$$;

CREATE OR REPLACE FUNCTION public.results_before_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _admin boolean := public.is_admin(auth.uid());
BEGIN
  IF NOT _admin THEN
    IF TG_OP = 'UPDATE' AND OLD.status = 'approved' THEN
      RAISE EXCEPTION 'These results have been approved. Ask the administrator to return them before making changes.';
    END IF;
    IF NEW.status = 'approved' THEN
      RAISE EXCEPTION 'Only an administrator can approve results.';
    END IF;
  END IF;

  NEW.grade := public.grade_for(COALESCE(NEW.class_assessment, 0) + COALESCE(NEW.exam_score, 0));

  IF NEW.teacher_id IS NULL THEN
    SELECT id INTO NEW.teacher_id FROM public.teachers WHERE user_id = auth.uid() LIMIT 1;
  END IF;

  IF NEW.status = 'submitted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'submitted') THEN
    NEW.submitted_at := now();
  END IF;
  IF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    NEW.approved_at := now();
    NEW.approved_by := auth.uid();
  ELSIF NEW.status <> 'approved' THEN
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_results_before_write ON public.results;
CREATE TRIGGER trg_results_before_write
  BEFORE INSERT OR UPDATE ON public.results
  FOR EACH ROW EXECUTE FUNCTION public.results_before_write();

-- Recompute grades on existing rows.
UPDATE public.results
   SET grade = public.grade_for(COALESCE(class_assessment, 0) + COALESCE(exam_score, 0));

-- ============ 4. Weekly class assessments ============
CREATE TABLE IF NOT EXISTS public.weekly_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  trimester text NOT NULL,
  academic_year text NOT NULL,
  week_no int NOT NULL CHECK (week_no BETWEEN 1 AND 20),
  score numeric(6,2) NOT NULL CHECK (score >= 0),
  max_score numeric(6,2) NOT NULL DEFAULT 10 CHECK (max_score > 0),
  recorded_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weekly_score_within_max CHECK (score <= max_score),
  CONSTRAINT weekly_assessments_uniq UNIQUE (student_id, subject_id, trimester, academic_year, week_no)
);
CREATE INDEX IF NOT EXISTS idx_weekly_class_subject_term
  ON public.weekly_assessments (class_id, subject_id, trimester, academic_year);

ALTER TABLE public.weekly_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Weekly viewable by staff or own student" ON public.weekly_assessments;
CREATE POLICY "Weekly viewable by staff or own student" ON public.weekly_assessments
  FOR SELECT TO authenticated
  USING (
    public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.students s WHERE s.id = weekly_assessments.student_id AND s.user_id = auth.uid())
  );
DROP POLICY IF EXISTS "Assigned teachers insert weekly" ON public.weekly_assessments;
CREATE POLICY "Assigned teachers insert weekly" ON public.weekly_assessments
  FOR INSERT TO authenticated
  WITH CHECK (public.teacher_can_edit_result(auth.uid(), class_id, subject_id));
DROP POLICY IF EXISTS "Assigned teachers update weekly" ON public.weekly_assessments;
CREATE POLICY "Assigned teachers update weekly" ON public.weekly_assessments
  FOR UPDATE TO authenticated
  USING (public.teacher_can_edit_result(auth.uid(), class_id, subject_id))
  WITH CHECK (public.teacher_can_edit_result(auth.uid(), class_id, subject_id));
DROP POLICY IF EXISTS "Assigned teachers delete weekly" ON public.weekly_assessments;
CREATE POLICY "Assigned teachers delete weekly" ON public.weekly_assessments
  FOR DELETE TO authenticated
  USING (public.teacher_can_edit_result(auth.uid(), class_id, subject_id));

DROP TRIGGER IF EXISTS trg_weekly_touch ON public.weekly_assessments;
CREATE TRIGGER trg_weekly_touch BEFORE UPDATE ON public.weekly_assessments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- The weekly average fills the class-assessment part of the result (out of 40).
CREATE OR REPLACE FUNCTION public.sync_class_assessment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.weekly_assessments;
  ca numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;

  SELECT round(avg(w.score / w.max_score) * 40, 2) INTO ca
    FROM public.weekly_assessments w
   WHERE w.student_id = r.student_id AND w.subject_id = r.subject_id
     AND w.trimester = r.trimester AND w.academic_year = r.academic_year;

  INSERT INTO public.results (student_id, subject_id, class_id, trimester, academic_year, class_assessment)
  VALUES (r.student_id, r.subject_id, r.class_id, r.trimester, r.academic_year, COALESCE(ca, 0))
  ON CONFLICT (student_id, subject_id, trimester, academic_year)
  DO UPDATE SET class_assessment = EXCLUDED.class_assessment,
                class_id = COALESCE(public.results.class_id, EXCLUDED.class_id);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_weekly_sync ON public.weekly_assessments;
CREATE TRIGGER trg_weekly_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.weekly_assessments
  FOR EACH ROW EXECUTE FUNCTION public.sync_class_assessment();

-- ============ 5. Releasing report cards to parents ============
CREATE TABLE IF NOT EXISTS public.result_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  trimester text NOT NULL,
  academic_year text NOT NULL,
  token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT result_releases_uniq UNIQUE (student_id, trimester, academic_year)
);
ALTER TABLE public.result_releases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage releases" ON public.result_releases;
CREATE POLICY "Admins manage releases" ON public.result_releases FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

CREATE TABLE IF NOT EXISTS public.result_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id uuid NOT NULL REFERENCES public.result_releases(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  recipient text NOT NULL,
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'manual')),
  error text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_result_deliveries_release ON public.result_deliveries (release_id);
ALTER TABLE public.result_deliveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage deliveries" ON public.result_deliveries;
CREATE POLICY "Admins manage deliveries" ON public.result_deliveries FOR ALL TO authenticated
  USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- Outstanding fees for a student (sum of unpaid balances).
CREATE OR REPLACE FUNCTION public.student_balance(_student_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(GREATEST(amount - amount_paid, 0)), 0)
    FROM public.bills WHERE student_id = _student_id
$$;
REVOKE EXECUTE ON FUNCTION public.student_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_balance(uuid) TO authenticated;

-- What a parent sees when they open the link. Withheld while fees are owed.
CREATE OR REPLACE FUNCTION public.get_report_card(_token uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rel public.result_releases;
  stu public.students;
  cls_id uuid;
  subjects_json jsonb;
  overall_pos int;
  overall_n int;
  remarks text;
BEGIN
  SELECT * INTO rel FROM public.result_releases WHERE token = _token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF public.student_balance(rel.student_id) > 0 THEN
    RETURN jsonb_build_object('found', true, 'withheld', true);
  END IF;

  SELECT * INTO stu FROM public.students WHERE id = rel.student_id;

  SELECT r.class_id INTO cls_id FROM public.results r
   WHERE r.student_id = rel.student_id AND r.trimester = rel.trimester
     AND r.academic_year = rel.academic_year AND r.status = 'approved'
     AND r.class_id IS NOT NULL
   LIMIT 1;
  cls_id := COALESCE(cls_id, stu.current_class_id);

  WITH term AS (
    SELECT r.* FROM public.results r
     WHERE r.trimester = rel.trimester AND r.academic_year = rel.academic_year
       AND r.status = 'approved' AND r.class_id = cls_id
  ),
  ranked AS (
    SELECT t.*,
           rank() OVER (PARTITION BY t.subject_id ORDER BY t.total_score DESC) AS pos,
           count(*) OVER (PARTITION BY t.subject_id) AS of_n
      FROM term t
  )
  SELECT jsonb_agg(jsonb_build_object(
           'subject', sj.name,
           'class_assessment', k.class_assessment,
           'exam_score', k.exam_score,
           'total', k.total_score,
           'grade', k.grade,
           'position', k.pos,
           'of', k.of_n,
           'remarks', k.teacher_remarks
         ) ORDER BY sj.name)
    INTO subjects_json
    FROM ranked k JOIN public.subjects sj ON sj.id = k.subject_id
   WHERE k.student_id = rel.student_id;

  SELECT o.pos, o.n INTO overall_pos, overall_n FROM (
    SELECT r.student_id,
           rank() OVER (ORDER BY avg(r.total_score) DESC) AS pos,
           count(*) OVER () AS n
      FROM public.results r
     WHERE r.trimester = rel.trimester AND r.academic_year = rel.academic_year
       AND r.status = 'approved' AND r.class_id = cls_id
     GROUP BY r.student_id
  ) o WHERE o.student_id = rel.student_id;

  SELECT r.principal_remarks INTO remarks FROM public.results r
   WHERE r.student_id = rel.student_id AND r.trimester = rel.trimester
     AND r.academic_year = rel.academic_year AND r.principal_remarks IS NOT NULL
   LIMIT 1;

  RETURN jsonb_build_object(
    'found', true,
    'withheld', false,
    'trimester', rel.trimester,
    'academic_year', rel.academic_year,
    'student', jsonb_build_object(
      'full_name', stu.full_name,
      'student_id', stu.student_id,
      'photo_url', stu.photo_url,
      'class_name', (SELECT name FROM public.classes WHERE id = cls_id)
    ),
    'results', COALESCE(subjects_json, '[]'::jsonb),
    'overall_position', overall_pos,
    'class_size', overall_n,
    'principal_remarks', remarks
  );
END $$;
GRANT EXECUTE ON FUNCTION public.get_report_card(uuid) TO anon, authenticated;

-- ============ 6. Admin account helpers (no service-role key needed) ============
CREATE OR REPLACE FUNCTION public.admin_set_user_password(_user_id uuid, _password text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can reset passwords';
  END IF;
  IF public.has_role(_user_id, 'super_admin') AND NOT public.has_role(auth.uid(), 'super_admin') THEN
    RAISE EXCEPTION 'Only a super administrator can reset this account';
  END IF;
  IF length(_password) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters';
  END IF;
  UPDATE auth.users
     SET encrypted_password = extensions.crypt(_password, extensions.gen_salt('bf')),
         updated_at = now()
   WHERE id = _user_id;
END $$;

CREATE OR REPLACE FUNCTION public.admin_confirm_user(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can confirm accounts';
  END IF;
  UPDATE auth.users SET email_confirmed_at = COALESCE(email_confirmed_at, now()) WHERE id = _user_id;
END $$;

CREATE OR REPLACE FUNCTION public.admin_delete_user(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can delete accounts';
  END IF;
  IF _user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot delete your own account';
  END IF;
  IF public.has_role(_user_id, 'super_admin') THEN
    RAISE EXCEPTION 'A super administrator account cannot be deleted here';
  END IF;
  DELETE FROM auth.users WHERE id = _user_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_set_user_password(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_confirm_user(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_password(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_confirm_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

-- ============ 7. Fix: adding a tuition bill failed ============
-- The CASE produced text, which Postgres will not assign to the bill_status_t enum.
CREATE OR REPLACE FUNCTION public.sync_tuition_on_bill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_outstanding boolean; v_any_paid boolean;
BEGIN
  IF NEW.bill_type <> 'tuition' THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(amount - amount_paid), 0) > 0,
         COALESCE(SUM(amount_paid), 0) > 0
    INTO v_outstanding, v_any_paid
    FROM public.bills WHERE student_id = NEW.student_id AND bill_type = 'tuition';
  UPDATE public.students SET tuition_status =
    (CASE WHEN v_outstanding THEN (CASE WHEN v_any_paid THEN 'partial' ELSE 'unpaid' END)
          ELSE 'paid' END)::public.bill_status_t
   WHERE id = NEW.student_id;
  RETURN NEW;
END $$;
