import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-center font-bold transition-[background-color,translate,box-shadow] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        // The main action stands up from the page and goes down when pressed.
        default:
          "bg-primary text-primary-foreground shadow-[0_4px_0_var(--primary-shadow)] hover:bg-primary-hover active:translate-y-[3px] active:shadow-[0_1px_0_var(--primary-shadow)]",
        outline:
          "border-[1.5px] border-primary bg-card font-semibold text-primary hover:bg-secondary",
        destructive: "bg-destructive text-white hover:bg-destructive/90",
        ghost: "font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground",
      },
      size: {
        default: "min-h-12 px-6 py-1.5",
        sm: "min-h-11 px-4 py-1 text-[0.95rem]",
        lg: "min-h-14 px-8 py-2 text-lg",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

/** For a link that looks like a button, give the link `buttonVariants()` as its class. */
export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return (
    <button
      data-slot="button"
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
