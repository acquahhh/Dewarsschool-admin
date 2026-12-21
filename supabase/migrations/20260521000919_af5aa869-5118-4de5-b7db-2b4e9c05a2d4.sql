
-- Promote the bootstrap super admin
DELETE FROM public.user_roles WHERE user_id='76e3c79b-37f1-4eae-bc7f-f64b45d47ae9';
INSERT INTO public.user_roles (user_id, role) VALUES ('76e3c79b-37f1-4eae-bc7f-f64b45d47ae9','super_admin');

-- Storage RLS for the two buckets (created via API)
CREATE POLICY "Public read student-photos" ON storage.objects FOR SELECT USING (bucket_id = 'student-photos');
CREATE POLICY "Public read school-files" ON storage.objects FOR SELECT USING (bucket_id = 'school-files');
CREATE POLICY "Staff upload student-photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'student-photos' AND public.is_staff(auth.uid()));
CREATE POLICY "Staff upload school-files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'school-files' AND public.is_staff(auth.uid()));
CREATE POLICY "Staff update student-photos" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'student-photos' AND public.is_staff(auth.uid()));
CREATE POLICY "Staff update school-files" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'school-files' AND public.is_staff(auth.uid()));
CREATE POLICY "Admin delete student-photos" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'student-photos' AND public.is_admin(auth.uid()));
CREATE POLICY "Admin delete school-files" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'school-files' AND public.is_admin(auth.uid()));

-- Seed a couple of subjects so the app isn't empty
INSERT INTO public.subjects (name, code) VALUES
  ('Mathematics', 'MATH'),
  ('English Language', 'ENG'),
  ('Science', 'SCI'),
  ('Social Studies', 'SOC'),
  ('French', 'FRA')
ON CONFLICT DO NOTHING;
