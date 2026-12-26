import Link from "@/components/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { PlainFormButton } from "@/components/form-button";
import { AdminNav } from "@/features/admin/admin-nav";
import { signOut } from "@/features/auth/actions";
import { requireAdmin } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const linkClass = "flex min-h-11 items-center font-semibold underline-offset-4 hover:underline";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  const { admin, nav } = getMessages();
  return (
    <>
      <header className="bg-foreground text-card">
        <div className="flex w-full flex-wrap items-center justify-between gap-x-8 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <Logo inverted />
            <span className="font-heading text-xl font-extrabold">– {admin.area}</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/start" className={linkClass}>
              {admin.backToApp}
            </Link>
            <form action={signOut}>
              <PlainFormButton className={linkClass}>{nav.signOut}</PlainFormButton>
            </form>
          </div>
        </div>
      </header>
      <main className="flex w-full flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <AdminNav />
        {children}
      </main>
    </>
  );
}
