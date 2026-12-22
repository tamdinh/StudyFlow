import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { LoginForm } from "@/features/auth/login-form";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";
import { pathAfterLogin } from "@/lib/invite-path";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.login.title };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, notice } = await searchParams;
  const destination = pathAfterLogin(next);
  if (await getCurrentUser()) redirect(destination);
  return (
    <>
      <h1 className="text-2xl font-semibold">{auth.login.title}</h1>
      {notice === "confirm-failed" && <Alert>{auth.notices.confirmFailed}</Alert>}
      <LoginForm next={destination} />
      <p className="text-sm">
        <Link href="/forgot-password" className="text-primary underline underline-offset-4">
          {auth.login.forgot}
        </Link>
      </p>
      <p className="text-sm">
        {auth.login.noAccount}{" "}
        <Link href="/register" className="text-primary underline underline-offset-4">
          {auth.register.title}
        </Link>
      </p>
    </>
  );
}
