"use client";

import Link from "@/components/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";

type NavLinkProps = ComponentProps<typeof Link> & {
  href: string;
  /** Other addresses that belong to this entry. */
  also?: string[];
  /** Only this very address counts, not the ones below it. */
  exact?: boolean;
};

/** A link that says when the page it leads to is open. */
export function NavLink({ href, also = [], exact = false, ...props }: NavLinkProps) {
  const path = usePathname();
  const isHere = [href, ...also].some(
    (own) => path === own || (!exact && path.startsWith(`${own}/`)),
  );
  return <Link href={href} aria-current={isHere ? "page" : undefined} {...props} />;
}
