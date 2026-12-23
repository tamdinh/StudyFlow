import type { ReactNode } from "react";
import { PhoneBar, SiteHeader, type SiteLink } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { signOut } from "@/features/auth/actions";
import { isAdmin, isStudentAccount, requireLogin } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireLogin();
  const { nav, studentMode: text } = getMessages();
  const account = { href: "/account", label: nav.account };
  const isParent = !user.studentMode && !isStudentAccount(user);
  const links: SiteLink[] = user.studentMode
    ? [
        { href: "/learn", label: nav.learn },
        { href: "/unlock", label: text.unlock },
      ]
    : !isParent
      ? [{ href: "/learn", label: nav.learn }, account]
      : [
          { href: "/exams", label: nav.exams, also: ["/imports"], main: true },
          { href: "/results", label: nav.results, main: true },
          { href: "/dashboard", label: nav.dashboard, also: ["/students", "/learn"] },
          { href: "/questions", label: nav.questions, also: ["/curriculum"] },
          { href: "/family", label: nav.family },
          account,
        ];
  if (await isAdmin(user)) links.push({ href: "/admin", label: nav.admin });
  return (
    <>
      <SiteHeader links={links} phoneBar={isParent}>
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="sm">
            {nav.signOut}
          </Button>
        </form>
      </SiteHeader>
      <main
        className={cn(
          "mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10",
          isParent && "max-md:pb-28",
        )}
      >
        {children}
      </main>
      {isParent && <PhoneBar />}
    </>
  );
}
