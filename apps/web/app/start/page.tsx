import { redirect } from "next/navigation";
import { isStudentAccount, requireUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { listFamilyStudents } from "@/services/students";

/** Where someone begins: a child at their desk, a parent at their exams or at adding a child. */
export default async function StartPage() {
  const user = await requireUser();
  if (isStudentAccount(user)) redirect("/learn");
  const children = await listFamilyStudents(getDatabase(), user.claims);
  redirect(children.length > 0 ? "/exams" : "/dashboard");
}
