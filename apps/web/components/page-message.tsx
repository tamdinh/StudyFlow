import type { ReactNode } from "react";
import { Mascot } from "@/components/brand/mascot";

type PageMessageProps = {
  title: string;
  description: string;
  children?: ReactNode;
};

/** A whole page that carries one message, such as "not found". */
export function PageMessage({ title, description, children }: PageMessageProps) {
  return (
    <main className="bg-grid-paper flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-xl flex-col gap-4 rounded-xl border bg-card p-6 sm:p-10">
        <Mascot className="w-20" />
        <h1 className="text-3xl font-extrabold text-balance">{title}</h1>
        <p className="text-lg text-muted-foreground">{description}</p>
        {children}
      </div>
    </main>
  );
}
