import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { Send, PenLine, Loader2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { draftMessage } from "@/lib/ai.functions";

export const Route = createFileRoute("/_authenticated/messages/")({ component: Messages });

type Msg = { id: string; sender_id: string; recipient_id: string | null; subject: string | null; body: string; created_at: string };
type Person = { id: string; full_name: string | null };

function Messages() {
  const { user } = useAuth();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [f, setF] = useState({ recipient_id: "", subject: "", body: "" });
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const draft = useServerFn(draftMessage);

  const load = async () => {
    const [m, p] = await Promise.all([
      supabase.from("messages").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("profiles").select("id, full_name"),
    ]);
    setMsgs((m.data as Msg[]) ?? []);
    setPeople((p.data as Person[]) ?? []);
  };
  useEffect(() => { load(); }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const { error } = await supabase.from("messages").insert({
      sender_id: user.id, recipient_id: f.recipient_id || null, subject: f.subject, body: f.body,
    });
    if (error) return toast.error(error.message);
    toast.success("Message sent");
    setF({ recipient_id: "", subject: "", body: "" });
    load();
  }

  async function aiDraft() {
    setAiBusy(true);
    try {
      const r = await draft({ data: { tone: "formal", audience: "parents/staff", topic: aiTopic } });
      setF({ ...f, body: r.content });
      setAiOpen(false); setAiTopic("");
    } catch (e) { toast.error((e as Error).message); }
    finally { setAiBusy(false); }
  }

  return (
    <DashboardLayout title="Messages">
      <div className="grid lg:grid-cols-2 gap-5">
        <form onSubmit={send} className="bg-card border rounded-md p-5 shadow-card space-y-3">
          <h3 className="font-display font-semibold">New message</h3>
          <select value={f.recipient_id} onChange={(e) => setF({ ...f, recipient_id: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Broadcast (all) —</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? p.id}</option>)}
          </select>
          <input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject" className="w-full h-10 px-3 rounded-md border border-input bg-card" />
          <textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Message body" required rows={8} className="w-full p-3 rounded-md border border-input bg-card" />
          <div className="flex gap-2">
            <button type="button" onClick={() => setAiOpen(true)} className="h-10 px-4 rounded-md border inline-flex items-center gap-2"><PenLine className="size-4" /> Help me write</button>
            <button className="ml-auto h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2"><Send className="size-4" /> Send</button>
          </div>
        </form>

        <div className="bg-card border rounded-md p-5 shadow-card">
          <h3 className="font-display font-semibold mb-3">Recent</h3>
          <div className="space-y-3 max-h-[500px] overflow-auto">
            {msgs.length === 0 ? <p className="text-sm text-muted-foreground">No messages yet.</p> :
            msgs.map((m) => (
              <div key={m.id} className="p-3 rounded-md border">
                <div className="text-sm font-semibold">{m.subject || "(no subject)"}</div>
                <div className="text-xs text-muted-foreground">{new Date(m.created_at).toLocaleString()}</div>
                <div className="mt-1 text-sm whitespace-pre-wrap">{m.body}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {aiOpen && (
        <div className="fixed inset-0 z-50 bg-[#0b0e26]/55 flex items-center justify-center p-4" onClick={() => setAiOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="bg-card rounded-md p-6 max-w-md w-full space-y-3">
            <h3 className="font-display font-semibold">Drafting assistant</h3>
            <textarea value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} placeholder="What is this message about? (e.g. School closed Friday for maintenance)" rows={4} className="w-full p-3 rounded-md border border-input bg-card" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setAiOpen(false)} className="h-10 px-4 rounded-md border">Cancel</button>
              <button onClick={aiDraft} disabled={aiBusy || !aiTopic.trim()} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
                {aiBusy && <Loader2 className="size-4 animate-spin" />} Generate
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
