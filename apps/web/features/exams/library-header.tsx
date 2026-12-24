import type { ReactNode } from "react";
import { Tabs } from "@/components/tabs";
import { getMessages } from "@/lib/i18n";

/** The library's two halves, the exams and the questions they are made of, under one title. */
export function LibraryHeader({ children }: { children: ReactNode }) {
  const { exams: text } = getMessages();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-4">
      <h1 className="text-3xl font-extrabold">{text.title}</h1>
      {/* On a phone the tabs come before the buttons, which would push them far down. */}
      <Tabs
        label={text.title}
        className="md:order-last"
        tabs={[
          { href: "/exams", label: text.tabs.exams },
          { href: "/questions", label: text.tabs.questions },
        ]}
      />
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
}
