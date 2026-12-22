import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { signOut } from "@/features/auth/actions";
import { isStudentAccount, requireUser } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const { nav } = getMessages();
  const { roles } = user.profile;
  const links = isStudentAccount(user)
    ? [{ href: "/learn", label: nav.learn }]
    : [
        { href: "/dashboard", label: nav.dashboard },
        ...(roles.includes("parent") ? [{ href: "/family", label: nav.family }] : []),
        ...(roles.includes("teacher") ? [{ href: "/teaching", label: nav.teaching }] : []),
        { href: "/questions", label: nav.questions },
      ];
  return (
    <>
      <SiteHeader links={[...links, { href: "/account", label: nav.account }]}>
        <form action={signOut}>
          <Button type="submit" variant="outline" size="sm">
            {nav.signOut}
          </Button>
        </form>
      </SiteHeader>
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6">
        {children}
      </main>
    </>
  );
}
