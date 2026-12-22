"use client";

import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import type { QuestionDraft } from "@/lib/question-schemas";
import type { CurriculumTree } from "@/services/curriculum";

/** Where a question belongs in the curriculum. */
export type Placement = Pick<
  QuestionDraft["details"],
  "subjectId" | "gradeId" | "curriculumId" | "topicId" | "subtopicId"
>;

type ClassificationProps = {
  details: Placement;
  curriculum: CurriculumTree;
  onChange: (change: Partial<Placement>) => void;
};

/** Each choice narrows the next one, and changing it clears what no longer fits. */
export function Classification({ details, curriculum, onChange }: ClassificationProps) {
  const { fields } = getMessages().questions;
  const curricula = curriculum.curricula.filter(
    ({ subjectId, gradeId }) => subjectId === details.subjectId && gradeId === details.gradeId,
  );
  const topics = curricula.find(({ id }) => id === details.curriculumId)?.topics ?? [];
  const subtopics = topics.find(({ id }) => id === details.topicId)?.subtopics ?? [];
  const cleared = { curriculumId: null, topicId: null, subtopicId: null };
  const selects = [
    {
      label: fields.subject,
      value: details.subjectId,
      options: curriculum.subjects,
      isRequired: true,
      change: (id: string) => ({ ...cleared, subjectId: id }),
    },
    {
      label: fields.grade,
      value: details.gradeId,
      options: curriculum.grades,
      isRequired: true,
      change: (id: string) => ({ ...cleared, gradeId: id }),
    },
    {
      label: fields.curriculum,
      value: details.curriculumId,
      options: curricula,
      change: (id: string) => ({ ...cleared, curriculumId: id || null }),
    },
    {
      label: fields.topic,
      value: details.topicId,
      options: topics,
      change: (id: string) => ({ topicId: id || null, subtopicId: null }),
    },
    {
      label: fields.subtopic,
      value: details.subtopicId,
      options: subtopics,
      change: (id: string) => ({ subtopicId: id || null }),
    },
  ];
  return selects.map(({ label, value, options, isRequired, change }) => (
    <FormField key={label} label={label}>
      {(control) => (
        <NativeSelect
          {...control}
          value={value ?? ""}
          disabled={options.length === 0}
          onChange={(event) => onChange(change(event.target.value))}
        >
          {!isRequired && <option value="">{fields.noChoice}</option>}
          {options.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      )}
    </FormField>
  ));
}
