import type { Metadata } from "next";
import { updateStudentAction } from "@/features/students/actions";
import { DeleteStudent } from "@/features/students/delete-student";
import { findStudent } from "@/features/students/find-student";
import { StudentForm } from "@/features/students/student-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { fields, form, students } = getMessages();

export const metadata: Metadata = { title: students.editTitle };

export default async function EditStudentPage({ params }: PageProps<"/students/[studentId]">) {
  const { claims } = await requireAdult();
  const student = await findStudent(claims, (await params).studentId);
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <h1 className="text-2xl font-semibold">{students.editTitle}</h1>
      <StudentForm
        save={updateStudentAction.bind(null, student.id)}
        submitLabel={form.save}
        nameLabel={fields.studentName}
        defaultValues={{ displayName: student.displayName, gradeLevel: student.gradeLevel }}
        returnTo="/dashboard"
      />
      {/* A student with a login owns their profile, so the family cannot delete it. */}
      {!student.userId && (
        <div className="border-t pt-6">
          <DeleteStudent studentId={student.id} name={student.displayName} />
        </div>
      )}
    </div>
  );
}
