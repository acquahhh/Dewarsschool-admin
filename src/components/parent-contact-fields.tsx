import { MessageCircle, Mail } from "lucide-react";

export type ParentContact = {
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  parent_whatsapp: string;
};

/**
 * Parent/guardian contact block used on admission and edit. Results are sent to the
 * email and WhatsApp number captured here, so at least one is required.
 */
export function ParentContactFields({
  value,
  onChange,
  fieldClass,
  labelClass,
}: {
  value: ParentContact;
  onChange: (v: ParentContact) => void;
  fieldClass: string;
  labelClass: string;
}) {
  const sameAsPhone = !!value.parent_phone && value.parent_whatsapp === value.parent_phone;
  const set = (k: keyof ParentContact, v: string) => {
    const next = { ...value, [k]: v };
    // Keep WhatsApp in step with the phone while "same as phone" is ticked.
    if (k === "parent_phone" && sameAsPhone) next.parent_whatsapp = v;
    onChange(next);
  };

  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <div>
        <label className={labelClass}>Parent / guardian name</label>
        <input className={fieldClass} value={value.parent_name} onChange={(e) => set("parent_name", e.target.value)} />
      </div>
      <div>
        <label className={labelClass}>Phone</label>
        <input className={fieldClass} inputMode="tel" placeholder="024 123 4567" value={value.parent_phone} onChange={(e) => set("parent_phone", e.target.value)} />
      </div>
      <div>
        <label className={`${labelClass} inline-flex items-center gap-1.5`}>
          <MessageCircle className="size-3.5 text-success" /> WhatsApp number
        </label>
        <input className={fieldClass} inputMode="tel" placeholder="024 123 4567" value={value.parent_whatsapp} onChange={(e) => set("parent_whatsapp", e.target.value)} />
        <label className="mt-1.5 inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={sameAsPhone}
            disabled={!value.parent_phone}
            onChange={(e) => onChange({ ...value, parent_whatsapp: e.target.checked ? value.parent_phone : "" })}
          />
          Same as phone
        </label>
      </div>
      <div>
        <label className={`${labelClass} inline-flex items-center gap-1.5`}>
          <Mail className="size-3.5 text-primary" /> Email
        </label>
        <input type="email" className={fieldClass} placeholder="parent@example.com" value={value.parent_email} onChange={(e) => set("parent_email", e.target.value)} />
      </div>
      <p className="sm:col-span-2 text-xs text-muted-foreground -mt-1">
        Report cards are sent to this email and WhatsApp number. At least one is required.
      </p>
    </div>
  );
}
