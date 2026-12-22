import "server-only";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { ConfirmAction } from "@/components/confirm-action";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getOwnStudentFamilyName } from "@/services/families";
import { removeStudentAction } from "./actions";

/** For a student with a login: the family whose adults can see them. */
export async function StudentFamily({
  claims,
  studentId,
}: {
  claims: UserClaims;
  studentId: string;
}) {
  const { family } = getMessages();
  const name = await getOwnStudentFamilyName(getDatabase(), claims);
  return (
    <section aria-labelledby="family" className="flex flex-col gap-3 border-t pt-6">
      <h2 id="family" className="text-lg font-semibold">
        {family.studentTitle}
      </h2>
      <p className={name ? "wrap-anywhere" : "text-muted-foreground"}>
        {name ?? family.studentNone}
      </p>
      {name && (
        <ConfirmAction
          size="sm"
          label={family.leave}
          title={family.leaveTitle(name)}
          hint={family.studentLeaveHint}
          action={removeStudentAction.bind(null, studentId)}
        />
      )}
    </section>
  );
}
