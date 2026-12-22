import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type AlertProps = ComponentProps<"p"> & { variant?: "info" | "error" };

/** A message about the whole form or page. An error is announced to screen readers at once. */
export function Alert({ variant = "info", className, ...props }: AlertProps) {
  return (
    <p
      role={variant === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-4 py-3 text-sm",
        variant === "error"
          ? "border-destructive/40 bg-destructive/5 text-destructive"
          : "bg-accent text-accent-foreground",
        className,
      )}
      {...props}
    />
  );
}
