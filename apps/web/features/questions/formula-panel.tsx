"use client";

import type { MathfieldElement } from "mathlive";
import "mathlive/fonts.css";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";

export type Formula = { latex: string; isBlock: boolean };

type FormulaPanelProps = {
  /** The formula being changed, or null for a new one. */
  initial: Formula | null;
  onDone: (formula: Formula) => void;
  onCancel: () => void;
};

/** A visual formula field. It is part of the page, so that its on-screen keyboard stays usable. */
export function FormulaPanel({ initial, onDone, onCancel }: FormulaPanelProps) {
  const { form, questions } = getMessages();
  const text = questions.formula;
  const holder = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement>(null);
  const labelId = useId();
  const [isBlock, setIsBlock] = useState(initial?.isBlock ?? false);
  const [isEmpty, setIsEmpty] = useState(!initial);
  const [initialLatex] = useState(initial?.latex ?? "");

  useEffect(() => {
    let isMounted = true;
    // Loaded only when someone writes a formula.
    void import("mathlive").then(({ MathfieldElement: Field }) => {
      if (!isMounted) return;
      // The fonts come with the page's styles, and keys make no sound.
      Field.fontsDirectory = null;
      Field.soundsDirectory = null;
      const element = new Field();
      element.value = initialLatex;
      element.setAttribute("aria-labelledby", labelId);
      element.className = "block w-full rounded-md border border-input px-2 py-1 text-xl";
      element.addEventListener("input", () => setIsEmpty(!element.value.trim()));
      holder.current?.replaceChildren(element);
      field.current = element;
      element.focus();
    });
    return () => {
      isMounted = false;
      window.mathVirtualKeyboard?.hide();
    };
  }, [initialLatex, labelId]);

  const symbols = [
    { label: text.fraction, sign: "a/b", latex: "\\frac{#0}{#?}" },
    { label: text.root, sign: "√", latex: "\\sqrt{#0}" },
    { label: text.power, sign: "xⁿ", latex: "#@^{#?}" },
    ...["×:\\times", "÷:\\div", "≤:\\le", "≥:\\ge", "≠:\\ne", "π:\\pi", "°:^{\\circ}"].map(
      (entry) => {
        const [sign = "", latex = ""] = entry.split(":");
        return { label: sign, sign, latex };
      },
    ),
  ];

  return (
    <div className="flex flex-col gap-3 border-t bg-accent/40 p-3">
      <span id={labelId} className="text-sm font-medium">
        {text.field}
      </span>
      <div role="group" aria-label={text.symbols} className="flex flex-wrap gap-1">
        {symbols.map(({ label, sign, latex }) => (
          <Button
            key={latex}
            variant="outline"
            size="sm"
            aria-label={label}
            title={label}
            onClick={() => {
              field.current?.insert(latex, { focus: true });
              setIsEmpty(!field.current?.value.trim());
            }}
          >
            {sign}
          </Button>
        ))}
      </div>
      <div ref={holder} className="min-h-11 bg-background" />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={isBlock}
          onChange={(event) => setIsBlock(event.target.checked)}
        />
        {text.block}
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={isEmpty}
          onClick={() => onDone({ latex: field.current?.value.trim() ?? "", isBlock })}
        >
          {initial ? text.update : text.insert}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          {form.cancel}
        </Button>
      </div>
    </div>
  );
}
