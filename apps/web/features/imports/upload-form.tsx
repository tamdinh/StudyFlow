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
  MAX_PAGES,
  uploadResponseSchema,
  type ImportRequest,
} from "@/lib/import-schemas";
import { difficulties, type Difficulty } from "@/lib/question-schemas";
import type { CurriculumTree } from "@/services/curriculum";
import { combinePhotos } from "./combine-photos";

type UploadFormProps = { curriculum: CurriculumTree; initialPlacement: Placement };

/** A tag that finds these questions again, for example to make an exam of them. */
const tagFrom = (fileName: string) =>
  fileName
    .replace(/\.[^.]*$/, "")
    .replace(/[\s,_]+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();

const isPhoto = (file: File) => file.type.startsWith("image/");

/** By name, IMG_9 before IMG_10: cameras count. */
const inOrder = (a: File, b: File) => a.name.localeCompare(b.name, "vi", { numeric: true });

export function UploadForm({ curriculum, initialPlacement }: UploadFormProps) {
  const { form, imports: text, questions } = getMessages();
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [placement, setPlacement] = useState(initialPlacement);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [tags, setTags] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const upload = () =>
    startTransition(async () => {
      const [first] = files;
      if (!first) return;
      setError(undefined);
      let document: Blob = first;
      let fileName = first.name;
      if (files.length > 1 && !files.every(isPhoto)) return setError(text.onlyPhotosTogether);
      if (files.length > MAX_PAGES) return setError(text.failures.tooManyPages);
      if (files.length > 1 || (isPhoto(first) && !/^image\/(jpeg|png)$/.test(first.type))) {
        try {
          document = await combinePhotos(files);
        } catch {
          return setError(text.uploadErrors.type);
        }
        fileName = `${fileName.replace(/\.[^.]*$/, "")}.pdf`;
      }
      if (document.size > MAX_DOCUMENT_BYTES) return setError(text.uploadErrors.size);
      const request: ImportRequest = {
        fileName,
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
          body: document,
        });
        // The server's own errors are not JSON. They are not a problem with the user's network.
        if (response.status === 500) return setError(form.serverError);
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
            multiple
            accept=".pdf,.docx,image/*"
            className="py-2"
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])].sort(inOrder);
              setFiles(chosen);
              setTags(chosen[0] ? tagFrom(chosen[0].name) : "");
            }}
          />
        )}
      </FormField>
      {files.length > 1 && (
        <div className="text-sm">
          <p className="font-medium">{text.pageOrder}</p>
          <ol className="mt-1 list-decimal pl-6 wrap-anywhere">
            {files.map((file) => (
              <li key={`${file.name}-${file.lastModified}`}>{file.name}</li>
            ))}
          </ol>
        </div>
      )}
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
