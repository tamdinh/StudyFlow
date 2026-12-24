import { z } from "zod";
import { parseDecimal } from "./decimal.ts";
import { richTextFromImport } from "./from-text.ts";
import { newPartId } from "./ids.ts";
import { richTextFromPlain } from "./rich-text.ts";
import {
  emptyBody,
  MAX_PARTS,
  questionBodySchema,
  questionTypes,
  simpleQuestionTypes,
  tidyBody,
  type QuestionBody,
  type QuestionPart,
  type SimpleBody,
} from "./question.ts";

/**
 * A question as `apps/document-worker` found it in a document. Texts are in the notation that
 * `richTextFromImport` reads. `src/document_worker/model.py` there describes the same shape, and
 * both sides test against `extracted.example.json`.
 */
const text = z.string().max(20_000);
const texts = z.array(text).max(MAX_PARTS);
const extractedFields = {
  prompt: text,
  /** Choices, or the items of an ordering question as printed. */
  options: texts,
  /** The two columns of a matching question, as printed. */
  left: texts,
  right: texts,
  unit: z.string(),
  /**
   * Only what the document says; empty when it has no answer.
   * - choices: letters. ordering: the letters in their right order
   * - true_false: "true" or "false"
   * - fill_blank: one for each blank, with other accepted spellings after "|"
   * - matching: for each item on the left, the number of the one on the right, from 1
   * - short_answer, essay: the sample answer
   */
  answers: texts,
  explanation: text.nullable(),
  score: z.number().nullable(),
};
export const extractedQuestionSchema = z.object({
  ...extractedFields,
  /** As printed: "1", "2a". */
  number: z.string().max(20).nullable(),
  type: z.enum(questionTypes),
  /** Of a reading passage. */
  questions: z
    .array(z.object({ ...extractedFields, type: z.enum(simpleQuestionTypes) }))
    .max(MAX_PARTS),
  /** How to show the pictures in the texts, by their ids. Imports from before have none. */
  layouts: z
    .record(
      z.string(),
      z.object({
        width: z.number().int().min(10).max(100),
        align: z.enum(["center", "right"]).nullable(),
      }),
    )
    .optional(),
});
export type ExtractedQuestion = z.infer<typeof extractedQuestionSchema>;
type ExtractedSimple = ExtractedQuestion["questions"][number];
type PictureLayouts = NonNullable<ExtractedQuestion["layouts"]>;

/**
 * What the document says about the exam as a whole. Null for what it does not say. The worker's
 * `ExtractedExam` is the same, tested with `extracted-exam.example.json`.
 */
export const extractedExamSchema = z.object({
  title: z.string().nullable(),
  /** As printed. The list of subjects may not have it. */
  subject: z.string().nullable(),
  grade: z.number().int().min(1).max(12).nullable(),
  durationMinutes: z.number().int().min(1).max(1440).nullable(),
  /** For those who take the exam. */
  instructions: z.string().nullable(),
});
export type ExtractedExam = z.infer<typeof extractedExamSchema>;

/** Null if one of the letters names no part. A wrong answer is worse than none. */
function namedParts(letters: string[], parts: QuestionPart[]): string[] | null {
  const ids = letters.map(
    (letter) => parts[letter.trim().toUpperCase().charCodeAt(0) - 65]?.id ?? null,
  );
  const known = ids.filter((id) => id !== null);
  return known.length === ids.length && new Set(known).size === known.length ? known : null;
}

function simpleBody(extracted: ExtractedSimple): SimpleBody {
  const { type, answers } = extracted;
  const blanks: string[] = [];
  const part = (value: string) => ({ id: newPartId(), content: richTextFromImport(value) });
  const body = emptyBody(type);
  body.content.prompt = richTextFromImport(
    extracted.prompt,
    type === "fill_blank" ? blanks : undefined,
  );
  body.answerKey.explanation = extracted.explanation
    ? richTextFromImport(extracted.explanation)
    : null;
  const { content, answerKey } = body;

  if (content.type === "single_choice" && answerKey.type === "single_choice") {
    content.options = extracted.options.map(part);
    answerKey.correctOptionId = namedParts(answers, content.options)?.[0] ?? null;
  } else if (content.type === "multiple_choice" && answerKey.type === "multiple_choice") {
    content.options = extracted.options.map(part);
    answerKey.correctOptionIds = namedParts(answers, content.options) ?? [];
  } else if (answerKey.type === "true_false") {
    answerKey.correct = answers[0] === "true" ? true : answers[0] === "false" ? false : null;
  } else if (answerKey.type === "fill_blank") {
    // A different number of answers than blanks says nothing about which belongs where.
    const usable = answers.length === blanks.length ? answers : [];
    answerKey.blanks = blanks.map((id, index) => ({
      id,
      accepted: (usable[index] ?? "")
        .split("|")
        .map((answer) => answer.trim())
        .filter((answer) => answer && answer.length <= 200)
        .slice(0, 20),
    }));
  } else if (content.type === "numeric" && answerKey.type === "numeric") {
    content.unit = extracted.unit.trim().slice(0, 30);
    answerKey.value = parseDecimal(answers[0] ?? "");
  } else if (content.type === "matching" && answerKey.type === "matching") {
    content.left = extracted.left.map(part);
    content.right = extracted.right.map(part);
    const rights = answers.map((answer) => content.right[Number(answer) - 1]?.id);
    const isComplete =
      rights.length === content.left.length &&
      rights.every((id) => id !== undefined) &&
      new Set(rights).size === rights.length;
    if (isComplete) {
      answerKey.pairs = content.left.map(({ id }, index) => ({
        leftId: id,
        rightId: rights[index]!,
      }));
    }
  } else if (content.type === "ordering" && answerKey.type === "ordering") {
    content.items = extracted.options.map(part);
    const order = namedParts(answers, content.items) ?? [];
    answerKey.order = order.length === content.items.length ? order : [];
  } else if (answerKey.type === "short_answer" || answerKey.type === "essay") {
    answerKey.sampleAnswer = answers[0] ? richTextFromImport(answers[0]) : null;
  }
  return body;
}

/** More than one right answer means that several can be chosen, whatever the type says. */
const withRightType = (extracted: ExtractedSimple): ExtractedSimple =>
  extracted.type === "single_choice" && extracted.answers.length > 1
    ? { ...extracted, type: "multiple_choice" }
    : extracted;

const usableScore = (score: number | null) =>
  score !== null && score >= 0.01 && score <= 1000 ? Math.round(score * 100) / 100 : 1;

/** Shows each picture as large, and as far to the side, as the document does. */
function placePictures(node: unknown, layouts: PictureLayouts): void {
  if (typeof node !== "object" || node === null) return;
  if ("type" in node && node.type === "image" && "attrs" in node) {
    const attrs = node.attrs as { assetId: string };
    Object.assign(attrs, layouts[attrs.assetId]);
    return;
  }
  for (const child of Object.values(node)) placePictures(child, layouts);
}

function asPlainText({ prompt, options }: ExtractedQuestion): QuestionBody {
  const body = emptyBody("short_answer");
  body.content.prompt = richTextFromPlain([prompt, ...options].join("\n").slice(0, 20_000));
  // Pieces of a table can be more lines than a document may have.
  body.content.prompt.content.splice(500);
  return body;
}

/**
 * The question that a document's text describes, ready for the editor. It may be unfinished: what the
 * document does not say stays empty, and `findProblems` reports it. If it cannot be stored as it is, for
 * example because of a formula that is too long, its text comes as a question to sort out by hand.
 */
export function bodyFromExtracted(extracted: ExtractedQuestion): {
  body: QuestionBody;
  score: number;
} {
  let body: QuestionBody;
  if (extracted.type === "reading") {
    const children = extracted.questions.map((question) => ({
      id: newPartId(),
      score: usableScore(question.score),
      ...simpleBody(withRightType(question)),
    }));
    const empty = emptyBody("reading");
    body = {
      content: {
        ...empty.content,
        type: "reading",
        prompt: richTextFromImport(extracted.prompt),
        questions: children.map(({ id, score, content }) => ({ id, score, content })),
      },
      answerKey: {
        ...empty.answerKey,
        type: "reading",
        explanation: extracted.explanation ? richTextFromImport(extracted.explanation) : null,
        answers: children.map(({ id, answerKey }) => ({ id, key: answerKey })),
      },
    };
  } else {
    body = simpleBody(withRightType({ ...extracted, type: extracted.type }));
  }
  placePictures(body, extracted.layouts ?? {});
  const parsed = questionBodySchema.safeParse(tidyBody(body));
  return {
    body: parsed.success ? parsed.data : asPlainText(extracted),
    score: usableScore(extracted.score),
  };
}
