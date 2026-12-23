-- Administrators can revert approved results.
--   * "submitted": back to awaiting approval (the administrator checks them again)
--   * "returned":  back to the teacher to correct, with the reason
-- A reason is always required. Every review decision is logged, and the archived report cards
-- of that class and term are marked as reverted; a copy of each is kept, so the approved
-- version is never lost even after the corrected results are approved again.
-- Safe to run more than once.

-- 1. Decisions can now be 'reverted'
ALTER TABLE public.result_reviews DROP CONSTRAINT IF EXISTS result_reviews_decision_check;
ALTER TABLE public.result_reviews
  ADD CONSTRAINT result_reviews_decision_check CHECK (decision IN ('approved', 'returned', 'reverted'));

-- 2. A log of every decision (who, what, when, why)
CREATE TABLE IF NOT EXISTS public.result_review_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  trimester text NOT NULL,
  academic_year text NOT NULL,
  action text NOT NULL,           -- approved | returned | reverted_to_review | reverted_to_teacher
  note text,
  rows_changed integer NOT NULL DEFAULT 0,
  done_by uuid,
  done_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_review_log_term ON public.result_review_log (class_id, trimester, academic_year, done_at DESC);
ALTER TABLE public.result_review_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read review log" ON public.result_review_log;
CREATE POLICY "Admins read review log" ON public.result_review_log
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

-- 3. Archive: mark reverted cards, and keep every earlier approved version
ALTER TABLE public.report_card_archive ADD COLUMN IF NOT EXISTS reverted_at timestamptz;
ALTER TABLE public.report_card_archive ADD COLUMN IF NOT EXISTS revert_note text;

CREATE TABLE IF NOT EXISTS public.report_card_archive_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  archive_id uuid,
  student_id uuid NOT NULL,
  student_code text,
  student_name text NOT NULL,
  class_id uuid,
  class_name text,
  trimester text NOT NULL,
  academic_year text NOT NULL,
  data jsonb NOT NULL,
  archived_at timestamptz NOT NULL,
  replaced_at timestamptz NOT NULL DEFAULT now(),
  reason text
);
CREATE INDEX IF NOT EXISTS idx_archive_history_student ON public.report_card_archive_history (student_id, academic_year, trimester);
ALTER TABLE public.report_card_archive_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read archive history" ON public.report_card_archive_history;
CREATE POLICY "Admins read archive history" ON public.report_card_archive_history
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

-- Re-approving clears the reverted mark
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
          data = EXCLUDED.data, archived_at = now(), reverted_at = NULL, revert_note = NULL;
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.archive_class_term(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- 4. Review function: approve, return, or revert an approval
CREATE OR REPLACE FUNCTION public.review_subject_results(
  _class_id uuid, _subject_id uuid, _trimester text, _academic_year text, _decision text, _note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
  _new_status text;
  _from text[];
  _action text;
  _subject text;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an administrator can review results.';
  END IF;

  CASE _decision
    WHEN 'approved' THEN _new_status := 'approved'; _from := ARRAY['submitted']; _action := 'approved';
    WHEN 'returned' THEN _new_status := 'returned'; _from := ARRAY['submitted', 'approved']; _action := 'returned';
    WHEN 'revert_to_review' THEN _new_status := 'submitted'; _from := ARRAY['approved']; _action := 'reverted_to_review';
    WHEN 'revert_to_teacher' THEN _new_status := 'returned'; _from := ARRAY['approved']; _action := 'reverted_to_teacher';
    ELSE RAISE EXCEPTION 'Unknown decision %', _decision;
  END CASE;

  IF _decision <> 'approved' AND NULLIF(btrim(_note), '') IS NULL THEN
    RAISE EXCEPTION '%', CASE WHEN _decision = 'returned'
      THEN 'Tell the teacher why the results are being returned.'
      ELSE 'Give a reason for reverting the approval.' END;
  END IF;

  UPDATE public.results r
     SET status = _new_status
    FROM public.students s
   WHERE s.id = r.student_id
     AND r.subject_id = _subject_id AND r.trimester = _trimester AND r.academic_year = _academic_year
     AND COALESCE(r.class_id, s.current_class_id) = _class_id
     AND r.status = ANY (_from);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RAISE EXCEPTION '%', CASE _decision
      WHEN 'approved' THEN 'Nothing to approve: the teacher has not submitted these results yet.'
      WHEN 'returned' THEN 'Nothing to return.'
      ELSE 'Nothing to revert: these results are not approved.' END;
  END IF;

  IF _decision IN ('revert_to_review', 'revert_to_teacher') THEN
    SELECT name INTO _subject FROM public.subjects WHERE id = _subject_id;
    -- Keep a copy of each archived card as it was approved, then mark it reverted.
    INSERT INTO public.report_card_archive_history
      (archive_id, student_id, student_code, student_name, class_id, class_name, trimester, academic_year, data, archived_at, reason)
    SELECT a.id, a.student_id, a.student_code, a.student_name, a.class_id, a.class_name, a.trimester, a.academic_year,
           a.data, a.archived_at, format('%s approval reverted: %s', COALESCE(_subject, 'Subject'), btrim(_note))
      FROM public.report_card_archive a
     WHERE a.class_id = _class_id AND a.trimester = _trimester AND a.academic_year = _academic_year;
    UPDATE public.report_card_archive a
       SET reverted_at = now(), revert_note = format('%s: %s', COALESCE(_subject, 'Subject'), btrim(_note))
     WHERE a.class_id = _class_id AND a.trimester = _trimester AND a.academic_year = _academic_year;
  END IF;

  INSERT INTO public.result_reviews (class_id, subject_id, trimester, academic_year, decision, review_note, reviewed_by, reviewed_at)
  VALUES (_class_id, _subject_id, _trimester, _academic_year,
          CASE WHEN _decision = 'revert_to_review' THEN 'reverted' WHEN _decision = 'revert_to_teacher' THEN 'returned' ELSE _decision END,
          NULLIF(btrim(_note), ''), auth.uid(), now())
  ON CONFLICT (class_id, subject_id, trimester, academic_year) DO UPDATE
    SET decision = EXCLUDED.decision, review_note = EXCLUDED.review_note,
        reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at;

  INSERT INTO public.result_review_log (class_id, subject_id, trimester, academic_year, action, note, rows_changed, done_by)
  VALUES (_class_id, _subject_id, _trimester, _academic_year, _action, NULLIF(btrim(_note), ''), n, auth.uid());
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.review_subject_results(uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_subject_results(uuid, uuid, text, text, text, text) TO authenticated;

SELECT 'revert approval ready' AS step, count(*) AS approved_results FROM public.results WHERE status = 'approved';
