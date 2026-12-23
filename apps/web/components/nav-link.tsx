"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";

type NavLinkProps = ComponentProps<typeof Link> & {
  href: string;
  /** Other addresses that belong to this entry. */
  also?: string[];
};

/** A link that says when the page it leads to is open. */
export function NavLink({ href, also = [], ...props }: NavLinkProps) {
  const path = usePathname();
  const isHere = [href, ...also].some((own) => path === own || path.startsWith(`${own}/`));
  return <Link href={href} aria-current={isHere ? "page" : undefined} {...props} />;
}
