import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { signOut } from "@/features/auth/actions";
import { isStudentAccount, requireLogin } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireLogin();
  const { nav, studentMode: text } = getMessages();
  const account = { href: "/account", label: nav.account };
  const links = user.studentMode
    ? [
        { href: "/learn", label: nav.learn },
        { href: "/unlock", label: text.unlock },
      ]
    : isStudentAccount(user)
      ? [{ href: "/learn", label: nav.learn }, account]
      : [
          { href: "/dashboard", label: nav.dashboard },
          { href: "/family", label: nav.family },
          { href: "/questions", label: nav.questions },
          { href: "/exams", label: nav.exams },
          account,
        ];
  return (
    <>
      <SiteHeader links={links}>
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
