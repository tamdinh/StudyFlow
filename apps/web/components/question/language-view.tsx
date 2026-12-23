"use client";

import type { Language } from "@studyflow/question-schema";
import { useSyncExternalStore, type ReactNode } from "react";
import { getMessages } from "@/lib/i18n";

type Choice = Language | "both";
const choices: Choice[] = ["both", "en", "vi"];

/** Kept on this device, so the choice stays from one question and one page to the next. */
const KEY = "studyflow.language";
const listeners = new Set<() => void>();
/** For browsers that refuse to store anything. */
let chosen: Choice = "both";

function read(): Choice {
  try {
    const stored = localStorage.getItem(KEY);
    return choices.find((choice) => choice === stored) ?? chosen;
  } catch {
    return chosen;
  }
}

function choose(next: Choice) {
  chosen = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The choice then lasts as long as the page.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

type LanguageViewProps = {
  /** Whether anything inside is in two languages. Without it, there is nothing to choose. */
  translated: boolean;
  children: ReactNode;
};

/** Lets the reader of bilingual questions see both languages, or only one. */
export function LanguageView({ translated, children }: LanguageViewProps) {
  const text = getMessages().questions.language;
  const show = useSyncExternalStore(subscribe, read, () => "both" as const);
  if (!translated) return children;
  return (
    // Takes no part in the layout: what is inside is arranged by whatever holds this.
    <div className="contents" data-show-language={show}>
      <div
        role="group"
        aria-label={text.label}
        className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg border bg-card p-1"
      >
        {choices.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={show === choice}
            onClick={() => choose(choice)}
            className="min-h-9 rounded-md px-3 text-sm font-semibold text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {text.choices[choice]}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
