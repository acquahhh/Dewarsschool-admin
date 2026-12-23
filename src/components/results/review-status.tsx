import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, Lock, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { ResultStatus } from "@/lib/results";

export type ResultReview = {
  teacher_note: string | null;
  submitted_at: string | null;
  decision: "approved" | "returned" | "reverted" | null;
  review_note: string | null;
  reviewed_at: string | null;
};

/** The teacher's note and the administrator's decision for one class, subject and term. */
export function useResultReview(classId: string, subjectId: string, trimester: string, year: string) {
  const [review, setReview] = useState<ResultReview | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!classId || !subjectId) { setReview(null); return; }
    let cancelled = false;
    supabase
      .from("result_reviews")
      .select("teacher_note, submitted_at, decision, review_note, reviewed_at")
      .eq("class_id", classId)
      .eq("subject_id", subjectId)
      .eq("trimester", trimester)
      .eq("academic_year", year)
      .maybeSingle()
      .then(({ data }) => { if (!cancelled) setReview((data as ResultReview | null) ?? null); });
    return () => { cancelled = true; };
  }, [classId, subjectId, trimester, year, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { review, reload };
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

/** Tells the teacher where the subject stands: returned (with the reason), waiting, or approved. */
export function ReviewBanner({ statuses, review }: { statuses: ResultStatus[]; review: ResultReview | null }) {
  if (statuses.length === 0) return null;
  const has = (s: ResultStatus) => statuses.includes(s);

  if (has("returned")) {
    return (
      <div className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px] flex gap-2.5">
        <Undo2 className="size-4 text-warning shrink-0 mt-0.5" />
        <div>
          <strong>Returned by the administrator{review?.reviewed_at ? ` on ${when(review.reviewed_at)}` : ""}.</strong>{" "}
          {review?.review_note && <span>“{review.review_note}”</span>}
          <div className="text-muted-foreground mt-0.5">Correct the scores, then submit again from Exam scores.</div>
        </div>
      </div>
    );
  }
  if (statuses.every((s) => s === "approved")) {
    return (
      <div className="rounded-md border border-success/30 bg-success/10 text-success text-[13px] px-4 py-2.5 flex items-center gap-2">
        <Lock className="size-4" /> Approved by the administrator{review?.reviewed_at ? ` on ${when(review.reviewed_at)}` : ""}. Scores are
        locked; ask the administrator to return the subject if something needs correcting.
      </div>
    );
  }
  if (has("submitted")) {
    return (
      <div className="rounded-md border border-primary/25 bg-primary/5 text-[13px] px-4 py-2.5 flex items-center gap-2">
        <Clock className="size-4 text-primary" /> Submitted{review?.submitted_at ? ` on ${when(review.submitted_at)}` : ""}, waiting for the
        administrator. You can still correct scores and submit again until it is approved.
      </div>
    );
  }
  if (has("approved")) {
    return (
      <div className="rounded-md border border-success/30 bg-success/10 text-success text-[13px] px-4 py-2.5 flex items-center gap-2">
        <CheckCircle2 className="size-4" /> Some students' results are approved and locked.
      </div>
    );
  }
  return null;
}
