import { Camera, Library, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { NavLink } from "@/components/nav-link";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type SiteLink = {
  href: string;
  label: string;
  also?: string[];
  /** On a phone this one is in the bar at the bottom. */
  main?: boolean;
};

type SiteHeaderProps = {
  links: SiteLink[];
  /** Shows the bar at the bottom of a phone, with taking a picture of an exam in its middle. */
  phoneBar?: boolean;
  children?: ReactNode;
};

const linkClass =
  "flex min-h-11 items-center border-b-[3px] border-transparent font-medium text-primary hover:text-primary-hover aria-[current]:border-primary aria-[current]:font-bold aria-[current]:text-foreground";

export function SiteHeader({ links, phoneBar = false, children }: SiteHeaderProps) {
  const { nav } = getMessages();
  return (
    <header className="border-b border-line bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-8 px-4 py-2 sm:px-6 lg:px-8">
        <Link href="/start" className="flex min-h-11 items-center">
          <Logo />
        </Link>
        <nav
          aria-label={nav.label}
          className="order-last flex w-full flex-wrap gap-x-5 md:order-none md:w-auto md:flex-1"
        >
          {links.map(({ href, label, also, main }) => (
            <NavLink
              key={href}
              href={href}
              also={also}
              className={cn(linkClass, phoneBar && main && "max-md:hidden")}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        {children}
      </div>
    </header>
  );
}

const barClass =
  "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-sm font-bold text-muted-foreground aria-[current]:text-primary";

/** A parent's three usual steps, where a thumb reaches them. */
export function PhoneBar() {
  const { nav } = getMessages();
  return (
    <nav
      aria-label={nav.phoneLabel}
      className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 border-t bg-card px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <NavLink href="/exams" also={["/questions", "/curriculum"]} className={barClass}>
        <Library aria-hidden />
        {nav.exams}
      </NavLink>
      <Link
        href="/imports"
        className="flex min-h-14 flex-[1.2] items-center justify-center gap-2 rounded-2xl bg-primary font-extrabold text-primary-foreground shadow-[0_4px_0_var(--primary-shadow)]"
      >
        <Camera aria-hidden />
        {nav.capture}
      </Link>
      <NavLink href="/family" also={["/students", "/learn"]} className={barClass}>
        <Users aria-hidden />
        {nav.family}
      </NavLink>
    </nav>
  );
}
