import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, KeyRound, Loader2, Plus, UserMinus, X } from "lucide-react";
import { Panel } from "@/components/dashboard-layout";
import { useAuth } from "@/hooks/use-auth";
import { schoolEmail, SCHOOL_EMAIL_DOMAIN } from "@/lib/school-email";
import {
  createAdminAccount, listAdminAccounts, removeAdminAccess, resetAdminPassword, type AdminAccount,
} from "@/lib/admin.functions";

const ROLE_LABEL = { super_admin: "Super administrator", admin: "Administrator" } as const;

/** Super administrator only: the people who run the school portal. */
export function AdminAccounts() {
  const { user } = useAuth();
  const list = useServerFn(listAdminAccounts);
  const create = useServerFn(createAdminAccount);
  const reset = useServerFn(resetAdminPassword);
  const remove = useServerFn(removeAdminAccess);

  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    list()
      .then((r) => { setAccounts(r.accounts); setMissing(r.missing); })
      .catch((e) => { toast.error((e as Error).message); setAccounts([]); });
  }, [reload, list]);

  async function onReset(a: AdminAccount) {
    if (!confirm(`Make a new password for ${a.full_name}?`)) return;
    setBusy(a.user_id);
    try {
      const r = await reset({ data: { user_id: a.user_id, email: a.email } });
      if (r.password) setCreds({ email: a.email, password: r.password });
      else toast.success(`A password reset link was emailed to ${a.email}`);
    } catch (e) { toast.error((e as Error).message); }
    setBusy(null);
  }

  async function onRemove(a: AdminAccount) {
    if (!confirm(`Remove administrator access for ${a.full_name}? They will no longer be able to sign in as an administrator.`)) return;
    setBusy(a.user_id);
    try {
      const r = await remove({ data: { user_id: a.user_id } });
      toast.success(r.deleted ? `${a.full_name}'s account was removed` : `${a.full_name} is now a teacher only`);
      setReload((n) => n + 1);
    } catch (e) { toast.error((e as Error).message); }
    setBusy(null);
  }

  return (
    <Panel
      title="Administrators"
      meta={accounts ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}` : undefined}
      bodyClassName=""
      className="mb-6"
    >
      <div className="px-5 py-4 border-b flex flex-wrap items-center gap-4">
        <p className="flex-1 min-w-64 text-[13px] text-muted-foreground">
          Administrators run the school day to day: students, staff, classes, fees, the timetable, and reviewing,
          approving and <strong className="text-foreground font-medium">sending results to parents</strong>. Only you, the super administrator,
          can add or remove administrators.
        </p>
        <button onClick={() => setAdding(true)} disabled={missing}
          className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-50">
          <Plus className="size-4" /> Add administrator
        </button>
      </div>

      {missing && (
        <p className="px-5 py-3 text-[13px] bg-warning/10 border-b">
          Run the database update <code>20261222090000_administrators.sql</code> in Supabase to manage administrators here.
        </p>
      )}

      {accounts === null ? (
        <div className="p-8 flex justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[12px] uppercase tracking-wide text-muted-foreground bg-muted/40">
                <th className="px-5 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Email</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Last signed in</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => {
                const me = a.user_id === user?.id;
                return (
                  <tr key={a.user_id} className="border-t">
                    <td className="px-5 py-3 font-medium">{a.full_name}{me && <span className="ml-2 text-[12px] text-muted-foreground font-normal">(you)</span>}</td>
                    <td className="px-3 py-3 text-muted-foreground">{a.email}</td>
                    <td className="px-3 py-3">
                      <span className={`text-[12px] px-2 py-0.5 rounded ${a.role === "super_admin" ? "bg-primary/10 text-primary" : "bg-muted"}`}>{ROLE_LABEL[a.role]}</span>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground tabular-nums">{a.last_sign_in_at ? new Date(a.last_sign_in_at).toLocaleDateString() : "Never"}</td>
                    <td className="px-5 py-3">
                      {a.role === "admin" && !me && (
                        <div className="flex justify-end gap-2">
                          <button onClick={() => onReset(a)} disabled={busy === a.user_id} className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-40">
                            <KeyRound className="size-3.5" /> New password
                          </button>
                          <button onClick={() => onRemove(a)} disabled={busy === a.user_id} className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1.5 text-destructive hover:bg-destructive/5 disabled:opacity-40">
                            <UserMinus className="size-3.5" /> Remove
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {accounts.length === 0 && !missing && (
                <tr><td colSpan={5} className="px-5 py-8 text-center text-muted-foreground">No administrators yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <AddAdminDialog
          onClose={() => setAdding(false)}
          onCreate={async (full_name) => {
            const r = await create({ data: { full_name } });
            setAdding(false);
            setCreds({ email: r.email, password: r.password });
            if (r.needsConfirm) toast("They need to confirm their email before signing in.");
            setReload((n) => n + 1);
          }}
        />
      )}
      {creds && <CredentialsDialog c={creds} onClose={() => setCreds(null)} />}
    </Panel>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className="bg-card rounded-md border shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b flex items-center justify-between">
          <h3 className="text-[17px]">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="size-8 rounded-md hover:bg-muted flex items-center justify-center"><X className="size-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function AddAdminDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try { await onCreate(name.trim()); } catch (err) { toast.error((err as Error).message); }
    setSaving(false);
  }
  const field = "w-full h-10 px-3 rounded-md border border-input bg-card text-sm";
  return (
    <Dialog title="Add administrator" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium">Full name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder="e.g. Mrs Grace Owusu" />
        </label>
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Login email: </span>
          <span className="font-medium">{schoolEmail(name) || `m.aveey@${SCHOOL_EMAIL_DOMAIN}`}</span>
          <p className="text-[12px] text-muted-foreground mt-0.5">Made from their name. If it is already taken, a number is added.</p>
        </div>
        <p className="text-[12px] text-muted-foreground">A login is created straight away. You'll see the temporary password once, to share with them.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-md border text-sm">Cancel</button>
          <button disabled={saving} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60">
            {saving && <Loader2 className="size-4 animate-spin" />} Create account
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function CredentialsDialog({ c, onClose }: { c: { email: string; password: string }; onClose: () => void }) {
  return (
    <Dialog title="Login details" onClose={onClose}>
      <p className="text-sm text-muted-foreground">Share these with the administrator. This is the only time the password is shown.</p>
      <div className="rounded-md border bg-muted/40 p-4 font-mono text-sm space-y-1 my-4">
        <div><span className="text-muted-foreground">Email:</span> {c.email}</div>
        <div><span className="text-muted-foreground">Password:</span> {c.password}</div>
      </div>
      <div className="flex justify-end gap-2">
        <button onClick={() => { navigator.clipboard.writeText(`Email: ${c.email}\nPassword: ${c.password}`); toast.success("Copied"); }}
          className="h-10 px-4 rounded-md border text-sm inline-flex items-center gap-2"><Copy className="size-4" /> Copy</button>
        <button onClick={onClose} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium">Done</button>
      </div>
    </Dialog>
  );
}
