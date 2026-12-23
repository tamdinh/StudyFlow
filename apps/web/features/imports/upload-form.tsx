"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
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
  linkRequestSchema,
  MAX_PAGES,
  uploadResponseSchema,
  type ImportOptions,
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

/** People copy addresses without it, and browsers accept that. */
const withProtocol = (url: string) => {
  const trimmed = url.trim();
  return /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

const isPhoto = (file: File) => file.type.startsWith("image/");

/** By name, IMG_9 before IMG_10: cameras count. */
const inOrder = (a: File, b: File) => a.name.localeCompare(b.name, "vi", { numeric: true });

export function UploadForm({ curriculum, initialPlacement }: UploadFormProps) {
  const { form, imports: text, questions } = getMessages();
  const router = useRouter();
  const examHintId = useId();
  const [source, setSource] = useState<"file" | "link">("file");
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [createExam, setCreateExam] = useState(true);
  const [placement, setPlacement] = useState(initialPlacement);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [tags, setTags] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const send = (path: string, init: RequestInit) =>
    fetch(path, { ...init, method: "POST" }).then(
      async (response) => {
        // The server's own errors are not JSON. They are not a problem with the user's network.
        const body: unknown = await response.json().catch(() => null);
        if (response.status >= 500 && body === null) return setError(form.serverError);
        const answer = uploadResponseSchema.safeParse(body);
        if (!answer.success) setError(questions.invalid);
        else if ("error" in answer.data) setError(text.uploadErrors[answer.data.error]);
        else router.push(`/imports/${answer.data.id}`);
      },
      () => setError(form.requestFailed),
    );

  const submit = () =>
    startTransition(async () => {
      setError(undefined);
      const options: ImportOptions = {
        details: {
          ...placement,
          difficulty,
          tags: tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        },
        createExam,
      };
      if (source === "link") {
        const link = linkRequestSchema.safeParse({ ...options, url: withProtocol(url) });
        if (!link.success) return setError(text.invalidLink);
        return send("/api/v1/document-imports/from-link", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(link.data),
        });
      }
      const [first] = files;
      if (!first) return;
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
      const request: ImportRequest = { ...options, fileName };
      return send("/api/v1/document-imports", {
        headers: {
          "Content-Type": "application/octet-stream",
          [IMPORT_HEADER]: encodeURIComponent(JSON.stringify(request)),
        },
        body: document,
      });
    });

  return (
    <form
      method="post"
      className="flex flex-col gap-5 rounded-lg border bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
        <legend className="mb-1.5 text-sm font-medium">{text.source}</legend>
        {(["file", "link"] as const).map((each) => (
          <label key={each} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name="source"
              className="size-5 accent-primary"
              checked={source === each}
              onChange={() => {
                setSource(each);
                setFiles([]);
                setTags("");
                setError(undefined);
              }}
            />
            {text.sources[each]}
          </label>
        ))}
      </fieldset>
      {source === "file" ? (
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
      ) : (
        <FormField label={text.link} hint={text.linkHint}>
          {(control) => (
            <Input
              {...control}
              // Not type="url", which refuses an address without https://.
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={2000}
              placeholder="https://"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          )}
        </FormField>
      )}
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
      <div className="flex flex-col gap-1">
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            aria-describedby={examHintId}
            checked={createExam}
            onChange={(event) => setCreateExam(event.target.checked)}
          />
          {text.createExam}
        </label>
        <p id={examHintId} className="text-sm text-muted-foreground">
          {text.createExamHint}
        </p>
      </div>
      <fieldset className="flex flex-col gap-4 border-t pt-4">
        <legend className="float-left font-semibold">{text.details}</legend>
        <p className="clear-both text-sm text-muted-foreground">
          {createExam ? text.detailsHintExam : text.detailsHint}
        </p>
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
      <SubmitButton pending={pending}>
        {pending ? text.uploadingFrom[source] : text.submits[source]}
      </SubmitButton>
    </form>
  );
}
