"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { getMessages } from "@/lib/i18n";

export function AdminNav() {
  const { admin } = getMessages();
  const path = usePathname();
  const pages = [
    { href: "/admin", label: admin.users },
    { href: "/admin/ai", label: admin.ai.title },
    { href: "/admin/backup", label: admin.backup.title },
  ];
  return (
    <nav aria-label={admin.sections} className="flex flex-wrap gap-6 border-b border-line">
      {pages.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : undefined}
          className="-mb-px flex min-h-11 items-center border-b-[3px] border-transparent font-semibold aria-[current]:border-primary aria-[current]:text-primary"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
