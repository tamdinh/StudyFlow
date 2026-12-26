import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const controlClassName =
  "h-11 w-full min-w-0 rounded-md border-[1.5px] border-input bg-card px-3 text-base font-normal aria-invalid:border-destructive disabled:opacity-60 pointer-fine:h-10 pointer-fine:text-[0.9375rem] file:mr-3 file:rounded-sm file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm file:font-semibold file:text-primary";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(controlClassName, className)} {...props} />;
}
