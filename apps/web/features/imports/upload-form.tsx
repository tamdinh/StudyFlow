"use client";

import { Camera as CameraIcon, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { isPhoto } from "@/lib/open-photo";
import { cn } from "@/lib/utils";
import type { CurriculumTree } from "@/services/curriculum";
import { Camera } from "./camera";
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

const extensionOf = (name: string) => /\.([a-z\d]{1,4})$/i.exec(name)?.[1]?.toUpperCase() ?? "?";

const megabytes = (bytes: number) =>
  `${Math.max(0.1, bytes / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} MB`;

/** By name, IMG_9 before IMG_10: cameras count. */
const inOrder = (a: File, b: File) => a.name.localeCompare(b.name, "vi", { numeric: true });

export function UploadForm({ curriculum, initialPlacement }: UploadFormProps) {
  const { form, imports: text, questions } = getMessages();
  const router = useRouter();
  const examHintId = useId();
  const officialHintId = useId();
  const [source, setSource] = useState<"file" | "link">("file");
  const [files, setFiles] = useState<File[]>([]);
  const [isAiming, setAiming] = useState(false);
  const [hasAnswersFile, setHasAnswersFile] = useState(false);
  const [answerFiles, setAnswerFiles] = useState<File[]>([]);
  const [examTitle, setExamTitle] = useState("");
  const [minutes, setMinutes] = useState("");
  const [url, setUrl] = useState("");
  const [createExam, setCreateExam] = useState(true);
  const [official, setOfficial] = useState(false);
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

  /** More photos are more pages. Anything else takes the place of what was chosen. */
  const add = (chosen: File[]) => {
    if (chosen.length === 0) return;
    const isMorePages = files.length > 0 && [...files, ...chosen].every(isPhoto);
    const all = isMorePages ? [...files, ...chosen] : chosen;
    if (!isMorePages || tags === "") setTags(tagFrom(all[0]!.name));
    setFiles(all);
    setError(undefined);
  };

  /** The chosen files as the one file that is uploaded, or what is wrong with them. */
  const asOneDocument = async (chosen: File[]) => {
    const first = chosen[0]!;
    if (chosen.length > 1 && !chosen.every(isPhoto)) return text.onlyPhotosTogether;
    if (chosen.length > MAX_PAGES) return text.failures.tooManyPages;
    if (chosen.length === 1 && (!isPhoto(first) || /^image\/(jpeg|png)$/.test(first.type))) {
      return { document: first as Blob, fileName: first.name };
    }
    try {
      const fileName = `${first.name.replace(/\.[^.]*$/, "")}.pdf`;
      return { document: await combinePhotos(chosen), fileName };
    } catch {
      return text.uploadErrors.type;
    }
  };

  const submit = () =>
    startTransition(async () => {
      setError(undefined);
      const duration = minutes.trim() === "" ? undefined : Number(minutes);
      if (
        duration !== undefined &&
        !(Number.isInteger(duration) && duration >= 1 && duration <= 1440)
      ) {
        return setError(text.invalidMinutes);
      }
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
        ...(createExam && {
          examTitle: examTitle.trim() || undefined,
          durationMinutes: duration,
          official,
        }),
      };
      if (source === "link") {
        const link = linkRequestSchema.safeParse({ ...options, url: withProtocol(url) });
        if (!link.success) return setError(text.invalidLink);
        return send("/api/v1/document-imports/from-link", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(link.data),
        });
      }
      if (files.length === 0) return setError(text.fileMissing);
      if (hasAnswersFile && answerFiles.length === 0) return setError(text.answers.missing);
      const exam = await asOneDocument(files);
      if (typeof exam === "string") return setError(exam);
      const answers = hasAnswersFile ? await asOneDocument(answerFiles) : null;
      if (typeof answers === "string") return setError(answers);
      const body = answers ? new Blob([exam.document, answers.document]) : exam.document;
      if (body.size > MAX_DOCUMENT_BYTES) return setError(text.uploadErrors.size);
      const request: ImportRequest = {
        ...options,
        fileName: exam.fileName,
        answersSize: answers?.document.size,
      };
      return send("/api/v1/document-imports", {
        headers: {
          "Content-Type": "application/octet-stream",
          [IMPORT_HEADER]: encodeURIComponent(JSON.stringify(request)),
        },
        body,
      });
    });

  const fileInput = (props: { label: string; accept: string }) => (
    <input
      type="file"
      multiple
      accept={props.accept}
      aria-label={props.label}
      className="absolute inset-0 size-full cursor-pointer opacity-0"
      onChange={(event) => {
        const chosen = [...(event.target.files ?? [])];
        // So that choosing the same file again is noticed.
        event.target.value = "";
        add(chosen.sort(inOrder));
      }}
    />
  );
  const focusRing =
    "has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring";

  return (
    <form
      method="post"
      noValidate
      className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <fieldset className="flex flex-wrap gap-x-6 gap-y-2">
          <legend className="mb-1.5 font-semibold">{text.source}</legend>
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
                  setHasAnswersFile(false);
                  setAnswerFiles([]);
                  setTags("");
                  setError(undefined);
                }}
              />
              {text.sources[each]}
            </label>
          ))}
        </fieldset>
        {source === "file" ? (
          <>
            <div
              className={cn(
                "relative flex min-h-60 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-primary/70 bg-card bg-[linear-gradient(var(--secondary)_1px,transparent_1px),linear-gradient(90deg,var(--secondary)_1px,transparent_1px)] bg-size-[28px_28px] p-6 text-center",
                focusRing,
              )}
            >
              <Upload aria-hidden className="size-11 text-primary" />
              <p className="bg-card px-2 text-xl font-bold">{text.drop}</p>
              <span aria-hidden="true" className={buttonVariants()}>
                {text.choose}
              </span>
              <p className="max-w-md bg-card px-2 text-sm text-muted-foreground">{text.fileHint}</p>
              {fileInput({ label: text.file, accept: ".pdf,.docx,image/*,.heic,.heif" })}
            </div>
            <Button
              variant="outline"
              size="lg"
              className="self-stretch sm:hidden"
              onClick={() => setAiming(true)}
            >
              <CameraIcon aria-hidden className="size-5" />
              {text.takePhoto}
            </Button>
            {isAiming && (
              <Camera
                before={files.filter(isPhoto).length}
                room={MAX_PAGES - files.filter(isPhoto).length}
                onDone={(chosen) => {
                  setAiming(false);
                  add(chosen);
                }}
                onCancel={() => setAiming(false)}
              />
            )}
            {files.length > 0 && (
              <div className="rounded-lg border bg-card px-5 py-2">
                {files.length > 1 && <p className="pt-2 text-sm font-semibold">{text.pageOrder}</p>}
                <ol className="divide-y divide-line">
                  {files.map((file, index) => (
                    <li key={`${index}-${file.name}`} className="flex items-center gap-4 py-3">
                      <span
                        aria-hidden="true"
                        className="grid h-14 w-12 shrink-0 place-items-center rounded-lg border-[1.5px] border-input text-xs font-bold"
                      >
                        {extensionOf(file.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold wrap-anywhere">{file.name}</span>
                        <span className="text-sm text-muted-foreground">
                          {megabytes(file.size)}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={text.removeFile(file.name)}
                        onClick={() => setFiles(files.filter((_, other) => other !== index))}
                      >
                        <X aria-hidden className="size-5" />
                      </Button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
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
        {source === "file" && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-semibold">{text.answers.legend}</legend>
            {[false, true].map((separate) => (
              <label key={String(separate)} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name="answers"
                  className="size-5 shrink-0 accent-primary"
                  checked={hasAnswersFile === separate}
                  onChange={() => {
                    setHasAnswersFile(separate);
                    setError(undefined);
                  }}
                />
                {separate ? text.answers.separate : text.answers.inFile}
              </label>
            ))}
            {hasAnswersFile && (
              <FormField label={text.answers.file} hint={text.answers.hint}>
                {(control) => (
                  <Input
                    {...control}
                    type="file"
                    multiple
                    accept=".pdf,.docx,image/*,.heic,.heif"
                    className="h-auto py-2"
                    onChange={(event) => {
                      setAnswerFiles([...(event.target.files ?? [])].sort(inOrder));
                      setError(undefined);
                    }}
                  />
                )}
              </FormField>
            )}
          </fieldset>
        )}
        <p className="text-sm text-muted-foreground">{text.privacy}</p>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-6">
        <legend className="float-left w-full font-heading text-xl font-bold">{text.about}</legend>
        <div className="clear-both flex flex-col gap-1">
          <label className="flex min-h-11 items-center gap-3 font-semibold">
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
        {createExam && (
          <>
            <div className="flex flex-col gap-1">
              <label className="flex min-h-11 items-center gap-3 font-semibold">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  aria-describedby={officialHintId}
                  checked={official}
                  onChange={(event) => setOfficial(event.target.checked)}
                />
                {text.official}
              </label>
              <p id={officialHintId} className="text-sm text-muted-foreground">
                {text.officialHint}
              </p>
            </div>
            <FormField label={text.examName} hint={text.examNameHint}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  maxLength={200}
                  value={examTitle}
                  onChange={(event) => setExamTitle(event.target.value)}
                />
              )}
            </FormField>
            <FormField label={text.minutes} hint={text.minutesHint}>
              {(control) => (
                <Input
                  {...control}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1440}
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                />
              )}
            </FormField>
          </>
        )}
        <Classification
          details={placement}
          curriculum={curriculum}
          onChange={(change) => setPlacement((current) => ({ ...current, ...change }))}
        />
        <p className="text-sm text-muted-foreground">
          {createExam ? text.detailsHintExam : text.detailsHint}
        </p>
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">
            {text.more}
          </summary>
          <div className="flex flex-col gap-4 pt-2">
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
        </details>
        {error && <Alert variant="error">{error}</Alert>}
        <SubmitButton pending={pending}>
          {pending ? text.uploadingFrom[source] : text.submits[source]}
        </SubmitButton>
      </fieldset>
    </form>
  );
}
