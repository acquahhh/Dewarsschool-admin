-- Deleting weekly class scores (or a student who has them) failed: the trigger that keeps the
-- class assessment up to date tried to recreate a result for a student being deleted.
-- On delete it now only updates a result that still exists.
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

  IF TG_OP = 'DELETE' THEN
    UPDATE public.results SET class_assessment = COALESCE(ca, 0)
     WHERE student_id = r.student_id AND subject_id = r.subject_id
       AND trimester = r.trimester AND academic_year = r.academic_year;
    RETURN NULL;
  END IF;

  INSERT INTO public.results (student_id, subject_id, class_id, trimester, academic_year, class_assessment)
  VALUES (r.student_id, r.subject_id, r.class_id, r.trimester, r.academic_year, COALESCE(ca, 0))
  ON CONFLICT (student_id, subject_id, trimester, academic_year)
  DO UPDATE SET class_assessment = EXCLUDED.class_assessment,
                class_id = COALESCE(public.results.class_id, EXCLUDED.class_id);
  RETURN NULL;
END $$;
