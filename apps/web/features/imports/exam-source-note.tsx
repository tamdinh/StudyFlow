import Link from "@/components/link";
import { buttonVariants } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { answerSheetPath } from "@/lib/import-schemas";
import { cn } from "@/lib/utils";
import type { ExamSource } from "@/services/imports";

/** What is left to do for an exam that was made of a document. */
export function ExamSourceNote({ source }: { source: ExamSource }) {
  const text = getMessages().imports.examSource;
  const missing = (
    ["title", "subject", "grade", "durationMinutes", "instructions"] as const
  ).filter((field) => source.stated[field] === null && !(source.given as string[]).includes(field));
  const { subject, grade, durationMinutes } = source.stated;
  // As printed, because the list of subjects may not have it.
  const stated = [
    subject && text.subject(subject),
    grade && text.grade(grade),
    durationMinutes && text.minutes(durationMinutes),
  ].filter(Boolean);
  const address = `/imports/${source.importId}`;
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-accent px-4 py-3 text-sm text-accent-foreground">
      <p>
        {text.title}{" "}
        <Link href={address} className="font-medium underline wrap-anywhere">
          {source.fileName}
        </Link>
      </p>
      <Link
        href={answerSheetPath(source.importId)}
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "self-start")}
      >
        {getMessages().imports.sheet.open}
      </Link>
      {source.pending > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p>{text.pending(source.pending)}</p>
          <Link href={address} className={buttonVariants({ size: "sm" })}>
            {text.review}
          </Link>
        </div>
      )}
      {stated.length > 0 && (
        <p>
          {text.stated} {stated.join(", ")}.
        </p>
      )}
      {missing.length > 0 && (
        <div>
          <p>{text.missing}</p>
          <ul className="mt-1 list-disc pl-5">
            {missing.map((field) => (
              <li key={field}>{text.fields[field]}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
