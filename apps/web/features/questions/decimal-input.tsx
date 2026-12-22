"use client";

import { useState } from "react";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { formatDecimal, parseDecimal } from "@/lib/decimal";
import { getMessages } from "@/lib/i18n";

type DecimalInputProps = {
  label: string;
  hint?: string;
  value: number | null;
  onChange: (value: number | null) => void;
};

/** A number with a decimal comma or point. Text that is not a number gives null, and says so. */
export function DecimalInput({ label, hint, value, onChange }: DecimalInputProps) {
  const [text, setText] = useState(formatDecimal(value));
  const [touched, setTouched] = useState(false);
  const isWrong = touched && text.trim() !== "" && parseDecimal(text) === null;
  return (
    <FormField
      label={label}
      hint={hint}
      error={isWrong ? getMessages().questions.editor.number : undefined}
    >
      {(control) => (
        <Input
          {...control}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onBlur={() => setTouched(true)}
          onChange={(event) => {
            setText(event.target.value);
            setTouched(false);
            onChange(parseDecimal(event.target.value));
          }}
        />
      )}
    </FormField>
  );
}
