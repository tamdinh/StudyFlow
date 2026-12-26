import { NavLink } from "@/components/nav-link";
import { cn } from "@/lib/utils";

const tabClass =
  "-mb-px flex min-h-11 pointer-fine:min-h-10 items-center border-b-[3px] border-transparent px-4 font-semibold text-muted-foreground hover:text-foreground aria-[current]:border-primary aria-[current]:font-bold aria-[current]:text-foreground";

type TabsProps = {
  label: string;
  /** `exact` is for a tab whose address also starts the address of another one. */
  tabs: { href: string; label: string; exact?: boolean }[];
  className?: string;
};

/** The pages that share one title. */
export function Tabs({ label, tabs, className }: TabsProps) {
  return (
    <nav aria-label={label} className={cn("flex w-full border-b border-line", className)}>
      {tabs.map(({ href, label, exact }) => (
        <NavLink key={href} href={href} exact={exact} className={tabClass}>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
