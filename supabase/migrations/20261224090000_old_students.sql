-- Old students: finishing JHS 3 is the last step of a student's time at the school.
-- They become "old students" of the year they finished (for example, the 2027 old students),
-- keep all their records, and drop out of the class lists. A mistake can be undone.
-- Safe to run more than once.

ALTER TABLE public.students ADD COLUMN IF NOT EXISTS graduation_year text;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS graduated_on date;
CREATE INDEX IF NOT EXISTS idx_students_graduation_year ON public.students (graduation_year) WHERE status = 'graduated';

-- Students already marked graduated get the year they were last updated.
UPDATE public.students
   SET graduation_year = COALESCE(graduation_year, extract(year FROM COALESCE(updated_at, created_at))::text),
       graduated_on = COALESCE(graduated_on, COALESCE(updated_at, created_at)::date)
 WHERE status = 'graduated' AND (graduation_year IS NULL OR graduated_on IS NULL);

-- Make students old students. _year is the year they finished (defaults to this calendar year).
CREATE OR REPLACE FUNCTION public.make_old_students(_student_ids uuid[], _year text DEFAULT NULL, _note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
  _y text := COALESCE(NULLIF(btrim(_year), ''), extract(year FROM current_date)::text);
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an administrator can make students old students.';
  END IF;
  IF _y !~ '^\d{4}$' THEN RAISE EXCEPTION 'The year must look like 2027.'; END IF;

  UPDATE public.students s
     SET status = 'graduated',
         previous_class_id = COALESCE(s.current_class_id, s.previous_class_id),
         current_class_id = NULL,
         graduation_year = _y,
         graduated_on = current_date,
         promotion_history = COALESCE(s.promotion_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
           'at', now(), 'action', 'old_student', 'from', s.current_class_id, 'to', NULL,
           'note', NULLIF(btrim(_note), ''), 'by', auth.uid(), 'year', _y))
   WHERE s.id = ANY (_student_ids) AND s.status IS DISTINCT FROM 'graduated';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Undo: back to the class they left, as an active student.
CREATE OR REPLACE FUNCTION public.restore_old_student(_student_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only an administrator can do this.';
  END IF;
  UPDATE public.students s
     SET status = 'active',
         current_class_id = s.previous_class_id,
         graduation_year = NULL,
         graduated_on = NULL,
         promotion_history = COALESCE(s.promotion_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
           'at', now(), 'action', 'restored', 'from', NULL, 'to', s.previous_class_id, 'by', auth.uid()))
   WHERE s.id = _student_id AND s.status = 'graduated';
  IF NOT FOUND THEN RAISE EXCEPTION 'This student is not an old student.'; END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.make_old_students(uuid[], text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.restore_old_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.make_old_students(uuid[], text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_old_student(uuid) TO authenticated;

SELECT 'old students ready' AS step, count(*) AS old_students FROM public.students WHERE status = 'graduated';
