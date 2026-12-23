import { getMessages, type Messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Status = keyof Messages["questions"]["statuses"];

const colors: Record<Status, string> = {
  draft: "bg-muted text-muted-foreground",
  pending_review: "bg-warning text-warning-foreground",
  published: "bg-success-soft text-success",
  archived: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded-sm px-2.5 py-1 text-sm font-semibold",
        colors[status],
      )}
    >
      {getMessages().questions.statuses[status]}
    </span>
  );
}
