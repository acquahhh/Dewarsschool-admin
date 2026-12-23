-- Year records: a permanent history of which class every student was in each academic year,
-- and who taught each class, so past years can be looked up with their results, fees and
-- attendance even after students move up, leave, or teachers change classes.
-- History rows have no foreign keys on purpose: deleting a student, class or teacher never
-- removes their history. Names are copied in for the same reason.
-- The academic year is named by the year it starts: "2026" is 2026/27 (September to August).
-- Safe to run more than once.

-- ============ 1. Academic year ============
CREATE OR REPLACE FUNCTION public.academic_year_of(_d date)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN extract(month FROM _d) >= 9 THEN extract(year FROM _d)::int ELSE extract(year FROM _d)::int - 1 END::text
$$;
CREATE OR REPLACE FUNCTION public.current_academic_year()
RETURNS text LANGUAGE sql STABLE AS $$ SELECT public.academic_year_of(current_date) $$;

-- ============ 2. Class membership per year ============
CREATE TABLE IF NOT EXISTS public.class_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  academic_year text NOT NULL,
  class_id uuid NOT NULL,
  class_name text,
  student_name text,
  student_code text,
  joined_on date NOT NULL DEFAULT current_date,
  left_on date,
  outcome text,               -- promoted | moved | left | graduated | withdrawn | transferred
  CONSTRAINT class_enrollments_uniq UNIQUE (student_id, academic_year, class_id)
);
CREATE INDEX IF NOT EXISTS idx_enrol_year_class ON public.class_enrollments (academic_year, class_id);
ALTER TABLE public.class_enrollments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read enrollments" ON public.class_enrollments;
CREATE POLICY "Admins read enrollments" ON public.class_enrollments
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.track_student_class()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _year text := public.current_academic_year();
  _join_year text := _year;
  _cname text;
BEGIN
  -- A class change in June, July or August is the move up for the coming school year.
  IF TG_OP = 'UPDATE' AND OLD.current_class_id IS NOT NULL AND NEW.current_class_id IS NOT NULL
     AND NEW.current_class_id IS DISTINCT FROM OLD.current_class_id
     AND extract(month FROM current_date) BETWEEN 6 AND 8 THEN
    _join_year := (_year::int + 1)::text;
  END IF;

  -- Leaving the old class this year
  IF TG_OP = 'UPDATE' AND OLD.current_class_id IS NOT NULL
     AND (NEW.current_class_id IS DISTINCT FROM OLD.current_class_id) THEN
    UPDATE public.class_enrollments
       SET left_on = current_date,
           outcome = CASE WHEN NEW.current_class_id IS NULL THEN COALESCE(NEW.status::text, 'left')
                          WHEN _join_year <> _year THEN 'promoted' ELSE 'moved' END
     WHERE student_id = NEW.id AND academic_year = _year AND class_id = OLD.current_class_id AND left_on IS NULL;
  END IF;

  -- Status change without a class change (graduated, withdrawn, transferred)
  IF TG_OP = 'UPDATE' AND NEW.current_class_id IS NOT DISTINCT FROM OLD.current_class_id
     AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status::text IN ('graduated', 'withdrawn', 'transferred')
     AND NEW.current_class_id IS NOT NULL THEN
    UPDATE public.class_enrollments
       SET left_on = current_date, outcome = NEW.status::text
     WHERE student_id = NEW.id AND academic_year = _year AND class_id = NEW.current_class_id AND left_on IS NULL;
  END IF;

  -- Joining the new class this year (or coming back to it)
  IF NEW.current_class_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.current_class_id IS DISTINCT FROM OLD.current_class_id
          OR (NEW.status::text = 'active' AND OLD.status IS DISTINCT FROM NEW.status)) THEN
    SELECT name INTO _cname FROM public.classes WHERE id = NEW.current_class_id;
    INSERT INTO public.class_enrollments (student_id, academic_year, class_id, class_name, student_name, student_code, joined_on)
    VALUES (NEW.id, _join_year, NEW.current_class_id, _cname, NEW.full_name, NEW.student_id,
            CASE WHEN _join_year <> _year THEN make_date(_join_year::int, 9, 1) ELSE current_date END)
    ON CONFLICT (student_id, academic_year, class_id) DO UPDATE
      SET left_on = NULL, outcome = NULL, class_name = EXCLUDED.class_name,
          student_name = EXCLUDED.student_name, student_code = EXCLUDED.student_code;
  END IF;

  -- Keep the copied name up to date for the current year
  IF TG_OP = 'UPDATE' AND (NEW.full_name IS DISTINCT FROM OLD.full_name OR NEW.student_id IS DISTINCT FROM OLD.student_id) THEN
    UPDATE public.class_enrollments SET student_name = NEW.full_name, student_code = NEW.student_id
     WHERE student_id = NEW.id AND academic_year >= _year;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_track_student_class ON public.students;
CREATE TRIGGER trg_track_student_class AFTER INSERT OR UPDATE OF current_class_id, status, full_name, student_id
  ON public.students FOR EACH ROW EXECUTE FUNCTION public.track_student_class();

-- ============ 3. Who taught each class, per year ============
CREATE TABLE IF NOT EXISTS public.class_teacher_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year text NOT NULL,
  class_id uuid NOT NULL,
  class_name text,
  subject_id uuid NOT NULL,
  subject_name text,
  teacher_id uuid NOT NULL,
  teacher_name text,
  from_on date NOT NULL DEFAULT current_date,
  to_on date,
  CONSTRAINT class_teacher_history_uniq UNIQUE (academic_year, class_id, subject_id, teacher_id)
);
CREATE INDEX IF NOT EXISTS idx_cth_year_class ON public.class_teacher_history (academic_year, class_id);
ALTER TABLE public.class_teacher_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read class teacher history" ON public.class_teacher_history;
CREATE POLICY "Admins read class teacher history" ON public.class_teacher_history
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.track_teacher_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _year text := public.current_academic_year();
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    UPDATE public.class_teacher_history SET to_on = current_date
     WHERE academic_year = _year AND class_id = OLD.class_id AND subject_id = OLD.subject_id
       AND teacher_id = OLD.teacher_id AND to_on IS NULL;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    INSERT INTO public.class_teacher_history (academic_year, class_id, class_name, subject_id, subject_name, teacher_id, teacher_name)
    SELECT _year, NEW.class_id, c.name, NEW.subject_id, s.name, NEW.teacher_id, t.full_name
      FROM (SELECT 1) x
      LEFT JOIN public.classes c ON c.id = NEW.class_id
      LEFT JOIN public.subjects s ON s.id = NEW.subject_id
      LEFT JOIN public.teachers t ON t.id = NEW.teacher_id
    ON CONFLICT (academic_year, class_id, subject_id, teacher_id) DO UPDATE SET to_on = NULL;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_track_teacher_assignment ON public.teacher_assignments;
CREATE TRIGGER trg_track_teacher_assignment AFTER INSERT OR UPDATE OR DELETE
  ON public.teacher_assignments FOR EACH ROW EXECUTE FUNCTION public.track_teacher_assignment();

-- ============ 4. Fill in what is already known ============
-- This year: every student's current class, every current assignment.
INSERT INTO public.class_enrollments (student_id, academic_year, class_id, class_name, student_name, student_code, joined_on)
SELECT s.id, public.current_academic_year(), s.current_class_id, c.name, s.full_name, s.student_id,
       GREATEST(COALESCE(s.admission_date, make_date(public.current_academic_year()::int, 9, 1)), make_date(public.current_academic_year()::int, 9, 1))
  FROM public.students s JOIN public.classes c ON c.id = s.current_class_id
ON CONFLICT (student_id, academic_year, class_id) DO NOTHING;

INSERT INTO public.class_teacher_history (academic_year, class_id, class_name, subject_id, subject_name, teacher_id, teacher_name, from_on)
SELECT public.current_academic_year(), a.class_id, c.name, a.subject_id, s.name, a.teacher_id, t.full_name,
       make_date(public.current_academic_year()::int, 9, 1)
  FROM public.teacher_assignments a
  LEFT JOIN public.classes c ON c.id = a.class_id
  LEFT JOIN public.subjects s ON s.id = a.subject_id
  LEFT JOIN public.teachers t ON t.id = a.teacher_id
ON CONFLICT (academic_year, class_id, subject_id, teacher_id) DO NOTHING;

-- Earlier years: from results (they record the class, subject and teacher) and the report card archive.
INSERT INTO public.class_enrollments (student_id, academic_year, class_id, class_name, student_name, student_code, joined_on)
SELECT DISTINCT ON (r.student_id, r.academic_year, r.class_id)
       r.student_id, r.academic_year, r.class_id, c.name, st.full_name, st.student_id, make_date(r.academic_year::int, 9, 1)
  FROM public.results r
  JOIN public.classes c ON c.id = r.class_id
  LEFT JOIN public.students st ON st.id = r.student_id
 WHERE r.class_id IS NOT NULL AND r.academic_year ~ '^\d{4}$'
ON CONFLICT (student_id, academic_year, class_id) DO NOTHING;

INSERT INTO public.class_enrollments (student_id, academic_year, class_id, class_name, student_name, student_code, joined_on)
SELECT DISTINCT ON (a.student_id, a.academic_year, a.class_id)
       a.student_id, a.academic_year, a.class_id, a.class_name, a.student_name, a.student_code, make_date(a.academic_year::int, 9, 1)
  FROM public.report_card_archive a
 WHERE a.class_id IS NOT NULL AND a.academic_year ~ '^\d{4}$'
ON CONFLICT (student_id, academic_year, class_id) DO NOTHING;

INSERT INTO public.class_teacher_history (academic_year, class_id, class_name, subject_id, subject_name, teacher_id, teacher_name, from_on)
SELECT DISTINCT ON (r.academic_year, r.class_id, r.subject_id, r.teacher_id)
       r.academic_year, r.class_id, c.name, r.subject_id, s.name, r.teacher_id, t.full_name, make_date(r.academic_year::int, 9, 1)
  FROM public.results r
  LEFT JOIN public.classes c ON c.id = r.class_id
  LEFT JOIN public.subjects s ON s.id = r.subject_id
  LEFT JOIN public.teachers t ON t.id = r.teacher_id
 WHERE r.class_id IS NOT NULL AND r.teacher_id IS NOT NULL AND r.academic_year ~ '^\d{4}$'
ON CONFLICT (academic_year, class_id, subject_id, teacher_id) DO NOTHING;

-- ============ 5. Summaries for the Records page (worked out in the database) ============
-- Years with any records, newest first.
CREATE OR REPLACE FUNCTION public.record_years()
RETURNS SETOF text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'Only an administrator can view school records.'; END IF;
  RETURN QUERY
    SELECT y FROM (
      SELECT academic_year AS y FROM public.class_enrollments
      UNION SELECT academic_year FROM public.bills WHERE academic_year ~ '^\d{4}$'
      UNION SELECT public.current_academic_year()
    ) x ORDER BY y DESC;
END $$;

-- One row per student per class for a year (or for one student across all years).
CREATE OR REPLACE FUNCTION public.year_student_records(_year text DEFAULT NULL, _class_id uuid DEFAULT NULL, _student_id uuid DEFAULT NULL)
RETURNS TABLE (
  academic_year text, class_id uuid, class_name text, student_id uuid, student_code text, student_name text,
  joined_on date, left_on date, outcome text, still_enrolled boolean,
  subjects integer, average numeric, overall_position integer, class_size integer, terms text[],
  billed numeric, paid numeric, owed numeric,
  days_present integer, days_recorded integer
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'Only an administrator can view school records.'; END IF;
  IF _year IS NULL AND _student_id IS NULL THEN RAISE EXCEPTION 'Choose a year or a student.'; END IF;
  RETURN QUERY
  WITH e AS (
    SELECT ce.*, w.last_of_year
      FROM public.class_enrollments ce
      JOIN (SELECT x.id, row_number() OVER (PARTITION BY x.student_id, x.academic_year
                                             ORDER BY x.joined_on DESC, x.left_on DESC NULLS FIRST) = 1 AS last_of_year
              FROM public.class_enrollments x) w ON w.id = ce.id
     WHERE (_year IS NULL OR ce.academic_year = _year)
       AND (_class_id IS NULL OR ce.class_id = _class_id)
       AND (_student_id IS NULL OR ce.student_id = _student_id)
  ),
  -- Latest term's archived report card for each student in that class and year
  arch AS (
    SELECT DISTINCT ON (a.student_id, a.academic_year, a.class_id)
           a.student_id, a.academic_year, a.class_id, a.data
      FROM public.report_card_archive a
      JOIN e ON e.student_id = a.student_id AND e.academic_year = a.academic_year AND e.class_id = a.class_id
     ORDER BY a.student_id, a.academic_year, a.class_id, a.trimester DESC
  ),
  terms AS (
    SELECT a.student_id, a.academic_year, a.class_id, array_agg(a.trimester ORDER BY a.trimester) AS terms
      FROM public.report_card_archive a
      JOIN e ON e.student_id = a.student_id AND e.academic_year = a.academic_year AND e.class_id = a.class_id
     GROUP BY 1, 2, 3
  ),
  fees AS (
    SELECT b.student_id, b.academic_year, sum(b.amount) AS billed, sum(b.amount_paid) AS paid
      FROM public.bills b
     WHERE b.student_id IN (SELECT e.student_id FROM e) AND b.academic_year IN (SELECT e.academic_year FROM e)
     GROUP BY 1, 2
  ),
  att AS (
    SELECT e.student_id, e.academic_year, e.class_id,
           count(*) FILTER (WHERE at.status::text IN ('present', 'late'))::int AS present,
           count(*)::int AS recorded
      FROM e
      JOIN public.attendance at ON at.student_id = e.student_id
       AND public.academic_year_of(at.date) = e.academic_year
       AND at.date >= e.joined_on AND (e.left_on IS NULL OR at.date <= e.left_on)
     GROUP BY 1, 2, 3
  )
  SELECT e.academic_year, e.class_id, COALESCE(c.name, e.class_name), e.student_id,
         COALESCE(st.student_id, e.student_code), COALESCE(st.full_name, e.student_name),
         e.joined_on, e.left_on, e.outcome,
         (e.left_on IS NULL AND st.current_class_id = e.class_id AND e.academic_year = public.current_academic_year()),
         jsonb_array_length(COALESCE(arch.data->'results', '[]'::jsonb)),
         (SELECT round(avg((x->>'total')::numeric), 1) FROM jsonb_array_elements(COALESCE(arch.data->'results', '[]'::jsonb)) x),
         NULLIF(arch.data->>'overall_position', '')::int,
         NULLIF(arch.data->>'class_size', '')::int,
         COALESCE(terms.terms, '{}'),
         -- Fees are counted once, under the last class the student was in that year.
         CASE WHEN e.last_of_year THEN COALESCE(fees.billed, 0) ELSE 0 END,
         CASE WHEN e.last_of_year THEN COALESCE(fees.paid, 0) ELSE 0 END,
         CASE WHEN e.last_of_year THEN COALESCE(fees.billed, 0) - COALESCE(fees.paid, 0) ELSE 0 END,
         COALESCE(att.present, 0), COALESCE(att.recorded, 0)
    FROM e
    LEFT JOIN public.classes c ON c.id = e.class_id
    LEFT JOIN public.students st ON st.id = e.student_id
    LEFT JOIN arch ON arch.student_id = e.student_id AND arch.academic_year = e.academic_year AND arch.class_id = e.class_id
    LEFT JOIN terms ON terms.student_id = e.student_id AND terms.academic_year = e.academic_year AND terms.class_id = e.class_id
    LEFT JOIN fees ON fees.student_id = e.student_id AND fees.academic_year = e.academic_year
    LEFT JOIN att ON att.student_id = e.student_id AND att.academic_year = e.academic_year AND att.class_id = e.class_id
   ORDER BY e.academic_year DESC, COALESCE(st.full_name, e.student_name);
END $$;

REVOKE EXECUTE ON FUNCTION public.record_years() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.year_student_records(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_years() TO authenticated;
GRANT EXECUTE ON FUNCTION public.year_student_records(text, uuid, uuid) TO authenticated;

SELECT 'year records ready' AS step,
       (SELECT count(*) FROM public.class_enrollments) AS class_places,
       (SELECT count(*) FROM public.class_teacher_history) AS teaching_records;
