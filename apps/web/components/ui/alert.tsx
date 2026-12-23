import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type AlertProps = ComponentProps<"p"> & { variant?: "info" | "error" | "warning" };

const colors = {
  info: "bg-secondary text-secondary-foreground",
  warning: "bg-warning font-medium text-warning-foreground",
  error: "border border-destructive/40 bg-destructive/5 text-destructive",
};

/** A message about the whole form or page. An error is announced to screen readers at once. */
export function Alert({ variant = "info", className, ...props }: AlertProps) {
  return (
    <p
      role={variant === "error" ? "alert" : "status"}
      className={cn("rounded-md px-4 py-3", colors[variant], className)}
      {...props}
    />
  );
}
