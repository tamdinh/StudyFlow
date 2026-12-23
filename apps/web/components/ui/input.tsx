import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const controlClassName =
  "h-12 w-full min-w-0 rounded-md border-[1.5px] border-input bg-card px-3.5 text-base font-normal aria-invalid:border-destructive disabled:opacity-60";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(controlClassName, className)} {...props} />;
}
