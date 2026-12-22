import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { ConfirmAction } from "@/components/confirm-action";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listTeachers } from "@/services/teaching";
import { endTeachingAction } from "./actions";

/** Which teachers can see a student, with a way to stop each of them. */
export async function StudentTeachers({
  claims,
  studentId,
}: {
  claims: UserClaims;
  studentId: string;
}) {
  const { teachers: text } = getMessages();
  const teachers = await listTeachers(getDatabase(), claims, studentId);
  return (
    <section aria-labelledby="teachers" className="flex flex-col gap-3 border-t pt-6">
      <h2 id="teachers" className="text-lg font-semibold">
        {text.title}
      </h2>
      {teachers.length === 0 ? (
        <p className="text-muted-foreground">{text.none}</p>
      ) : (
        <ul className="divide-y rounded-md border bg-card">
          {teachers.map(({ id, displayName }) => (
            <li key={id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
              <span className="wrap-anywhere">{displayName}</span>
              <ConfirmAction
                size="sm"
                label={text.end}
                title={text.endTitle(displayName)}
                hint={text.endHint}
                action={endTeachingAction.bind(null, id, studentId)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
