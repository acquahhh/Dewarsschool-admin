import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { parentContactError, isMissingColumn } from "@/lib/contacts";
import { ParentContactFields } from "@/components/parent-contact-fields";
import { toast } from "sonner";
import { Loader2, ArrowLeft, Upload } from "lucide-react";

export const Route = createFileRoute("/_authenticated/students/new")({
  component: NewStudent,
});

type ClassRow = { id: string; name: string; grade_level: string | null };

function NewStudent() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [form, setForm] = useState<{
    full_name: string; gender: "male" | "female" | "other"; date_of_birth: string; nationality: string;
    parent_name: string; parent_phone: string; parent_email: string; parent_whatsapp: string;
    address: string; emergency_contact: string; medical_info: string; meal_plan: boolean;
    current_class_id: string;
  }>({
    full_name: "", gender: "male", date_of_birth: "", nationality: "",
    parent_name: "", parent_phone: "", parent_email: "", parent_whatsapp: "",
    address: "", emergency_contact: "", medical_info: "", meal_plan: false,
    current_class_id: "",
  });

  useEffect(() => {
    supabase.from("classes").select("id, name, grade_level").order("name").then(({ data }) => setClasses(sortClasses(data as ClassRow[])));
  }, []);

  function update<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.current_class_id) return toast.error("Please assign a class");
    const contactErr = parentContactError(form);
    if (contactErr) return toast.error(contactErr);
    setLoading(true);
    const year = new Date().getFullYear();
    const rand = Math.floor(1000 + Math.random() * 9000);
    const student_id = `STU-${year}-${rand}`;

    let photo_url: string | null = null;
    if (photo) {
      const path = `students/${student_id}/${Date.now()}-${photo.name}`;
      const { error: upErr } = await supabase.storage.from("student-photos").upload(path, photo, { upsert: true });
      if (upErr) { setLoading(false); return toast.error(upErr.message); }
      photo_url = supabase.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
    }

    const row = {
      ...form,
      parent_email: form.parent_email.trim() || null,
      parent_whatsapp: form.parent_whatsapp.trim() || null,
      student_id,
      photo_url,
      date_of_birth: form.date_of_birth || null,
    };
    let { error } = await supabase.from("students").insert(row);
    if (isMissingColumn(error, "parent_whatsapp")) {
      // Database not updated yet: save without the WhatsApp column.
      const { parent_whatsapp: _wa, ...rest } = row;
      ({ error } = await supabase.from("students").insert(rest));
    }
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`Student admitted: ${student_id}`);
    navigate({ to: "/students" });
  }

  const field = "mt-1 w-full h-10 px-3 rounded-md border border-input bg-card focus:outline-none focus:ring-2 focus:ring-ring text-sm";
  const label = "text-sm font-medium";

  return (
    <DashboardLayout title="Admit New Student">
      <button onClick={() => navigate({ to: "/students" })}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="size-4" /> Back to students
      </button>

      <form onSubmit={submit} className="bg-card border rounded-md p-6 shadow-card max-w-4xl space-y-6">
        <section>
          <h3 className="font-display font-semibold mb-3">Photo</h3>
          <label className="inline-flex items-center gap-3 cursor-pointer">
            {photo
              ? <img src={URL.createObjectURL(photo)} alt="" className="size-20 rounded-full object-cover border" />
              : <div className="size-20 rounded-full bg-muted border flex items-center justify-center text-muted-foreground"><Upload className="size-5" /></div>}
            <span className="text-sm text-primary underline">Upload student photo</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
        </section>

        <section>
          <h3 className="font-display font-semibold mb-3">Personal Information</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={label}>Full name *</label>
              <input className={field} value={form.full_name} required onChange={(e) => update("full_name", e.target.value)} />
            </div>
            <div>
              <label className={label}>Gender</label>
              <select className={field} value={form.gender} onChange={(e) => update("gender", e.target.value as "male" | "female" | "other")}>
                <option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className={label}>Date of birth</label>
              <input type="date" className={field} value={form.date_of_birth} onChange={(e) => update("date_of_birth", e.target.value)} />
            </div>
            <div>
              <label className={label}>Nationality</label>
              <input className={field} value={form.nationality} onChange={(e) => update("nationality", e.target.value)} />
            </div>
            <div>
              <label className={label}>Address</label>
              <input className={field} value={form.address} onChange={(e) => update("address", e.target.value)} />
            </div>
          </div>
        </section>

        <section>
          <h3 className="font-display font-semibold mb-3">Class Assignment *</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className={label}>Current class *</label>
              <select className={field} value={form.current_class_id} required onChange={(e) => update("current_class_id", e.target.value)}>
                <option value="">— Select class —</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.grade_level ? ` (${c.grade_level})` : ""}</option>)}
              </select>
              {classes.length === 0 && <p className="mt-2 text-xs text-warning">No classes exist yet. Create one in Classes first.</p>}
            </div>
          </div>
        </section>

        <section>
          <h3 className="font-display font-semibold mb-3">Parent / Guardian</h3>
          <ParentContactFields
            value={form}
            onChange={(v) => setForm((f) => ({ ...f, ...v }))}
            fieldClass={field}
            labelClass={label}
          />
          <div className="grid sm:grid-cols-2 gap-4 mt-4">
            <div><label className={label}>Emergency contact</label><input className={field} value={form.emergency_contact} onChange={(e) => update("emergency_contact", e.target.value)} /></div>
          </div>
        </section>

        <section>
          <h3 className="font-display font-semibold mb-3">Additional</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={label}>Medical information</label>
              <textarea rows={3} className={`${field} h-auto py-2`} value={form.medical_info} onChange={(e) => update("medical_info", e.target.value)} />
            </div>
            <label className="flex items-center gap-2 mt-2">
              <input type="checkbox" checked={form.meal_plan} onChange={(e) => update("meal_plan", e.target.checked)} />
              <span className="text-sm">Enroll in meal plan</span>
            </label>
          </div>
        </section>

        <div className="flex justify-end gap-3 pt-3 border-t">
          <button type="button" onClick={() => navigate({ to: "/students" })}
            className="h-10 px-4 rounded-md border hover:bg-muted text-sm font-medium">Cancel</button>
          <button type="submit" disabled={loading}
            className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-semibold hover:bg-[var(--primary-hover)] disabled:opacity-60 flex items-center gap-2">
            {loading && <Loader2 className="size-4 animate-spin" />} Admit student
          </button>
        </div>
      </form>
    </DashboardLayout>
  );
}
