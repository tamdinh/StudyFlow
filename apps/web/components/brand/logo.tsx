import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The mark and the name of the application. */
export function Logo({ inverted = false, className }: { inverted?: boolean; className?: string }) {
  return (
    <span className={cn("flex items-center gap-3 font-heading text-xl font-extrabold", className)}>
      <svg aria-hidden="true" viewBox="0 0 36 36" fill="none" className="size-9 shrink-0">
        <rect width="36" height="36" rx="8" className={inverted ? "fill-white" : "fill-primary"} />
        <path
          d="M10 19l6 6 11-14"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={inverted ? "stroke-primary" : "stroke-white"}
        />
      </svg>
      {getMessages().app.name}
    </span>
  );
}
