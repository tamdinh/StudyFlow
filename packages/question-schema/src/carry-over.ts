import type { QuestionBody, QuestionPart, SimpleBody } from "./question.ts";
import { blankIds } from "./rich-text.ts";

/*
 * A question that was read from its document a second time, keeping what the new reading lacks and
 * the old one had: answers, which a part of a page rarely states, the explanation and the pictures.
 */

/** The parts of `to` that stand where `chosen` stand in `from`. Null if the two do not line up. */
function samePlaces(chosen: string[], from: QuestionPart[], to: QuestionPart[]): string[] | null {
  if (from.length !== to.length) return null;
  const ids = chosen.map((id) => to[from.findIndex((part) => part.id === id)]?.id);
  return ids.every((id) => id !== undefined) ? ids : null;
}

/** The same object as `to` when there is nothing to keep. */
function carrySimple(from: SimpleBody, to: SimpleBody): SimpleBody {
  const explanation = to.answerKey.explanation ?? from.answerKey.explanation;
  const images = from.content.prompt.content.filter(({ type }) => type === "image");
  const needsImages =
    images.length > 0 && !to.content.prompt.content.some(({ type }) => type === "image");
  const next = structuredClone(to);
  let changed = false;
  if (explanation !== to.answerKey.explanation) {
    next.answerKey.explanation = explanation;
    changed = true;
  }
  if (needsImages) {
    next.content.prompt.content.push(...structuredClone(images));
    changed = true;
  }

  const [was, key, content] = [from.answerKey, next.answerKey, next.content];
  const old = from.content;
  if (content.type === "single_choice" && key.type === "single_choice") {
    if (key.correctOptionId === null && was.type === key.type && was.correctOptionId) {
      const [id] =
        samePlaces(
          [was.correctOptionId],
          old.type === content.type ? old.options : [],
          content.options,
        ) ?? [];
      if (id) {
        key.correctOptionId = id;
        changed = true;
      }
    }
  } else if (content.type === "multiple_choice" && key.type === "multiple_choice") {
    if (!key.correctOptionIds.length && was.type === key.type && old.type === content.type) {
      const ids = samePlaces(was.correctOptionIds, old.options, content.options);
      if (ids?.length) {
        key.correctOptionIds = ids;
        key.scoring = was.scoring;
        changed = true;
      }
    }
  } else if (key.type === "true_false") {
    if (key.correct === null && was.type === key.type && was.correct !== null) {
      key.correct = was.correct;
      changed = true;
    }
  } else if (key.type === "numeric") {
    if (key.value === null && was.type === key.type && was.value !== null) {
      key.value = was.value;
      key.tolerance = was.tolerance;
      changed = true;
    }
  } else if (key.type === "fill_blank") {
    const isEmpty = key.blanks.every(({ accepted }) => accepted.length === 0);
    if (isEmpty && was.type === key.type && old.type === "fill_blank") {
      // In the order of the text, not of the key.
      const before = blankIds(old.prompt).map(
        (id) => was.blanks.find((blank) => blank.id === id)?.accepted ?? [],
      );
      const after = blankIds(content.prompt);
      if (before.length === after.length && before.some((accepted) => accepted.length > 0)) {
        key.blanks = after.map((id, index) => ({ id, accepted: before[index]! }));
        key.caseSensitive = was.caseSensitive;
        key.scoring = was.scoring;
        changed = true;
      }
    }
  } else if (content.type === "matching" && key.type === "matching") {
    if (!key.pairs.length && was.type === key.type && old.type === content.type) {
      const lefts = samePlaces(
        was.pairs.map(({ leftId }) => leftId),
        old.left,
        content.left,
      );
      const rights = samePlaces(
        was.pairs.map(({ rightId }) => rightId),
        old.right,
        content.right,
      );
      if (lefts?.length && rights) {
        key.pairs = lefts.map((leftId, index) => ({ leftId, rightId: rights[index]! }));
        key.scoring = was.scoring;
        changed = true;
      }
    }
  } else if (content.type === "ordering" && key.type === "ordering") {
    if (!key.order.length && was.type === key.type && old.type === content.type) {
      const order = samePlaces(was.order, old.items, content.items);
      if (order?.length) {
        key.order = order;
        key.scoring = was.scoring;
        changed = true;
      }
    }
  } else if (key.type === "short_answer" || key.type === "essay") {
    if (key.sampleAnswer === null && was.type === key.type && was.sampleAnswer) {
      key.sampleAnswer = was.sampleAnswer;
      changed = true;
    }
  }
  return changed ? next : to;
}

/** `to` with what it lacks and `from` has. The same object when there is nothing to keep. */
export function carryOver(from: QuestionBody, to: QuestionBody): QuestionBody {
  if (from.content.type !== "reading" || from.answerKey.type !== "reading") {
    if (to.content.type === "reading" || to.answerKey.type === "reading") return to;
    return carrySimple(from as SimpleBody, to as SimpleBody);
  }
  const { content, answerKey } = to;
  if (content.type !== "reading" || answerKey.type !== "reading") return to;
  const [oldContent, oldKey] = [from.content, from.answerKey];
  // Questions of a passage line up only while there are as many as before.
  if (oldContent.questions.length !== content.questions.length) return to;
  let changed = false;
  const answers = content.questions.map((child, index) => {
    const own = answerKey.answers.find(({ id }) => id === child.id)!;
    const before = oldContent.questions[index]!;
    const was = oldKey.answers.find(({ id }) => id === before.id);
    if (!was) return { ...own, content: child.content };
    const body = { content: child.content, answerKey: own.key };
    const carried = carrySimple({ content: before.content, answerKey: was.key }, body);
    if (carried !== body) changed = true;
    return { id: own.id, key: carried.answerKey, content: carried.content };
  });
  const explanation = answerKey.explanation ?? oldKey.explanation;
  if (!changed && explanation === answerKey.explanation) return to;
  return {
    content: {
      ...content,
      questions: content.questions.map((child, index) => ({
        ...child,
        content: answers[index]!.content,
      })),
    },
    answerKey: {
      ...answerKey,
      explanation,
      answers: answers.map(({ id, key }) => ({ id, key })),
    },
  };
}
