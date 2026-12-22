import { getMessages, type Messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Status = keyof Messages["questions"]["statuses"];

const colors: Record<Status, string> = {
  draft: "bg-muted text-muted-foreground",
  pending_review: "border-ring/40 bg-accent text-accent-foreground",
  published: "border-success/40 bg-success/5 text-success",
  archived: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        colors[status],
      )}
    >
      {getMessages().questions.statuses[status]}
    </span>
  );
}
