import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { RegisterForm } from "@/features/auth/register-form";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.register.title };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/start");
  return (
    <AuthCard
      title={auth.register.title}
      description={auth.register.description}
      mascot
      className="max-w-xl"
    >
      <RegisterForm />
      <p className="border-t border-line pt-4">
        {auth.register.hasAccount}{" "}
        <Link href="/login" className="font-bold text-primary underline underline-offset-4">
          {auth.login.title}
        </Link>
      </p>
    </AuthCard>
  );
}
