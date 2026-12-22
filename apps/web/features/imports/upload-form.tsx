"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Classification, type Placement } from "@/features/questions/classification";
import { getMessages } from "@/lib/i18n";
import {
  IMPORT_HEADER,
  MAX_DOCUMENT_BYTES,
  uploadResponseSchema,
  type ImportRequest,
} from "@/lib/import-schemas";
import { difficulties, type Difficulty } from "@/lib/question-schemas";
import type { CurriculumTree } from "@/services/curriculum";

type UploadFormProps = { curriculum: CurriculumTree; initialPlacement: Placement };

/** A tag that finds these questions again, for example to make an exam of them. */
const tagFrom = (fileName: string) =>
  fileName
    .replace(/\.[^.]*$/, "")
    .replace(/[\s,_]+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();

export function UploadForm({ curriculum, initialPlacement }: UploadFormProps) {
  const { form, imports: text, questions } = getMessages();
  const router = useRouter();
  const [file, setFile] = useState<File>();
  const [placement, setPlacement] = useState(initialPlacement);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [tags, setTags] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const upload = () =>
    startTransition(async () => {
      if (!file) return;
      setError(undefined);
      if (file.size > MAX_DOCUMENT_BYTES) return setError(text.uploadErrors.size);
      const request: ImportRequest = {
        fileName: file.name,
        details: {
          ...placement,
          difficulty,
          tags: tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        },
      };
      try {
        const response = await fetch("/api/v1/document-imports", {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            [IMPORT_HEADER]: encodeURIComponent(JSON.stringify(request)),
          },
          body: file,
        });
        const answer = uploadResponseSchema.safeParse(await response.json());
        if (!answer.success) setError(questions.invalid);
        else if ("error" in answer.data) setError(text.uploadErrors[answer.data.error]);
        else router.push(`/imports/${answer.data.id}`);
      } catch {
        setError(form.requestFailed);
      }
    });

  return (
    <form
      method="post"
      className="flex flex-col gap-5 rounded-lg border bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        upload();
      }}
    >
      <FormField label={text.file} hint={text.fileHint}>
        {(control) => (
          <Input
            {...control}
            type="file"
            required
            accept=".pdf,.docx,.jpg,.jpeg,.png"
            className="py-2"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              setFile(chosen);
              setTags(chosen ? tagFrom(chosen.name) : "");
            }}
          />
        )}
      </FormField>
      <p className="text-sm text-muted-foreground">{text.privacy}</p>
      <fieldset className="flex flex-col gap-4 border-t pt-4">
        <legend className="float-left font-semibold">{text.details}</legend>
        <p className="clear-both text-sm text-muted-foreground">{text.detailsHint}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Classification
            details={placement}
            curriculum={curriculum}
            onChange={(change) => setPlacement((current) => ({ ...current, ...change }))}
          />
          <FormField label={questions.fields.difficulty}>
            {(control) => (
              <NativeSelect
                {...control}
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value as Difficulty)}
              >
                {difficulties.map((level) => (
                  <option key={level} value={level}>
                    {questions.difficulties[level]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField label={questions.fields.tags} hint={questions.fields.tagsHint}>
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
              />
            )}
          </FormField>
        </div>
      </fieldset>
      {error && <Alert variant="error">{error}</Alert>}
      <SubmitButton pending={pending}>{pending ? text.uploading : text.submit}</SubmitButton>
    </form>
  );
}
