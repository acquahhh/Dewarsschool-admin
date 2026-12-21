-- Report card PDFs sent to parents.
-- Each PDF is stored as report-cards/<release token>.pdf. The token is a random UUID that only
-- the parent receives, the same key as their report card link. Nobody can list the folder;
-- only administrators can add, replace or remove files. Safe to run more than once.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('report-cards', 'report-cards', true, 2097152, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = true, file_size_limit = 2097152, allowed_mime_types = ARRAY['application/pdf'];

DROP POLICY IF EXISTS "Admins read report cards" ON storage.objects;
DROP POLICY IF EXISTS "Admins add report cards" ON storage.objects;
DROP POLICY IF EXISTS "Admins replace report cards" ON storage.objects;
DROP POLICY IF EXISTS "Admins remove report cards" ON storage.objects;

CREATE POLICY "Admins read report cards" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'report-cards' AND public.is_admin(auth.uid()));
CREATE POLICY "Admins add report cards" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'report-cards' AND public.is_admin(auth.uid()));
CREATE POLICY "Admins replace report cards" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'report-cards' AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id = 'report-cards' AND public.is_admin(auth.uid()));
CREATE POLICY "Admins remove report cards" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'report-cards' AND public.is_admin(auth.uid()));
