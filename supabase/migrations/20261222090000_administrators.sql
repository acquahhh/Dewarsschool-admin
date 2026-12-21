-- Administrators vs the super administrator.
-- * Administrators run the school (students, staff, results, fees, timetable, sending results).
-- * Only a super administrator can create, reset or remove administrator and super
--   administrator accounts, or give anyone those roles.
-- Safe to run more than once.

-- ---- Roles: administrators can no longer hand out admin or super admin rights.
DROP POLICY IF EXISTS "Admins manage roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins manage staff roles" ON public.user_roles;
CREATE POLICY "Admins manage staff roles" ON public.user_roles FOR ALL TO authenticated
  USING (
    public.is_admin(auth.uid())
    AND (role NOT IN ('admin', 'super_admin') OR public.has_role(auth.uid(), 'super_admin'))
  )
  WITH CHECK (
    public.is_admin(auth.uid())
    AND (role NOT IN ('admin', 'super_admin') OR public.has_role(auth.uid(), 'super_admin'))
  );

-- ---- Account helpers: admin accounts are handled by the super administrator only.
CREATE OR REPLACE FUNCTION public.admin_set_user_password(_user_id uuid, _password text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only administrators can reset passwords';
  END IF;
  IF public.is_admin(_user_id) AND _user_id <> auth.uid() AND NOT public.has_role(auth.uid(), 'super_admin') THEN
    RAISE EXCEPTION 'Only the super administrator can reset an administrator''s password';
  END IF;
  IF length(_password) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters';
  END IF;
  UPDATE auth.users
     SET encrypted_password = extensions.crypt(_password, extensions.gen_salt('bf')),
         updated_at = now()
   WHERE id = _user_id;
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
  IF public.has_role(_user_id, 'admin') AND NOT public.has_role(auth.uid(), 'super_admin') THEN
    RAISE EXCEPTION 'Only the super administrator can delete an administrator';
  END IF;
  DELETE FROM auth.users WHERE id = _user_id;
END $$;

-- ---- The list of administrator accounts for the Access Control page.
CREATE OR REPLACE FUNCTION public.list_admin_accounts()
RETURNS TABLE (user_id uuid, full_name text, email text, role text, created_at timestamptz, last_sign_in_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'super_admin') THEN
    RAISE EXCEPTION 'Only the super administrator can see administrator accounts';
  END IF;
  RETURN QUERY
  SELECT u.id, COALESCE(p.full_name, u.email)::text, u.email::text,
         (CASE WHEN bool_or(r.role = 'super_admin') THEN 'super_admin' ELSE 'admin' END)::text,
         u.created_at, u.last_sign_in_at
    FROM public.user_roles r
    JOIN auth.users u ON u.id = r.user_id
    LEFT JOIN public.profiles p ON p.id = u.id
   WHERE r.role IN ('admin', 'super_admin')
   GROUP BY u.id, p.full_name, u.email, u.created_at, u.last_sign_in_at
   ORDER BY 4 DESC, 2;
END $$;

REVOKE EXECUTE ON FUNCTION public.list_admin_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_admin_accounts() TO authenticated;

-- Check: the write policies left on user_roles (only "Admins manage staff roles" should allow writes).
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_roles';
