import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  supabaseAdmin,
  hasServiceRole,
  supabaseUrl,
  supabasePublishableKey,
} from "@/integrations/supabase/client.server";
import { schoolEmail, schoolEmailLocal } from "./school-email";
import type { Database } from "@/integrations/supabase/types";

type Db = SupabaseClient<Database>;
// The admin helpers below are added by the weekly-assessments migration; they are not
// in the generated types yet, so call them through an untyped view of the client.
type RpcAny = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const rpc = (db: Db, fn: string, args: Record<string, unknown>) => (db as unknown as RpcAny).rpc(fn, args);

const CreateTeacher = z.object({
  full_name: z.string().trim().min(1).max(200),
  phone: z.string().max(40).optional().nullable(),
  department: z.string().max(120).optional().nullable(),
  qualification: z.string().max(200).optional().nullable(),
  salary: z.number().nullable().optional(),
});

function genPassword() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const b = "abcdefghijkmnpqrstuvwxyz";
  const n = "23456789";
  const pick = (s: string, k: number) => Array.from({ length: k }, () => s[Math.floor(Math.random() * s.length)]).join("");
  return `${pick(a, 2)}${pick(b, 4)}${pick(n, 3)}!`;
}

async function assertAdmin(db: Db, userId: string) {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
  const ok = (data ?? []).some((r) => r.role === "admin" || r.role === "super_admin");
  if (!ok) throw new Error("Only administrators can perform this action");
}

/**
 * Make a login account. With the service key it is created directly; without it, it is
 * registered through normal sign-up and confirmed by an administrator-only database function.
 */
async function createLogin(caller: Db, email: string, full_name: string) {
  const password = genPassword();
  let uid: string;
  let needsConfirm = false;

  if (hasServiceRole()) {
    const { data: created, error: cErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (cErr || !created.user) throw new Error(cErr?.message ?? "Could not create user");
    uid = created.user.id;
  } else {
    // A throwaway client, so the administrator's own session is untouched.
    const anon = createClient<Database>(supabaseUrl()!, supabasePublishableKey()!, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });
    const { data: su, error: sErr } = await anon.auth.signUp({ email, password, options: { data: { full_name } } });
    if (sErr || !su.user) throw new Error(sErr?.message ?? "Could not create user");
    if ((su.user.identities ?? []).length === 0) throw new Error("An account with this email already exists");
    uid = su.user.id;
    if (!su.session) {
      const { error } = await rpc(caller, "admin_confirm_user", { _user_id: uid });
      needsConfirm = Boolean(error);
    }
  }
  return { uid, password, needsConfirm };
}

/**
 * Create a login named after the person: first initial and surname, e.g. m.aveey@dewarsschool.com.
 * If that address is already used, try m.aveey2@…, m.aveey3@… and so on.
 */
async function createSchoolLogin(caller: Db, full_name: string) {
  if (!schoolEmailLocal(full_name)) throw new Error("Enter the person's name using letters, so a login can be made from it");
  const db: Db = hasServiceRole() ? supabaseAdmin : caller;
  for (let n = 1; n <= 50; n++) {
    const email = schoolEmail(full_name, n);
    const { data: taken } = await db.from("teachers").select("id").ilike("email", email).limit(1);
    if (taken && taken.length) continue;
    try {
      const made = await createLogin(caller, email, full_name);
      return { ...made, email };
    } catch (err) {
      if (/already|registered|exists/i.test((err as Error).message)) continue;
      throw err;
    }
  }
  throw new Error("Could not find a free login for this name");
}

async function assertSuperAdmin(db: Db, userId: string) {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId);
  if (!(data ?? []).some((r) => r.role === "super_admin")) throw new Error("Only the super administrator can manage administrators");
}

export type AdminAccount = { user_id: string; full_name: string; email: string; role: "admin" | "super_admin"; created_at: string; last_sign_in_at: string | null };

export const listAdminAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { data, error } = await rpc(context.supabase, "list_admin_accounts", {});
    if (error) {
      if (/list_admin_accounts|schema cache|does not exist/i.test(error.message)) return { accounts: [] as AdminAccount[], missing: true };
      throw new Error(error.message);
    }
    return { accounts: (data ?? []) as AdminAccount[], missing: false };
  });

export const createAdminAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ full_name: z.string().trim().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { uid, password, needsConfirm, email } = await createSchoolLogin(context.supabase, data.full_name);
    const db: Db = hasServiceRole() ? supabaseAdmin : context.supabase;
    const { error } = await db.from("user_roles").upsert({ user_id: uid, role: "admin" }, { onConflict: "user_id,role" });
    if (error) throw new Error(error.message);
    await db.from("user_roles").delete().eq("user_id", uid).eq("role", "student");
    return { email, password, needsConfirm };
  });

export const resetAdminPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid(), email: z.string().email() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const password = genPassword();
    if (hasServiceRole()) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, { password });
      if (error) throw new Error(error.message);
      return { password, emailed: false };
    }
    const { error } = await rpc(context.supabase, "admin_set_user_password", { _user_id: data.user_id, _password: password });
    if (!error) return { password, emailed: false };
    const origin = new URL(getRequest().url).origin;
    const { error: mErr } = await context.supabase.auth.resetPasswordForEmail(data.email, { redirectTo: `${origin}/auth?mode=reset` });
    if (mErr) throw new Error(mErr.message);
    return { password: null, emailed: true };
  });

/** Takes away administrator access. The login is deleted too unless the person is also a teacher. */
export const removeAdminAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId) throw new Error("You cannot remove your own access");
    const db: Db = hasServiceRole() ? supabaseAdmin : context.supabase;
    const { data: roles } = await db.from("user_roles").select("role").eq("user_id", data.user_id);
    if ((roles ?? []).some((r) => r.role === "super_admin")) throw new Error("A super administrator cannot be removed here");
    const { error } = await db.from("user_roles").delete().eq("user_id", data.user_id).eq("role", "admin");
    if (error) throw new Error(error.message);
    const stillStaff = (roles ?? []).some((r) => r.role === "teacher");
    if (!stillStaff) {
      if (hasServiceRole()) await supabaseAdmin.auth.admin.deleteUser(data.user_id).catch(() => {});
      else await rpc(context.supabase, "admin_delete_user", { _user_id: data.user_id });
    }
    return { deleted: !stillStaff };
  });

export const createTeacherAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => CreateTeacher.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);

    const db: Db = hasServiceRole() ? supabaseAdmin : context.supabase;
    const { uid, password, needsConfirm, email } = await createSchoolLogin(context.supabase, data.full_name);

    await db.from("user_roles").upsert({ user_id: uid, role: "teacher" }, { onConflict: "user_id,role" });
    await db.from("user_roles").delete().eq("user_id", uid).eq("role", "student");

    const employee_id = `EMP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const { error: tErr } = await db.from("teachers").insert({
      user_id: uid,
      employee_id,
      full_name: data.full_name,
      email,
      phone: data.phone ?? null,
      department: data.department ?? null,
      qualification: data.qualification ?? null,
      salary: data.salary ?? null,
    });
    if (tErr) throw new Error(tErr.message);

    return { employee_id, email, password, needsConfirm };
  });

export const resetTeacherPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ teacher_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { data: t } = await context.supabase.from("teachers").select("user_id, email").eq("id", data.teacher_id).single();
    if (!t?.user_id) throw new Error("Teacher has no login account");
    const password = genPassword();

    if (hasServiceRole()) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(t.user_id, { password });
      if (error) throw new Error(error.message);
      return { email: t.email ?? "", password, emailed: false };
    }

    const { error } = await rpc(context.supabase, "admin_set_user_password", { _user_id: t.user_id, _password: password });
    if (!error) return { email: t.email ?? "", password, emailed: false };

    // Last resort: email the teacher a reset link.
    if (!t.email) throw new Error(error.message);
    const origin = new URL(getRequest().url).origin;
    const { error: mErr } = await context.supabase.auth.resetPasswordForEmail(t.email, { redirectTo: `${origin}/auth?mode=reset` });
    if (mErr) throw new Error(mErr.message);
    return { email: t.email, password: null, emailed: true };
  });

export const deleteTeacher = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ teacher_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const db: Db = hasServiceRole() ? supabaseAdmin : context.supabase;
    const { data: t } = await db.from("teachers").select("user_id").eq("id", data.teacher_id).single();
    await db.from("teacher_assignments").delete().eq("teacher_id", data.teacher_id);
    const { error } = await db.from("teachers").delete().eq("id", data.teacher_id);
    if (error) throw new Error(error.message);
    if (t?.user_id) {
      if (hasServiceRole()) await supabaseAdmin.auth.admin.deleteUser(t.user_id).catch(() => {});
      else await rpc(context.supabase, "admin_delete_user", { _user_id: t.user_id });
    }
    return { ok: true };
  });

const PromoteInput = z.object({
  student_id: z.string().uuid(),
  new_class_id: z.string().uuid().nullable(),
  action: z.enum(["promote", "repeat", "transfer"]),
  note: z.string().max(500).optional(),
});

export const promoteStudent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => PromoteInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: rolesRow } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
    const isStaff = (rolesRow ?? []).some((r) => ["admin", "super_admin", "teacher"].includes(r.role));
    if (!isStaff) throw new Error("Only staff can promote students");

    const { data: stu } = await context.supabase.from("students").select("current_class_id, promotion_history").eq("id", data.student_id).single();
    const history = Array.isArray(stu?.promotion_history) ? stu!.promotion_history : [];
    history.push({ at: new Date().toISOString(), action: data.action, from: stu?.current_class_id ?? null, to: data.new_class_id, note: data.note ?? null, by: context.userId });

    const { error } = await context.supabase.from("students").update({
      previous_class_id: stu?.current_class_id ?? null,
      current_class_id: data.new_class_id,
      promotion_history: history,
    }).eq("id", data.student_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
