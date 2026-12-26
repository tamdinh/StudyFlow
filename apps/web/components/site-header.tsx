import { Library, Users } from "lucide-react";
import Link from "@/components/link";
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
  /** Shown instead of the label on a phone with the bar, to keep the header in one row. */
  icon?: ReactNode;
};

type SiteHeaderProps = {
  links: SiteLink[];
  /** Shows the bar at the bottom of a phone, with taking a picture of an exam in its middle. */
  phoneBar?: boolean;
  children?: ReactNode;
};

const linkClass =
  "flex min-h-11 items-center border-b-[3px] border-transparent font-medium text-primary hover:text-primary-hover aria-[current]:border-primary aria-[current]:font-bold aria-[current]:text-foreground pointer-fine:min-h-10";

export function SiteHeader({ links, phoneBar = false, children }: SiteHeaderProps) {
  const { nav } = getMessages();
  return (
    <header className="border-b border-line bg-card">
      <div className="flex flex-wrap items-center justify-between gap-x-8 px-4 py-1.5 sm:px-6 lg:px-8">
        <Link href="/start" className="flex min-h-11 items-center">
          <Logo />
        </Link>
        <nav
          aria-label={nav.label}
          className={cn(
            "flex flex-wrap gap-x-5 md:order-none md:flex-1",
            phoneBar ? "max-md:ml-auto max-md:gap-x-1" : "order-last w-full md:w-auto",
          )}
        >
          {links.map(({ href, label, also, main, icon }) => (
            <NavLink
              key={href}
              href={href}
              also={also}
              className={cn(
                linkClass,
                phoneBar && main && "max-md:hidden",
                phoneBar && icon && "max-md:min-w-11 max-md:justify-center",
              )}
            >
              {phoneBar && icon ? (
                <>
                  <span aria-hidden className="md:hidden">
                    {icon}
                  </span>
                  <span className="max-md:sr-only">{label}</span>
                </>
              ) : (
                label
              )}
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

/** A parent's three usual steps, where a thumb reaches them. The middle one is given. */
export function PhoneBar({ children }: { children: ReactNode }) {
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
      {children}
      <NavLink href="/family" also={["/students", "/learn"]} className={barClass}>
        <Users aria-hidden />
        {nav.family}
      </NavLink>
    </nav>
  );
}
