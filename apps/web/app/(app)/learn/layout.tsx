import type { ReactNode } from "react";

/** The pages of a child are on squared paper. */
export default function LearnLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div aria-hidden className="bg-grid-paper fixed inset-0 -z-10" />
      {children}
    </>
  );
}
