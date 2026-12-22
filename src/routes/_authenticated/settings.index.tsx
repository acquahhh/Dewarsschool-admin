import { createFileRoute } from "@tanstack/react-router";
import { DashboardLayout } from "@/components/dashboard-layout";
import { useAuth } from "@/hooks/use-auth";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { applyTheme } from "@/lib/theme";
import { Upload, User, Lock, Bell, Globe, Palette } from "lucide-react";

export const Route = createFileRoute("/_authenticated/settings/")({ component: Settings });

type Profile = { id: string; full_name: string | null; phone: string | null; avatar_url: string | null };

function Settings() {
  const { user, roles } = useAuth();
  const [tab, setTab] = useState<"account" | "notifications" | "appearance" | "language">("account");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pwd, setPwd] = useState("");
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState({ emailDigest: true, pushAlerts: true, weeklyReport: false });
  const [language, setLanguage] = useState("en");
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");

  useEffect(() => {
    if (!user) return;
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle().then(({ data }) => setProfile(data as Profile));
    const stored = localStorage.getItem("dewars-settings");
    if (stored) { try { const v = JSON.parse(stored); setPrefs(v.prefs ?? prefs); setLanguage(v.language ?? "en"); setTheme(v.theme ?? "system"); } catch { /* ignore */ } }
  }, [user]);

  function savePrefs(next: Partial<{ prefs: typeof prefs; language: string; theme: typeof theme }>) {
    const merged = { prefs, language, theme, ...next };
    setPrefs(merged.prefs); setLanguage(merged.language); setTheme(merged.theme);
    localStorage.setItem("dewars-settings", JSON.stringify(merged));
    if (next.theme) applyTheme(next.theme);
    toast.success("Preferences saved");
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ full_name: profile.full_name, phone: profile.phone }).eq("id", profile.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Profile updated");
  }

  async function uploadAvatar(file: File) {
    if (!user) return;
    const path = `avatars/${user.id}/${Date.now()}-${file.name}`;
    const { error } = await supabase.storage.from("school-files").upload(path, file, { upsert: true });
    if (error) return toast.error(error.message);
    const url = supabase.storage.from("school-files").getPublicUrl(path).data.publicUrl;
    await supabase.from("profiles").update({ avatar_url: url }).eq("id", user.id);
    setProfile((p) => p ? { ...p, avatar_url: url } : p);
    toast.success("Photo updated");
  }

  async function changePassword() {
    if (pwd.length < 8) return toast.error("Use at least 8 characters");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pwd });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Password updated"); setPwd("");
  }

  const tabs = [
    { id: "account" as const, label: "Account", icon: User },
    { id: "notifications" as const, label: "Notifications", icon: Bell },
    { id: "appearance" as const, label: "Appearance", icon: Palette },
    { id: "language" as const, label: "Language & Region", icon: Globe },
  ];

  return (
    <DashboardLayout title="Settings">
      <div className="grid lg:grid-cols-[220px_1fr] gap-6">
        <nav className="space-y-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-md text-sm ${tab === t.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>
                <Icon className="size-4" /> {t.label}
              </button>
            );
          })}
        </nav>

        <div className="space-y-5">
          {tab === "account" && (
            <>
              <section className="bg-card border rounded-md p-6 shadow-card">
                <h3 className="font-display font-semibold mb-4">Profile photo</h3>
                <div className="flex items-center gap-4">
                  {profile?.avatar_url
                    ? <img src={profile.avatar_url} alt="" className="size-20 rounded-full object-cover border" />
                    : <div className="size-20 rounded-full bg-muted flex items-center justify-center text-2xl font-bold text-muted-foreground">{user?.email?.[0]?.toUpperCase()}</div>}
                  <label className="cursor-pointer inline-flex items-center gap-2 h-10 px-4 rounded-md border hover:bg-muted text-sm">
                    <Upload className="size-4" /> Change photo
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])} />
                  </label>
                </div>
              </section>

              <form onSubmit={saveProfile} className="bg-card border rounded-md p-6 shadow-card space-y-4">
                <h3 className="font-display font-semibold">Account details</h3>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium">Full name</label>
                    <input value={profile?.full_name ?? ""} onChange={(e) => setProfile((p) => p ? { ...p, full_name: e.target.value } : p)}
                      className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Phone</label>
                    <input value={profile?.phone ?? ""} onChange={(e) => setProfile((p) => p ? { ...p, phone: e.target.value } : p)}
                      className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Email</label>
                    <input value={user?.email ?? ""} disabled className="mt-1 w-full h-10 px-3 rounded-md border bg-muted text-muted-foreground" />
                  </div>
                  <div>
                    <label className="text-sm font-medium">Roles</label>
                    <div className="mt-2 flex gap-2 flex-wrap">
                      {roles.map((r) => <span key={r} className="text-xs px-2 py-1 rounded-full bg-primary/10 text-primary capitalize">{r.replace("_", " ")}</span>)}
                    </div>
                  </div>
                </div>
                <button disabled={busy} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium">{busy ? "Saving…" : "Save profile"}</button>
              </form>

              <section className="bg-card border rounded-md p-6 shadow-card">
                <h3 className="font-display font-semibold flex items-center gap-2"><Lock className="size-4" /> Change password</h3>
                <p className="text-sm text-muted-foreground mt-1">Use at least 8 characters.</p>
                <div className="mt-3 flex gap-3 max-w-md">
                  <input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} placeholder="New password" className="flex-1 h-10 px-3 rounded-md border border-input bg-card" />
                  <button onClick={changePassword} disabled={busy} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium">{busy ? "…" : "Update"}</button>
                </div>
              </section>
            </>
          )}

          {tab === "notifications" && (
            <section className="bg-card border rounded-md p-6 shadow-card space-y-4">
              <h3 className="font-display font-semibold">Notification preferences</h3>
              {[
                { key: "emailDigest" as const, label: "Email digest", help: "Daily summary of attendance, billing and messages." },
                { key: "pushAlerts" as const, label: "In-app alerts", help: "Real-time notifications inside the portal." },
                { key: "weeklyReport" as const, label: "Weekly report", help: "Operational report every Monday morning." },
              ].map((n) => (
                <label key={n.key} className="flex items-center justify-between gap-4 py-2 border-b last:border-0">
                  <div>
                    <div className="font-medium text-sm">{n.label}</div>
                    <div className="text-xs text-muted-foreground">{n.help}</div>
                  </div>
                  <input type="checkbox" checked={prefs[n.key]} onChange={(e) => savePrefs({ prefs: { ...prefs, [n.key]: e.target.checked } })}
                    className="size-5 accent-primary" />
                </label>
              ))}
            </section>
          )}

          {tab === "appearance" && (
            <section className="bg-card border rounded-md p-6 shadow-card space-y-4">
              <h3 className="font-display font-semibold">Appearance</h3>
              <p className="text-[13px] text-muted-foreground -mt-2">Changes apply straight away on this device.</p>
              <div className="grid grid-cols-3 gap-3 max-w-lg">
                {(["system", "light", "dark"] as const).map((t) => (
                  <button key={t} onClick={() => savePrefs({ theme: t })} aria-pressed={theme === t}
                    className={`rounded-md border p-2 text-left text-sm ${theme === t ? "border-primary ring-2 ring-primary" : "hover:bg-muted"}`}>
                    <div className="h-16 rounded overflow-hidden flex border">
                      <div className={`w-1/4 ${t === "dark" ? "bg-[#0d1033]" : "bg-[#161d52]"}`} />
                      {t === "system" ? (
                        <><div className="flex-1 bg-[#f6f5f1]" /><div className="flex-1 bg-[#12141c]" /></>
                      ) : (
                        <div className={`flex-1 p-1.5 ${t === "dark" ? "bg-[#12141c]" : "bg-[#f6f5f1]"}`}>
                          <div className={`h-2 w-2/3 rounded ${t === "dark" ? "bg-[#9aa6ee]" : "bg-[#24318f]"}`} />
                          <div className={`mt-1.5 h-6 rounded ${t === "dark" ? "bg-[#1a1d28]" : "bg-white"}`} />
                        </div>
                      )}
                    </div>
                    <div className="mt-2 font-medium">{t === "system" ? "Match device" : t === "light" ? "Light" : "Dark"}</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {tab === "language" && (
            <section className="bg-card border rounded-md p-6 shadow-card space-y-4">
              <h3 className="font-display font-semibold">Language &amp; region</h3>
              <div className="max-w-sm">
                <label className="text-sm font-medium">Display language</label>
                <select value={language} onChange={(e) => savePrefs({ language: e.target.value })}
                  className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card">
                  <option value="en">English</option>
                  <option value="fr">Français</option>
                  <option value="tw">Twi</option>
                </select>
              </div>
              <div className="text-xs text-muted-foreground">Time zone and date format follow the device locale.</div>
            </section>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
