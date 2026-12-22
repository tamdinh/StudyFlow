import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const controlClassName =
  "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(controlClassName, className)} {...props} />;
}
