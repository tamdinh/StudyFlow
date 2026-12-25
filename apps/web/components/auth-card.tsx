import Link from "@/components/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { Mascot } from "@/components/brand/mascot";
import { cn } from "@/lib/utils";

type AuthCardProps = {
  title: string;
  description?: string;
  /** Beside the heading. */
  mascot?: boolean;
  className?: string;
  children: ReactNode;
};

/** A card on squared paper, for the pages before anyone is signed in. */
export function AuthCard({ title, description, mascot, className, children }: AuthCardProps) {
  return (
    <main className="bg-grid-paper flex min-h-dvh items-center justify-center px-4 py-8">
      <div
        className={cn(
          "flex w-full max-w-md flex-col gap-6 rounded-xl border bg-card p-6 sm:p-10",
          className,
        )}
      >
        <Link href="/" className="self-start">
          <Logo />
        </Link>
        <div className="flex items-center gap-5">
          {mascot && <Mascot className="w-20" />}
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-extrabold">{title}</h1>
            {description && <p className="text-muted-foreground">{description}</p>}
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}
