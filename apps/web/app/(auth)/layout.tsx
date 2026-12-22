import Link from "next/link";
import type { ReactNode } from "react";
import { getMessages } from "@/lib/i18n";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" className="text-lg font-semibold text-primary">
        {getMessages().app.name}
      </Link>
      <div className="flex flex-col gap-5 rounded-lg border bg-card p-6 text-card-foreground">
        {children}
      </div>
    </main>
  );
}
