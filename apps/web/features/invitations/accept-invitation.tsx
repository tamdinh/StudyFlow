"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import { acceptInvitationAction } from "./actions";

type AcceptInvitationProps = {
  token: string;
  /** For a teacher's invitation: the students this user can answer for. */
  students: { id: string; displayName: string }[];
};

export function AcceptInvitation({ token, students }: AcceptInvitationProps) {
  const { form, invite } = getMessages();
  const router = useRouter();
  const [studentId, setStudentId] = useState(students[0]?.id ?? null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const accept = () =>
    startTransition(async () => {
      const result = await acceptInvitationAction(token, studentId).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      if (result.ok) router.push("/dashboard");
      else setError(result.error);
    });

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert variant="error">{error}</Alert>}
      {students.length > 1 && (
        <FormField label={invite.chooseStudent}>
          {(control) => (
            <NativeSelect
              {...control}
              value={studentId ?? ""}
              onChange={(event) => setStudentId(event.target.value)}
            >
              {students.map(({ id, displayName }) => (
                <option key={id} value={id}>
                  {displayName}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      )}
      <Button onClick={accept} disabled={pending}>
        {students.length === 1 ? invite.acceptFor(students[0]!.displayName) : invite.accept}
      </Button>
    </div>
  );
}
