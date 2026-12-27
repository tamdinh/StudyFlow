import type { ReactNode } from "react";
import { Tabs } from "@/components/tabs";
import { getMessages } from "@/lib/i18n";

type LibraryHeaderProps = {
  /** The page's main actions, beside its title. */
  children: ReactNode;
  /** Ways to other places. A phone has no room for them beside the title. */
  links?: ReactNode;
};

/** The library's two halves, the exams and the questions they are made of, under one title. */
export function LibraryHeader({ children, links }: LibraryHeaderProps) {
  const { exams: text } = getMessages();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
      <h1 className="mr-auto text-2xl font-extrabold">{text.title}</h1>
      {links && <div className="flex flex-wrap max-md:order-last max-md:w-full">{links}</div>}
      <div className="flex flex-wrap gap-2">{children}</div>
      <Tabs
        label={text.title}
        className="md:order-last"
        tabs={[
          { href: "/exams", label: text.tabs.exams },
          { href: "/questions", label: text.tabs.questions },
        ]}
      />
    </div>
  );
}
