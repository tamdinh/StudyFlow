import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-center font-bold transition-[background-color,translate,box-shadow] disabled:pointer-events-none disabled:opacity-50 disabled:aria-busy:opacity-80 aria-busy:[&>svg:not([data-spinner])]:hidden",
  {
    variants: {
      variant: {
        // The main action stands up from the page and goes down when pressed.
        default:
          "bg-primary text-primary-foreground shadow-[0_3px_0_var(--primary-shadow)] hover:bg-primary-hover active:translate-y-[2px] active:shadow-[0_1px_0_var(--primary-shadow)]",
        outline:
          "border-[1.5px] border-primary bg-card font-semibold text-primary hover:bg-secondary active:bg-accent",
        destructive: "bg-destructive text-white hover:bg-destructive/90 active:bg-destructive/80",
        // Opens the question "are you sure?". The filled red one is inside it.
        danger:
          "border-[1.5px] border-destructive/40 bg-card font-semibold text-destructive hover:bg-destructive/5 active:bg-destructive/10",
        ghost:
          "font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground active:bg-accent",
      },
      size: {
        default: "min-h-11 px-5 py-1.5 pointer-fine:min-h-10 pointer-fine:text-[0.9375rem]",
        sm: "min-h-11 px-3.5 py-1 text-[0.9375rem] pointer-fine:min-h-9 pointer-fine:text-sm",
        lg: "min-h-14 px-8 py-2 text-lg pointer-fine:min-h-12",
        icon: "size-11 pointer-fine:size-9",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    /** What this button started is still running: it shows that, and cannot be pressed again. */
    pending?: boolean;
  };

/** For a link that looks like a button, give the link `buttonVariants()` as its class. */
export function Button({
  className,
  variant,
  size,
  type = "button",
  pending = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      data-slot="button"
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending && <Spinner />}
      {/* A button that is only an icon has no room for both. */}
      {pending && size === "icon" ? null : children}
    </button>
  );
}
