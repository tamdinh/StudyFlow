import type { Metadata } from "next";
import { ConfirmAction } from "@/components/confirm-action";
import { removeStudentAction } from "@/features/family/actions";
import { deleteStudentAction, updateStudentAction } from "@/features/students/actions";
import { findStudent } from "@/features/students/find-student";
import { StudentForm } from "@/features/students/student-form";
import { StudentTeachers } from "@/features/teaching/student-teachers";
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
      <StudentTeachers claims={claims} studentId={student.id} />
      <div className="flex flex-col border-t pt-6">
        {/* A student with a login owns their profile, so the family can only let them go. */}
        {student.userId ? (
          <ConfirmAction
            label={students.remove}
            title={students.removeTitle(student.displayName)}
            hint={students.removeHint}
            action={removeStudentAction.bind(null, student.id)}
            returnTo="/dashboard"
          />
        ) : (
          <ConfirmAction
            label={students.delete}
            title={students.deleteTitle(student.displayName)}
            hint={students.deleteHint}
            action={deleteStudentAction.bind(null, student.id)}
            returnTo="/dashboard"
          />
        )}
      </div>
    </div>
  );
}
