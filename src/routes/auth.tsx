import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import logo from "@/assets/dewars-logo.png";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
  head: () => ({ meta: [{ title: "Sign in — Dewar's School" }] }),
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // Arriving from a password-reset email: let the user choose a new password first.
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    const isReset =
      new URLSearchParams(window.location.search).get("mode") === "reset" ||
      window.location.hash.includes("type=recovery");
    if (isReset) setResetting(true);
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setResetting(true);
    });
    if (!isReset) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session) goNext();
      });
    }
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  async function handleNewPassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return toast.error("Use at least 8 characters");
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Password updated");
    navigate({ to: "/dashboard" });
  }

  // Return to the page the user was trying to open, if it is one of ours.
  function goNext() {
    const next = new URLSearchParams(window.location.search).get("redirect");
    if (next && next.startsWith("/") && !next.startsWith("//")) window.location.assign(next);
    else navigate({ to: "/dashboard" });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      toast.success("Signed in");
      goNext();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="h-1.5 bg-primary" />
      <main className="flex-1 flex items-start sm:items-center justify-center px-5 py-12">
        <div className="w-full max-w-[400px]">
          <Link to="/" className="flex flex-col items-center text-center mb-8">
            <img src={logo} alt="Dewar's School crest" className="size-16 rounded-sm" />
            <span className="mt-3 font-display text-xl font-semibold">Dewar's School</span>
            <span className="text-[13px] text-muted-foreground">Management Portal</span>
          </Link>

          <div className="bg-card border rounded-md p-6 sm:p-8">
            {resetting ? (
              <>
                <h1 className="text-2xl">Choose a new password</h1>
                <p className="mt-1 text-[14px] text-muted-foreground">Enter a new password for your account.</p>
                <form onSubmit={handleNewPassword} className="mt-6 space-y-4">
                  <div>
                    <label htmlFor="newpw" className="text-[13px] font-medium">New password</label>
                    <input id="newpw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password"
                      className="mt-1.5 w-full h-11 px-3 rounded-md border border-input bg-card focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
                  </div>
                  <button type="submit" disabled={loading}
                    className="w-full h-11 rounded-md bg-primary text-primary-foreground font-medium hover:bg-[var(--primary-hover)] disabled:opacity-60 flex items-center justify-center gap-2">
                    {loading && <Loader2 className="size-4 animate-spin" />}
                    Save password
                  </button>
                </form>
              </>
            ) : (<>
            <h1 className="text-2xl">Sign in</h1>
            <p className="mt-1 text-[14px] text-muted-foreground">Use the email and password issued by the school office.</p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="text-[13px] font-medium">Email address</label>
                <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email"
                  className="mt-1.5 w-full h-11 px-3 rounded-md border border-input bg-card focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
              </div>
              <div>
                <label htmlFor="password" className="text-[13px] font-medium">Password</label>
                <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password"
                  className="mt-1.5 w-full h-11 px-3 rounded-md border border-input bg-card focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" />
              </div>
              <button type="submit" disabled={loading}
                className="w-full h-11 rounded-md bg-primary text-primary-foreground font-medium hover:bg-[var(--primary-hover)] disabled:opacity-60 flex items-center justify-center gap-2">
                {loading && <Loader2 className="size-4 animate-spin" />}
                Sign in
              </button>
            </form>
            </>)}
          </div>

          <p className="mt-6 text-[13px] text-muted-foreground text-center">
            Forgotten your password or need an account? Contact the school administrator.
          </p>
        </div>
      </main>
      <footer className="py-5 text-center text-[12px] text-muted-foreground">© {new Date().getFullYear()} Dewar's School · Truth &amp; Virtue</footer>
    </div>
  );
}
