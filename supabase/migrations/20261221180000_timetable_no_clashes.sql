-- Timetable: the database refuses any lesson that clashes for a class or a teacher,
-- and the automatic builder replaces the whole timetable in one transaction.
-- Safe to run more than once.

CREATE INDEX IF NOT EXISTS idx_timetables_teacher_day ON public.timetables (teacher_id, day_of_week);
CREATE INDEX IF NOT EXISTS idx_timetables_class_day ON public.timetables (class_id, day_of_week);

CREATE OR REPLACE FUNCTION public.timetable_no_clash()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.timetables;
BEGIN
  IF NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'A lesson must end after it starts.';
  END IF;

  SELECT t.* INTO c
    FROM public.timetables t
   WHERE t.id <> NEW.id
     AND t.day_of_week = NEW.day_of_week
     AND t.start_time < NEW.end_time
     AND NEW.start_time < t.end_time
     AND (t.class_id = NEW.class_id OR (NEW.teacher_id IS NOT NULL AND t.teacher_id = NEW.teacher_id))
   LIMIT 1;

  IF FOUND THEN
    IF c.class_id = NEW.class_id THEN
      RAISE EXCEPTION 'Clash: % already has a lesson from % to % on that day.',
        (SELECT name FROM public.classes WHERE id = NEW.class_id),
        to_char(c.start_time, 'HH24:MI'), to_char(c.end_time, 'HH24:MI');
    ELSE
      RAISE EXCEPTION 'Clash: % is already teaching % from % to % on that day.',
        (SELECT full_name FROM public.teachers WHERE id = NEW.teacher_id),
        (SELECT name FROM public.classes WHERE id = c.class_id),
        to_char(c.start_time, 'HH24:MI'), to_char(c.end_time, 'HH24:MI');
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_timetable_no_clash ON public.timetables;
CREATE TRIGGER trg_timetable_no_clash
  BEFORE INSERT OR UPDATE ON public.timetables
  FOR EACH ROW EXECUTE FUNCTION public.timetable_no_clash();

-- Replace the whole timetable at once. Either every lesson is saved or none is.
CREATE OR REPLACE FUNCTION public.replace_timetable(_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can replace the timetable';
  END IF;
  DELETE FROM public.timetables WHERE true;
  INSERT INTO public.timetables (class_id, subject_id, teacher_id, day_of_week, start_time, end_time)
  SELECT (r->>'class_id')::uuid, NULLIF(r->>'subject_id', '')::uuid, NULLIF(r->>'teacher_id', '')::uuid,
         (r->>'day_of_week')::smallint, (r->>'start_time')::time, (r->>'end_time')::time
    FROM jsonb_array_elements(_rows) r;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION public.replace_timetable(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_timetable(jsonb) TO authenticated;
