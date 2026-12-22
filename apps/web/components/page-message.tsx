import type { ReactNode } from "react";

type PageMessageProps = {
  title: string;
  description: string;
  children?: ReactNode;
};

/** A whole page that carries one message, such as "not found". */
export function PageMessage({ title, description, children }: PageMessageProps) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
      <p className="text-lg text-muted-foreground">{description}</p>
      {children}
    </main>
  );
}
