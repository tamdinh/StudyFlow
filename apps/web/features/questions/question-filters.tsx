"use client";

import { questionTypes } from "@studyflow/question-schema";
import { SlidersHorizontal } from "lucide-react";
import Form from "next/form";
import { useId, useState } from "react";
import Link from "@/components/link";
import { FormButton } from "@/components/form-button";
import { FormField } from "@/components/form-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";
import { difficulties, questionStatuses, type QuestionFilters } from "@/lib/question-schemas";
import { cn } from "@/lib/utils";
import type { CurriculumTree } from "@/services/curriculum";

type QuestionFiltersFormProps = {
  filters: QuestionFilters;
  curriculum: CurriculumTree;
  tags: { id: string; name: string }[];
  isFiltered: boolean;
};

type Option = { value: string; label: string };
type OptionGroup = { label: string; options: Option[] };

const named = (list: { id: string; name: string }[]) =>
  list.map(({ id, name }) => ({ value: id, label: name }));

/** A form that works as an ordinary one, and puts the filters in the address, so a filtered list can be bookmarked. */
export function QuestionFiltersForm({
  filters,
  curriculum,
  tags,
  isFiltered,
}: QuestionFiltersFormProps) {
  const text = getMessages().questions;
  const moreId = useId();
  const nameOf = (list: { id: string; name: string }[], wanted: string) =>
    list.find(({ id }) => id === wanted)?.name ?? "";
  const topicGroups: OptionGroup[] = curriculum.curricula
    .filter(
      ({ subjectId, gradeId, topics }) =>
        topics.length > 0 &&
        (!filters.subject || filters.subject === subjectId) &&
        (!filters.grade || filters.grade === gradeId),
    )
    .map(({ name, subjectId, gradeId, topics }) => ({
      label: [
        nameOf(curriculum.subjects, subjectId),
        nameOf(curriculum.grades, gradeId),
        name,
      ].join(" · "),
      options: named(topics),
    }));

  const selects: { name: keyof QuestionFilters; label: string; options: Option[] }[] = [
    { name: "subject", label: text.fields.subject, options: named(curriculum.subjects) },
    { name: "grade", label: text.fields.grade, options: named(curriculum.grades) },
    { name: "topic", label: text.fields.topic, options: [] },
    {
      name: "type",
      label: text.fields.type,
      options: questionTypes.map((type) => ({ value: type, label: text.types[type] })),
    },
    {
      name: "difficulty",
      label: text.fields.difficulty,
      options: difficulties.map((value) => ({ value, label: text.difficulties[value] })),
    },
    {
      name: "status",
      label: text.fields.status,
      options: questionStatuses.map((value) => ({ value, label: text.statuses[value] })),
    },
    { name: "tag", label: text.fields.tag, options: named(tags) },
  ];

  const chosen = selects.filter(({ name }) => filters[name]).length;
  const [open, setOpen] = useState(chosen > 0);

  return (
    <Form
      action="/questions"
      role="search"
      aria-label={text.filters.label}
      className="grid items-end gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <FormField label={text.filters.search}>
        {(control) => <Input {...control} type="search" name="q" defaultValue={filters.q} />}
      </FormField>
      {/* Hidden fields are still sent, so what was chosen keeps applying. */}
      <div id={moreId} className={cn("contents", !open && "max-md:hidden")}>
        {selects.map(({ name, label, options }) => (
          <FormField key={name} label={label}>
            {(control) => (
              <NativeSelect {...control} name={name} defaultValue={filters[name] ?? ""}>
                <option value="">
                  {name === "status" ? text.filters.allButArchived : text.filters.all}
                </option>
                {options.map(({ value, label: optionLabel }) => (
                  <option key={value} value={value}>
                    {optionLabel}
                  </option>
                ))}
                {name === "topic" &&
                  topicGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map(({ value, label: optionLabel }) => (
                        <option key={value} value={value}>
                          {optionLabel}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </NativeSelect>
            )}
          </FormField>
        ))}
      </div>
      <div className="flex gap-3">
        <FormButton>{text.filters.apply}</FormButton>
        {isFiltered && (
          <Link href="/questions" className={buttonVariants({ variant: "outline" })}>
            {text.filters.clear}
          </Link>
        )}
        <Button
          variant="outline"
          className="ml-auto md:hidden"
          aria-expanded={open}
          aria-controls={moreId}
          onClick={() => setOpen(!open)}
        >
          <SlidersHorizontal aria-hidden className="size-4" />
          {text.filters.more(chosen)}
        </Button>
      </div>
    </Form>
  );
}
