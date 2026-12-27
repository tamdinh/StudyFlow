import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import Link from "@/components/link";

/** Above a page's title: the way back to the list it belongs to. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="-mb-1 -ml-1 flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-muted-foreground hover:text-primary pointer-fine:min-h-6"
    >
      <ChevronLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}
