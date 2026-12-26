import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/** Turns while something is on its way. It says nothing: what surrounds it does. */
export function Spinner({ className }: { className?: string }) {
  return (
    <LoaderCircle
      aria-hidden
      data-spinner
      className={cn("size-5 shrink-0 animate-spin", className)}
    />
  );
}
