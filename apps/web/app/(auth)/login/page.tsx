import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { Mascot } from "@/components/brand/mascot";
import { Alert } from "@/components/ui/alert";
import { LoginForm } from "@/features/auth/login-form";
import { SamplePaper } from "@/features/auth/sample-paper";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { pathAfterLogin } from "@/lib/invite-path";
import { isRegistrationOpen } from "@/services/admin";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.login.title };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, notice } = await searchParams;
  const destination = pathAfterLogin(next);
  if (await getCurrentUser()) redirect(destination);
  const registrationOpen = await isRegistrationOpen(getDatabase());
  return (
    <div className="grid min-h-dvh bg-card lg:grid-cols-2">
      <div className="bg-grid-paper flex items-center justify-center max-lg:pt-4 lg:p-10">
        <div className="hidden w-full justify-center lg:flex">
          <SamplePaper />
        </div>
        <Mascot className="w-24 lg:hidden" />
      </div>
      <main className="flex items-start justify-center px-6 py-8 lg:items-center">
        <div className="flex w-full max-w-md flex-col gap-6">
          <Link href="/" className="self-start">
            <Logo />
          </Link>
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-extrabold">{auth.login.title}</h1>
            <p className="text-muted-foreground">{auth.login.tagline}</p>
          </div>
          {notice === "confirm-failed" && <Alert>{auth.notices.confirmFailed}</Alert>}
          <LoginForm next={destination} />
          {registrationOpen && (
            <p className="border-t border-line pt-4">
              {auth.login.noAccount}{" "}
              <Link
                href="/register"
                className="font-bold text-primary underline underline-offset-4"
              >
                {auth.register.title}
              </Link>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
