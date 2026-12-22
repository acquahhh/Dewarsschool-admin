-- Results review workflow and a permanent report card archive.
--   * Teachers enter class scores and exam scores, then submit. Administrators only approve
--     or return (decline) what the teacher submitted, with a reason the teacher sees.
--   * A teacher can leave a note for the administrator when submitting a subject.
--   * Every approved report card is copied to report_card_archive and kept, even if the
--     student or class is later removed.
-- Safe to run more than once.

-- ============ 1. "returned" status ============
ALTER TABLE public.results DROP CONSTRAINT IF EXISTS results_status_check;
ALTER TABLE public.results ADD CONSTRAINT results_status_check
  CHECK (status IN ('draft', 'submitted', 'approved', 'returned'));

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
    IF NEW.status = 'returned' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'returned') THEN
      RAISE EXCEPTION 'Only an administrator can return results.';
    END IF;
  ELSIF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('submitted', 'approved')) THEN
    RAISE EXCEPTION 'Only results the teacher has submitted can be approved.';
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

-- ============ 2. Submission notes and review decisions, one per class / subject / term ============
CREATE TABLE IF NOT EXISTS public.result_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  trimester text NOT NULL,
  academic_year text NOT NULL,
  teacher_note text,
  submitted_by uuid,
  submitted_at timestamptz,
  decision text CHECK (decision IN ('approved', 'returned')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  CONSTRAINT result_reviews_uniq UNIQUE (class_id, subject_id, trimester, academic_year)
);
ALTER TABLE public.result_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read result reviews" ON public.result_reviews;
CREATE POLICY "Staff read result reviews" ON public.result_reviews
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
-- Writes go through the two functions below.

-- The teacher submits a subject: their note is saved and any earlier decision is cleared.
CREATE OR REPLACE FUNCTION public.save_submission_note(
  _class_id uuid, _subject_id uuid, _trimester text, _academic_year text, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.is_admin(auth.uid()) OR public.teacher_can_edit_result(auth.uid(), _class_id, _subject_id)) THEN
    RAISE EXCEPTION 'You are not assigned to this class and subject.';
  END IF;
  INSERT INTO public.result_reviews (class_id, subject_id, trimester, academic_year, teacher_note, submitted_by, submitted_at)
  VALUES (_class_id, _subject_id, _trimester, _academic_year, NULLIF(btrim(_note), ''), auth.uid(), now())
  ON CONFLICT (class_id, subject_id, trimester, academic_year) DO UPDATE
    SET teacher_note = EXCLUDED.teacher_note, submitted_by = EXCLUDED.submitted_by,
        submitted_at = EXCLUDED.submitted_at, decision = NULL;
END $$;

-- The administrator approves the submitted results of a subject, or returns them with a reason.
CREATE OR REPLACE FUNCTION public.review_subject_results(
  _class_id uuid, _subject_id uuid, _trimester text, _academic_year text, _decision text, _note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an administrator can review results.';
  END IF;
  IF _decision NOT IN ('approved', 'returned') THEN
    RAISE EXCEPTION 'Unknown decision %', _decision;
  END IF;
  IF _decision = 'returned' AND NULLIF(btrim(_note), '') IS NULL THEN
    RAISE EXCEPTION 'Tell the teacher why the results are being returned.';
  END IF;

  UPDATE public.results r
     SET status = _decision
    FROM public.students s
   WHERE s.id = r.student_id
     AND r.subject_id = _subject_id AND r.trimester = _trimester AND r.academic_year = _academic_year
     AND COALESCE(r.class_id, s.current_class_id) = _class_id
     AND r.status = ANY (CASE WHEN _decision = 'approved' THEN ARRAY['submitted']
                              ELSE ARRAY['submitted', 'approved'] END);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RAISE EXCEPTION '%', CASE WHEN _decision = 'approved'
      THEN 'Nothing to approve: the teacher has not submitted these results yet.'
      ELSE 'Nothing to return.' END;
  END IF;

  INSERT INTO public.result_reviews (class_id, subject_id, trimester, academic_year, decision, review_note, reviewed_by, reviewed_at)
  VALUES (_class_id, _subject_id, _trimester, _academic_year, _decision, NULLIF(btrim(_note), ''), auth.uid(), now())
  ON CONFLICT (class_id, subject_id, trimester, academic_year) DO UPDATE
    SET decision = EXCLUDED.decision, review_note = EXCLUDED.review_note,
        reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at;
  RETURN n;
END $$;

REVOKE EXECUTE ON FUNCTION public.save_submission_note(uuid, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_subject_results(uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_submission_note(uuid, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_subject_results(uuid, uuid, text, text, text, text) TO authenticated;

-- ============ 3. One report card, built from approved results ============
CREATE OR REPLACE FUNCTION public.build_report_card(_student_id uuid, _trimester text, _academic_year text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  stu public.students;
  cls_id uuid;
  subjects_json jsonb;
  overall_pos int;
  overall_n int;
  remarks text;
BEGIN
  SELECT * INTO stu FROM public.students WHERE id = _student_id;

  SELECT r.class_id INTO cls_id FROM public.results r
   WHERE r.student_id = _student_id AND r.trimester = _trimester
     AND r.academic_year = _academic_year AND r.status = 'approved' AND r.class_id IS NOT NULL
   LIMIT 1;
  cls_id := COALESCE(cls_id, stu.current_class_id);

  WITH term AS (
    SELECT r.* FROM public.results r
     WHERE r.trimester = _trimester AND r.academic_year = _academic_year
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
   WHERE k.student_id = _student_id;

  SELECT o.pos, o.n INTO overall_pos, overall_n FROM (
    SELECT r.student_id,
           rank() OVER (ORDER BY avg(r.total_score) DESC) AS pos,
           count(*) OVER () AS n
      FROM public.results r
     WHERE r.trimester = _trimester AND r.academic_year = _academic_year
       AND r.status = 'approved' AND r.class_id = cls_id
     GROUP BY r.student_id
  ) o WHERE o.student_id = _student_id;

  SELECT r.principal_remarks INTO remarks FROM public.results r
   WHERE r.student_id = _student_id AND r.trimester = _trimester
     AND r.academic_year = _academic_year AND r.principal_remarks IS NOT NULL
   LIMIT 1;

  RETURN jsonb_build_object(
    'trimester', _trimester,
    'academic_year', _academic_year,
    'class_id', cls_id,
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
REVOKE EXECUTE ON FUNCTION public.build_report_card(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- What a parent sees when they open the link. Withheld while fees are owed.
CREATE OR REPLACE FUNCTION public.get_report_card(_token uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rel public.result_releases;
BEGIN
  SELECT * INTO rel FROM public.result_releases WHERE token = _token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  IF public.student_balance(rel.student_id) > 0 THEN
    RETURN jsonb_build_object('found', true, 'withheld', true);
  END IF;
  RETURN public.build_report_card(rel.student_id, rel.trimester, rel.academic_year) - 'class_id'
         || jsonb_build_object('found', true, 'withheld', false);
END $$;
GRANT EXECUTE ON FUNCTION public.get_report_card(uuid) TO anon, authenticated;

-- ============ 4. Permanent archive ============
-- No foreign keys on purpose: removing a student or class never removes their old report cards.
CREATE TABLE IF NOT EXISTS public.report_card_archive (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  student_code text,
  student_name text NOT NULL,
  class_id uuid,
  class_name text,
  trimester text NOT NULL,
  academic_year text NOT NULL,
  data jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_card_archive_uniq UNIQUE (student_id, trimester, academic_year)
);
CREATE INDEX IF NOT EXISTS idx_archive_term ON public.report_card_archive (academic_year, trimester, class_name);
ALTER TABLE public.report_card_archive ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read archive" ON public.report_card_archive;
CREATE POLICY "Admins read archive" ON public.report_card_archive
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
-- No insert, update or delete policies: only the database itself writes here.

-- Re-archive every student of a class for a term (positions depend on the whole class).
CREATE OR REPLACE FUNCTION public.archive_class_term(_class_id uuid, _trimester text, _academic_year text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sid uuid; card jsonb;
BEGIN
  FOR sid IN
    SELECT DISTINCT r.student_id FROM public.results r
     WHERE r.class_id = _class_id AND r.trimester = _trimester
       AND r.academic_year = _academic_year AND r.status = 'approved'
  LOOP
    card := public.build_report_card(sid, _trimester, _academic_year);
    INSERT INTO public.report_card_archive
      (student_id, student_code, student_name, class_id, class_name, trimester, academic_year, data, archived_at)
    VALUES (sid, card->'student'->>'student_id', card->'student'->>'full_name',
            (card->>'class_id')::uuid, card->'student'->>'class_name',
            _trimester, _academic_year, card - 'class_id', now())
    ON CONFLICT (student_id, trimester, academic_year) DO UPDATE
      SET student_code = EXCLUDED.student_code, student_name = EXCLUDED.student_name,
          class_id = EXCLUDED.class_id, class_name = EXCLUDED.class_name,
          data = EXCLUDED.data, archived_at = now();
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.archive_class_term(uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.results_archive_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k record;
BEGIN
  FOR k IN SELECT DISTINCT n.class_id, n.trimester, n.academic_year
             FROM new_rows n WHERE n.status = 'approved' AND n.class_id IS NOT NULL
  LOOP
    PERFORM public.archive_class_term(k.class_id, k.trimester, k.academic_year);
  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_results_archive_upd ON public.results;
CREATE TRIGGER trg_results_archive_upd AFTER UPDATE ON public.results
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.results_archive_after();
DROP TRIGGER IF EXISTS trg_results_archive_ins ON public.results;
CREATE TRIGGER trg_results_archive_ins AFTER INSERT ON public.results
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.results_archive_after();

-- ============ 5. Unlock results approved before the teacher submitted them ============
-- Results the administrator approved straight from draft (never submitted) go back to the
-- teacher as drafts, so the teacher can enter the class and exam scores.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', (SELECT user_id FROM public.user_roles WHERE role = 'super_admin' LIMIT 1),
                    'role', 'authenticated')::text, true);
UPDATE public.results SET status = 'draft' WHERE status = 'approved' AND submitted_at IS NULL;

-- ============ 6. Archive what is already approved ============
DO $$
DECLARE k record;
BEGIN
  FOR k IN SELECT DISTINCT class_id, trimester, academic_year FROM public.results
            WHERE status = 'approved' AND class_id IS NOT NULL
  LOOP
    PERFORM public.archive_class_term(k.class_id, k.trimester, k.academic_year);
  END LOOP;
END $$;

SELECT 'results unlocked for teachers' AS step, count(*) FROM public.results WHERE status = 'draft'
UNION ALL SELECT 'report cards in archive', count(*) FROM public.report_card_archive;
