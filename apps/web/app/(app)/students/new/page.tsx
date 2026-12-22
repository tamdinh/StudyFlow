import type { Metadata } from "next";
import { createStudentAction } from "@/features/students/actions";
import { StudentForm } from "@/features/students/student-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { fields, students } = getMessages();

export const metadata: Metadata = { title: students.newTitle };

export default async function NewStudentPage() {
  await requireAdult();
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <h1 className="text-2xl font-semibold">{students.newTitle}</h1>
      <StudentForm
        save={createStudentAction}
        submitLabel={students.create}
        nameLabel={fields.studentName}
        returnTo="/dashboard"
      />
    </div>
  );
}
