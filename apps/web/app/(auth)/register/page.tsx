import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/features/auth/register-form";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.register.title };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <>
      <h1 className="text-2xl font-semibold">{auth.register.title}</h1>
      <RegisterForm />
      <p className="text-sm">
        {auth.register.hasAccount}{" "}
        <Link href="/login" className="text-primary underline underline-offset-4">
          {auth.login.title}
        </Link>
      </p>
    </>
  );
}
