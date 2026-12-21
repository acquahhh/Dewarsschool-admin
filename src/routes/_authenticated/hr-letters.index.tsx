import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { PenLine, Loader2, Printer, Save } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { generateLetter } from "@/lib/ai.functions";

export const Route = createFileRoute("/_authenticated/hr-letters/")({ component: HRLetters });

type Letter = { id: string; letter_type: string; recipient_name: string; subject: string | null; content: string; created_at: string };

function HRLetters() {
  const [letters, setLetters] = useState<Letter[]>([]);
  const [f, setF] = useState({ letter_type: "employment", recipient_name: "", subject: "", context: "" });
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const gen = useServerFn(generateLetter);

  const load = () => supabase.from("letters").select("*").order("created_at", { ascending: false }).then(({ data }) => setLetters((data as Letter[]) ?? []));
  useEffect(() => { load(); }, []);

  async function generateIt() {
    if (!f.recipient_name || !f.context) return toast.error("Fill recipient and context");
    setBusy(true);
    try {
      const r = await gen({ data: { letter_type: f.letter_type as "employment", recipient_name: f.recipient_name, context: f.context } });
      setContent(r.content);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }

  async function saveLetter() {
    if (!content) return;
    const { error } = await supabase.from("letters").insert({
      letter_type: f.letter_type as "employment", recipient_name: f.recipient_name, subject: f.subject || null, content,
    });
    if (error) return toast.error(error.message);
    toast.success("Letter saved");
    load();
  }

  return (
    <DashboardLayout title="HR Letters">
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="bg-card border rounded-md p-5 shadow-card space-y-3">
          <h3 className="font-display font-semibold text-[17px]">Draft a letter</h3>
          <p className="text-[13px] text-muted-foreground -mt-1">Fill in the details and the drafting assistant prepares a first version for you to review.</p>
          <select value={f.letter_type} onChange={(e) => setF({ ...f, letter_type: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
            {["employment","appointment","promotion","warning","termination","payslip"].map((x) => <option key={x} value={x} className="capitalize">{x}</option>)}
          </select>
          <input value={f.recipient_name} onChange={(e) => setF({ ...f, recipient_name: e.target.value })} placeholder="Recipient name" className="w-full h-10 px-3 rounded-md border border-input bg-card" />
          <input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject (optional)" className="w-full h-10 px-3 rounded-md border border-input bg-card" />
          <textarea value={f.context} onChange={(e) => setF({ ...f, context: e.target.value })} rows={5} placeholder="Provide context: dates, position, salary, reason, etc." className="w-full p-3 rounded-md border border-input bg-card" />
          <button onClick={generateIt} disabled={busy} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <PenLine className="size-4" />} Prepare draft
          </button>
        </div>

        <div className="bg-card border rounded-md p-5 shadow-card space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold">Letter preview</h3>
            <div className="flex gap-2">
              <button onClick={() => window.print()} disabled={!content} className="h-9 px-3 rounded-md border inline-flex items-center gap-1 text-sm"><Printer className="size-4" /> Print</button>
              <button onClick={saveLetter} disabled={!content} className="h-9 px-3 rounded-md bg-primary text-primary-foreground inline-flex items-center gap-1 text-sm"><Save className="size-4" /> Save</button>
            </div>
          </div>
          <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={18} placeholder="Generated letter will appear here. You can edit before saving." className="w-full p-3 rounded-md border border-input bg-card font-mono text-sm" />
        </div>
      </div>

      <div className="mt-6 bg-card border rounded-md shadow-card overflow-hidden">
        <div className="p-4 font-display font-semibold border-b">Saved letters</div>
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
            <tr><th className="p-3 text-left">Date</th><th className="p-3 text-left">Type</th><th className="p-3 text-left">Recipient</th><th className="p-3 text-left">Subject</th></tr>
          </thead>
          <tbody>
            {letters.length === 0 ? <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">No letters saved yet.</td></tr> :
            letters.map((l) => (
              <tr key={l.id} className="border-t hover:bg-muted/30 cursor-pointer" onClick={() => setContent(l.content)}>
                <td className="p-3">{new Date(l.created_at).toLocaleDateString()}</td>
                <td className="p-3 capitalize">{l.letter_type}</td>
                <td className="p-3">{l.recipient_name}</td>
                <td className="p-3">{l.subject ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashboardLayout>
  );
}
