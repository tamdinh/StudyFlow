import type { ReactNode } from "react";
import { NavLink } from "@/components/nav-link";
import { getMessages } from "@/lib/i18n";

const tabClass =
  "-mb-px flex min-h-11 items-center border-b-[3px] border-transparent px-4 font-semibold text-muted-foreground hover:text-foreground aria-[current]:border-primary aria-[current]:font-bold aria-[current]:text-foreground";

/** The library's two halves, the exams and the questions they are made of, under one title. */
export function LibraryHeader({ children }: { children: ReactNode }) {
  const { exams: text } = getMessages();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-4">
      <h1 className="text-3xl font-extrabold">{text.title}</h1>
      {/* On a phone the tabs come before the buttons, which would push them far down. */}
      <nav aria-label={text.title} className="flex w-full border-b border-line md:order-last">
        <NavLink href="/exams" className={tabClass}>
          {text.tabs.exams}
        </NavLink>
        <NavLink href="/questions" className={tabClass}>
          {text.tabs.questions}
        </NavLink>
      </nav>
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
}
