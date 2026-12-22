"use client";

import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import { addToGroupAction } from "./actions";

type AddToGroupProps = { groupId: string; students: { id: string; displayName: string }[] };

/** Puts one of the teacher's students, who is not in the group yet, into it. */
export function AddToGroup({ groupId, students }: AddToGroupProps) {
  const { form, teaching } = getMessages();
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  // The student chosen last has left the list once they are in the group.
  const studentId = students.some(({ id }) => id === chosen) ? chosen : (students[0]?.id ?? "");

  const add = () =>
    startTransition(async () => {
      const result = await addToGroupAction(groupId, studentId).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setError(result.ok ? undefined : result.error);
    });

  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <FormField label={teaching.addStudent} error={error}>
          {(control) => (
            <NativeSelect
              {...control}
              value={studentId}
              onChange={(event) => setChosen(event.target.value)}
            >
              {students.map(({ id, displayName }) => (
                <option key={id} value={id}>
                  {displayName}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </div>
      <Button variant="outline" onClick={add} disabled={pending}>
        {teaching.add}
      </Button>
    </div>
  );
}
