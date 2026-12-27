"use client";

import { useId, type ReactNode } from "react";

type ControlProps = {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
};

type FormFieldProps = {
  label: string;
  hint?: string;
  error?: string;
  children: (control: ControlProps) => ReactNode;
};

/** A label, one control, and its hint or error, connected for assistive technology. */
export function FormField({ label, hint, error, children }: FormFieldProps) {
  const id = useId();
  const message = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.9375rem] font-semibold">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": !!error,
        "aria-describedby": message ? `${id}-message` : undefined,
      })}
      {message && (
        <p
          id={`${id}-message`}
          className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        >
          {message}
        </p>
      )}
    </div>
  );
}
