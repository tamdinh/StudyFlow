"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { FormField } from "@/components/form-field";
import { PageLoading } from "@/components/page-loading";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";

type Named = { id: string; name: string };
type SubjectGradePickerProps = {
  subjects: Named[];
  grades: Named[];
  subjectId: string;
  gradeId: string;
};

/** Chooses whose curricula the page shows, by changing its address. */
export function SubjectGradePicker({
  subjects,
  grades,
  subjectId,
  gradeId,
}: SubjectGradePickerProps) {
  const { fields } = getMessages().questions;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const show = (subject: string, grade: string) =>
    startTransition(() => {
      router.push(`/curriculum?subject=${subject}&grade=${grade}`, { scroll: false });
    });
  const options = (list: Named[]) =>
    list.map(({ id, name }) => (
      <option key={id} value={id}>
        {name}
      </option>
    ));
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {pending && <PageLoading />}
      <FormField label={fields.subject}>
        {(control) => (
          <NativeSelect
            {...control}
            value={subjectId}
            onChange={(event) => show(event.target.value, gradeId)}
          >
            {options(subjects)}
          </NativeSelect>
        )}
      </FormField>
      <FormField label={fields.grade}>
        {(control) => (
          <NativeSelect
            {...control}
            value={gradeId}
            onChange={(event) => show(subjectId, event.target.value)}
          >
            {options(grades)}
          </NativeSelect>
        )}
      </FormField>
    </div>
  );
}
