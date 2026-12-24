import type { ReactNode } from "react";
import { getMessages } from "@/lib/i18n";

export function NoChildren({ children }: { children?: ReactNode }) {
  const { family: text } = getMessages();
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-dashed bg-card p-6">
      <div>
        <p className="font-medium">{text.noChildren}</p>
        <p className="mt-1 text-muted-foreground">{text.noChildrenHint}</p>
      </div>
      {children}
    </div>
  );
}
