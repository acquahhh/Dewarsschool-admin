import { useEffect, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type RevertTarget = "revert_to_review" | "revert_to_teacher";

/**
 * Asks where reverted results should go and why. Used for one subject (Review) or a whole
 * class (Report cards).
 */
export function RevertDialog({ open, title, scope, busy, onCancel, onConfirm }: {
  open: boolean;
  title: string;
  /** e.g. "Mathematics" or "all approved subjects in Primary 4" */
  scope: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (target: RevertTarget, reason: string) => void;
}) {
  const [target, setTarget] = useState<RevertTarget>("revert_to_review");
  const [reason, setReason] = useState("");
  useEffect(() => { if (open) { setTarget("revert_to_review"); setReason(""); } }, [open]);

  const option = (value: RevertTarget, label: string, help: string) => (
    <label className={`flex gap-3 rounded-md border p-3 cursor-pointer ${target === value ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}>
      <input type="radio" name="revert-target" checked={target === value} onChange={() => setTarget(value)} className="mt-1 accent-primary" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-[12px] text-muted-foreground">{help}</span>
      </span>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            The approval of {scope} is taken back. These results come off the report cards and can't be sent to parents until
            they are approved again. The archived report cards are marked as reverted, and a copy of each is kept.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {option("revert_to_review", "Back to awaiting approval", "You check them again and approve when ready. The teacher can still make changes.")}
          {option("revert_to_teacher", "Send back to the teacher to correct", "The teacher sees your reason and must correct and submit them again.")}
        </div>
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted-foreground">
          Reason (required{target === "revert_to_teacher" ? ", the teacher will see it" : ""})
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Approved by mistake before the exam scores were checked."
            className="p-2.5 rounded-md border border-input bg-card text-sm font-normal text-foreground"
          />
        </label>
        <DialogFooter>
          <button onClick={onCancel} className="h-10 px-4 rounded-md border text-sm hover:bg-muted">Cancel</button>
          <button
            onClick={() => onConfirm(target, reason.trim())}
            disabled={busy || !reason.trim()}
            className="h-10 px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />} Revert approval
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
