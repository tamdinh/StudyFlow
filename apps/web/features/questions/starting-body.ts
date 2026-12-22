import {
  emptyBody,
  emptyRichText,
  newPartId,
  type QuestionBody,
  type QuestionPart,
  type QuestionType,
  type SimpleBody,
  type SimpleQuestionType,
} from "@studyflow/question-schema";

const newParts = (count: number): QuestionPart[] =>
  Array.from({ length: count }, () => ({ id: newPartId(), content: emptyRichText() }));
const ids = (parts: QuestionPart[]) => parts.map(({ id }) => id);

/** An empty question with a usual number of options, items or pairs to fill in. */
export function startingBody(type: SimpleQuestionType): SimpleBody;
export function startingBody(type: QuestionType): QuestionBody;
export function startingBody(type: QuestionType): QuestionBody {
  const { content, answerKey } = emptyBody(type);
  if (content.type === "single_choice" || content.type === "multiple_choice") {
    return { content: { ...content, options: newParts(4) }, answerKey };
  }
  if (content.type === "ordering" && answerKey.type === "ordering") {
    const items = newParts(3);
    return { content: { ...content, items }, answerKey: { ...answerKey, order: ids(items) } };
  }
  if (content.type === "matching" && answerKey.type === "matching") {
    const [left, right] = [newParts(3), newParts(3)];
    const rightIds = ids(right);
    const pairs = ids(left).map((leftId, index) => ({ leftId, rightId: rightIds[index]! }));
    return { content: { ...content, left, right }, answerKey: { ...answerKey, pairs } };
  }
  return { content, answerKey };
}
