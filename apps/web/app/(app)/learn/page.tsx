import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getOwnStudent } from "@/services/students";

/** Sends a student to their own page. Anyone else chooses a student on the dashboard. */
export default async function LearnPage() {
  const { claims } = await requireUser();
  const student = await getOwnStudent(getDatabase(), claims);
  redirect(student ? `/learn/${student.id}` : "/dashboard");
}
