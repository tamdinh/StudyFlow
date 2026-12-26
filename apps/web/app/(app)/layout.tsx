import type { ReactNode } from "react";
import { PhoneBar, SiteHeader, type SiteLink } from "@/components/site-header";
import { FormButton } from "@/components/form-button";
import { signOut } from "@/features/auth/actions";
import { CaptureButton } from "@/features/imports/capture-button";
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
          {
            href: "/exams",
            label: nav.exams,
            also: ["/imports", "/questions", "/curriculum"],
            main: true,
          },
          { href: "/family", label: nav.family, also: ["/students", "/learn"], main: true },
          account,
        ];
  if (await isAdmin(user)) links.push({ href: "/admin", label: nav.admin });
  return (
    <>
      <SiteHeader links={links} phoneBar={isParent}>
        <form action={signOut}>
          <FormButton variant="ghost" size="sm">
            {nav.signOut}
          </FormButton>
        </form>
      </SiteHeader>
      <main
        className={cn(
          "flex w-full flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8 lg:px-8",
          isParent && "max-md:pb-28",
        )}
      >
        {children}
      </main>
      {isParent && (
        <PhoneBar>
          <CaptureButton />
        </PhoneBar>
      )}
    </>
  );
}
