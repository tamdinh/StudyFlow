"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** The submit button of a form that has an `action`, busy while that runs. */
export function FormButton(props: ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  return <Button {...props} type="submit" pending={pending} />;
}

/** The same without the look of a button, for one that reads as a link. */
export function PlainFormButton({ children, ...props }: ComponentProps<"button">) {
  const { pending } = useFormStatus();
  return (
    <button {...props} type="submit" disabled={pending} aria-busy={pending}>
      {pending && <Spinner className="mr-2" />}
      {children}
    </button>
  );
}
