-- Results are now class assessment out of 50 + exam out of 50 = 100 (was 40 + 60).
-- Safe to run more than once.

-- 1. The weekly scores' average now fills the class assessment out of 50.
CREATE OR REPLACE FUNCTION public.sync_class_assessment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.weekly_assessments;
  ca numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;

  SELECT round(avg(w.score / w.max_score) * 50, 2) INTO ca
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

-- 2. Results not yet approved get their class assessment worked out again, out of 50.
--    Approved results are final and are left as they were.
UPDATE public.results r
   SET class_assessment = w.ca
  FROM (SELECT student_id, subject_id, trimester, academic_year,
               round(avg(score / max_score) * 50, 2) AS ca
          FROM public.weekly_assessments
         GROUP BY 1, 2, 3, 4) w
 WHERE r.student_id = w.student_id AND r.subject_id = w.subject_id
   AND r.trimester = w.trimester AND r.academic_year = w.academic_year
   AND r.status IS DISTINCT FROM 'approved'
   AND r.class_assessment IS DISTINCT FROM w.ca;

-- 3. The database refuses a class or exam score outside 0 to 50.
--    NOT VALID: rows already saved under the old 40/60 split are not checked.
ALTER TABLE public.results DROP CONSTRAINT IF EXISTS results_class_assessment_range;
ALTER TABLE public.results DROP CONSTRAINT IF EXISTS results_exam_score_range;
ALTER TABLE public.results ADD CONSTRAINT results_class_assessment_range
  CHECK (class_assessment IS NULL OR class_assessment BETWEEN 0 AND 50) NOT VALID;
ALTER TABLE public.results ADD CONSTRAINT results_exam_score_range
  CHECK (exam_score IS NULL OR exam_score BETWEEN 0 AND 50) NOT VALID;

SELECT 'scores are now 50 + 50' AS step;
