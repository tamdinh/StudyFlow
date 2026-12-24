import { parseDecimal } from "./decimal.ts";
import { richTextFromImport } from "./from-text.ts";
import { findProblems } from "./problems.ts";
import {
  emptyBody,
  tidyBody,
  type QuestionBody,
  type SimpleBody,
  type SimpleContent,
  type SimpleKey,
} from "./question.ts";
import { blankIds } from "./rich-text.ts";
import { plainText } from "./text.ts";

/**
 * The answer of a question as short texts, as a parent types, pastes or reads them off a sheet: the
 * notation of `answers` in an extracted question. Matching and ordering are set in the editor.
 */

/** The letter of the option at that place: A, B, C. */
export const letterOf = (index: number) => String.fromCharCode(65 + index);

/** What the key holds now. Empty when it has no answer. */
export function answersOf({ content, answerKey }: SimpleBody): string[] {
  if ("options" in content) {
    const chosen =
      answerKey.type === "single_choice"
        ? [answerKey.correctOptionId]
        : answerKey.type === "multiple_choice"
          ? answerKey.correctOptionIds
          : [];
    return content.options.flatMap(({ id }, index) =>
      chosen.includes(id) ? [letterOf(index)] : [],
    );
  }
  switch (answerKey.type) {
    case "true_false":
      return answerKey.correct === null ? [] : [String(answerKey.correct)];
    case "numeric":
      return answerKey.value === null ? [] : [String(answerKey.value)];
    case "fill_blank": {
      const accepted = blankIds(content.prompt).map(
        (id) => answerKey.blanks.find((blank) => blank.id === id)?.accepted.join("|") ?? "",
      );
      return accepted.some(Boolean) ? accepted : [];
    }
    case "short_answer":
    case "essay":
      return answerKey.sampleAnswer ? [plainText(answerKey.sampleAnswer)] : [];
    default:
      return [];
  }
}

const words: Partial<Record<string, "true" | "false">> = {
  đúng: "true",
  đ: "true",
  true: "true",
  t: "true",
  sai: "false",
  s: "false",
  false: "false",
  f: "false",
};

/** "B", "b.", "A, C", "AC" or "B. 5 cm". Null for anything else, or a letter without an option. */
function readLetters(text: string, options: number): string[] | null {
  const found = /^[\s([]*([a-z](?:(?:\s*(?:[,;/&+]|và)\s*)?[a-z])*)(?![\p{L}\p{N}])/iu.exec(text);
  if (!found) return null;
  const letters = found[1]!.toUpperCase().replace(/VÀ|[^A-Z]/g, "");
  const chosen = [...new Set(letters)].sort();
  return chosen.every((letter) => letter.charCodeAt(0) - 65 < options) ? chosen : null;
}

/** Reads what someone wrote as the answer to one question. Null when it cannot be one. */
export function readAnswer(content: SimpleContent, written: string): string[] | null {
  const text = written.normalize("NFC").trim();
  if (!text) return null;
  const bare = text.replace(/[\s.;,]+$/, "");
  switch (content.type) {
    case "single_choice":
    case "multiple_choice":
      return readLetters(bare, content.options.length);
    case "true_false": {
      const value = words[bare.toLowerCase()];
      return value ? [value] : null;
    }
    case "numeric": {
      // "12 cm" for a question whose unit is cm is 12.
      const { unit } = content;
      const number = unit && bare.endsWith(unit) ? bare.slice(0, -unit.length).trim() : bare;
      return [parseDecimal(number) === null ? bare : number];
    }
    case "fill_blank": {
      const count = blankIds(content.prompt).length;
      if (count === 1) return [bare];
      const parts = bare
        .split(/\s*;\s*|,\s+|\n/)
        .map((part) => part.trim())
        .filter(Boolean);
      return count > 1 && parts.length === count ? parts : null;
    }
    case "short_answer":
      return [parseDecimal(bare) === null ? text : bare];
    case "essay":
      return [text];
    default:
      return null;
  }
}

/** A text as a sample answer, or none. */
const sample = (text: string) => (text ? richTextFromImport(text) : null);

/**
 * The question with these answers, `[]` for none. Null when they do not fit it.
 *
 * The type follows the answer where the two say the same: a number for a short answer makes it a
 * numeric question, which grades itself, anything else for a numeric one makes it a short answer,
 * and two letters for a single choice make it a multiple choice.
 */
export function withAnswers(body: SimpleBody, answers: string[]): SimpleBody | null {
  const { content, answerKey } = body;
  const given = answers.map((answer) => answer.trim());
  const [first = ""] = given;

  if (content.type === "single_choice" || content.type === "multiple_choice") {
    const ids = given.map((letter) => content.options[letter.toUpperCase().charCodeAt(0) - 65]?.id);
    const chosen = ids.filter((id) => id !== undefined);
    if (chosen.length !== ids.length || new Set(chosen).size !== chosen.length) return null;
    if (answerKey.type === "single_choice" && chosen.length <= 1) {
      return { content, answerKey: { ...answerKey, correctOptionId: chosen[0] ?? null } };
    }
    if (answerKey.type === "multiple_choice") {
      return { content, answerKey: { ...answerKey, correctOptionIds: chosen } };
    }
    const several = emptyBody("multiple_choice");
    return {
      content: { ...content, type: "multiple_choice" },
      answerKey: {
        ...several.answerKey,
        explanation: answerKey.explanation,
        correctOptionIds: chosen,
      } as SimpleBody["answerKey"],
    };
  }
  if (answerKey.type === "true_false") {
    if (first && first !== "true" && first !== "false") return null;
    const correct = first ? first === "true" : null;
    return { content, answerKey: { ...answerKey, correct } };
  }
  if (content.type === "numeric" && answerKey.type === "numeric") {
    const value = parseDecimal(first);
    if (value !== null || !first) return { content, answerKey: { ...answerKey, value } };
    const { schemaVersion, prompt } = content;
    return {
      content: { schemaVersion, prompt, type: "short_answer" },
      answerKey: {
        schemaVersion,
        type: "short_answer",
        explanation: answerKey.explanation,
        sampleAnswer: sample(content.unit ? `${first} ${content.unit}` : first),
      },
    };
  }
  if (content.type === "short_answer" && answerKey.type === "short_answer") {
    const value = parseDecimal(first);
    if (value === null)
      return { content, answerKey: { ...answerKey, sampleAnswer: sample(first) } };
    const { schemaVersion, prompt } = content;
    return {
      content: { schemaVersion, prompt, type: "numeric", unit: "" },
      answerKey: {
        schemaVersion,
        type: "numeric",
        explanation: answerKey.explanation,
        value,
        tolerance: 0,
      },
    };
  }
  if (answerKey.type === "essay") {
    return { content, answerKey: { ...answerKey, sampleAnswer: sample(first) } };
  }
  if (answerKey.type === "fill_blank") {
    const ids = blankIds(content.prompt);
    if (given.length > 0 && given.length !== ids.length) return null;
    const blanks = ids.map((id, index) => ({
      id,
      accepted: (given[index] ?? "")
        .split("|")
        .map((answer) => answer.trim())
        .filter(Boolean),
    }));
    const fits = blanks.every(
      ({ accepted }) => accepted.length <= 20 && accepted.every((answer) => answer.length <= 200),
    );
    return fits ? { content, answerKey: { ...answerKey, blanks } } : null;
  }
  return null;
}

/** Whether two answers say the same: "3,5" is "3.5", and case and spaces around do not count. */
export function sameAnswers(one: string[], other: string[]): boolean {
  const plain = (answer: string) => String(parseDecimal(answer) ?? answer.trim().toLowerCase());
  return (
    one.length === other.length && one.every((answer, at) => plain(answer) === plain(other[at]!))
  );
}

/**
 * `withAnswers` for a whole question, or for the question at `part` of a reading passage. An
 * `explanation` is added only where there is none yet.
 */
export function withAnswersAt(
  body: QuestionBody,
  part: number | null,
  answers: string[],
  explanation?: string,
): QuestionBody | null {
  const explain = <Key extends SimpleKey>(key: Key): Key =>
    explanation && !key.explanation
      ? { ...key, explanation: richTextFromImport(explanation) }
      : key;
  const { content, answerKey } = body;
  if (content.type !== "reading" || answerKey.type !== "reading") {
    if (part !== null) return null;
    const changed = withAnswers(body as SimpleBody, answers);
    if (!changed) return null;
    return tidyBody({ content: changed.content, answerKey: explain(changed.answerKey) });
  }
  const child = part === null ? undefined : content.questions[part];
  const own = answerKey.answers.find(({ id }) => id === child?.id);
  if (!child || !own) return null;
  const changed = withAnswers({ content: child.content, answerKey: own.key }, answers);
  if (!changed) return null;
  return tidyBody({
    content: {
      ...content,
      questions: content.questions.map((question) =>
        question === child ? { ...child, content: changed.content } : question,
      ),
    },
    answerKey: {
      ...answerKey,
      answers: answerKey.answers.map((answer) =>
        answer === own ? { id: own.id, key: explain(changed.answerKey) } : answer,
      ),
    },
  });
}

/**
 * Whether there is an answer to add: the question needs one, or it is a short answer, which grades
 * itself only with a number.
 */
export function lacksAnswer(body: QuestionBody): boolean {
  const { content, answerKey } = body;
  if (content.type === "reading" && answerKey.type === "reading") {
    return content.questions.some((child) => {
      const own = answerKey.answers.find(({ id }) => id === child.id);
      return !!own && lacksAnswer({ content: child.content, answerKey: own.key });
    });
  }
  if (content.type === "essay") return false;
  if (content.type === "matching" || content.type === "ordering") {
    return findProblems(body).some(({ code }) => code === "noCorrectAnswer");
  }
  return answersOf(body as SimpleBody).length === 0;
}
