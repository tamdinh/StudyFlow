import Link from "next/link";
import type { ReactNode } from "react";
import { getMessages } from "@/lib/i18n";

type SiteHeaderProps = {
  links: { href: string; label: string }[];
  children?: ReactNode;
};

export function SiteHeader({ links, children }: SiteHeaderProps) {
  const { app, nav } = getMessages();
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-4 py-2 sm:px-6">
        <Link href="/dashboard" className="py-2 text-lg font-semibold text-primary">
          {app.name}
        </Link>
        <nav
          aria-label={nav.label}
          className="order-last flex w-full flex-wrap gap-x-5 sm:order-none sm:w-auto sm:flex-1"
        >
          {links.map(({ href, label }) => (
            <Link key={href} href={href} className="py-3 text-sm font-medium hover:text-primary">
              {label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </header>
  );
}
