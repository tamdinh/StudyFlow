"use client";

import { getMessages } from "@/lib/i18n";
import type { CurriculumEntry } from "@/lib/question-schemas";
import { addToCurriculumAction } from "./actions";
import { NameForm } from "./name-form";

type AddEntryProps = {
  /** Everything but the name. */
  entry: DistributiveOmit<CurriculumEntry, "name">;
  /** For a subtopic: the topic's name. */
  parentName?: string;
};

type DistributiveOmit<Type, Key extends PropertyKey> = Type extends unknown
  ? Omit<Type, Key>
  : never;

export function AddEntry({ entry, parentName = "" }: AddEntryProps) {
  const { curriculum: text } = getMessages();
  const labels = {
    subject: [text.newSubject, text.addSubject],
    curriculum: [text.newCurriculum, text.addCurriculum],
    topic: [text.newTopic, text.addTopic],
    subtopic: [text.newSubtopic(parentName), text.addSubtopic],
  } as const;
  const [label, submitLabel] = labels[entry.kind];
  return (
    <NameForm
      label={label}
      submitLabel={submitLabel}
      save={(name) => addToCurriculumAction({ ...entry, name } as CurriculumEntry)}
    />
  );
}
