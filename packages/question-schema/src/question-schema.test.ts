import { describe, expect, it } from "vitest";
import {
  emptyBody,
  hasTranslations,
  isBilingual,
  languageOfText,
  excerpt,
  findProblems,
  newPartId,
  normalizeForSearch,
  plainText,
  questionBodySchema,
  questionText,
  questionTypes,
  richTextFromPlain,
  richTextSchema,
  tidyBody,
  type QuestionBody,
  type RichText,
} from "./index.ts";

const text = richTextFromPlain;
const part = (id: string, content = id) => ({ id, content: text(content) });
const codes = (body: QuestionBody) => findProblems(body).map(({ code }) => code);

function withBlank(id: string): RichText {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Thủ đô là " },
          { type: "blank", attrs: { id } },
        ],
      },
    ],
  };
}

describe("rich text", () => {
  it("keeps what the editor writes and drops attributes it does not know", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { textAlign: null }, content: [{ type: "text", text: "a" }] },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: { colspan: 2, rowspan: 1, colwidth: null },
                  content: [{ type: "paragraph" }],
                },
              ],
            },
          ],
        },
      ],
    };
    const parsed = richTextSchema.parse(doc);
    expect(parsed.content[0]).toEqual({
      type: "paragraph",
      content: [{ type: "text", text: "a" }],
    });
    expect(JSON.stringify(parsed)).not.toContain("colwidth");
  });

  it.each([
    { type: "doc", content: [{ type: "script", content: [] }] },
    { type: "doc", content: [{ type: "image", attrs: { src: "https://example.com/x.png" } }] },
    { type: "doc", content: [] },
    { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "" }] }] },
  ])("refuses anything else", (doc) => {
    expect(richTextSchema.safeParse(doc).success).toBe(false);
  });

  it("reads as plain text, with spaces between blocks and formulas as LaTeX", () => {
    expect(
      plainText({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Tính" }] },
          { type: "blockMath", attrs: { latex: "\\frac12" } },
          { type: "bulletList", content: [{ type: "listItem", content: text("a\nb").content }] },
        ],
      }),
    ).toBe("Tính \\frac12 a b");
  });
});

it("excerpts keep formulas apart and stop in time", () => {
  const formula = { type: "inlineMath", attrs: { latex: "x^2" } } as const;
  const doc: RichText = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Tính " }, formula] }],
  };
  expect(excerpt(doc)).toEqual([{ text: " " }, { text: "Tính " }, { latex: "x^2" }]);
  expect(excerpt(text("a".repeat(500)), 10)).toEqual([{ text: " " }, { text: "a".repeat(9) }]);
  expect(excerpt(text(""))).toEqual([]);
});

describe("question bodies", () => {
  it.each(questionTypes)("saves an empty %s question, but does not call it ready", (type) => {
    const body = questionBodySchema.parse(emptyBody(type));
    expect(codes(body)).toContain("promptEmpty");
  });

  it("stores the parts of matching and ordering questions without their order", () => {
    const ordering = questionBodySchema.parse({
      content: { ...emptyBody("ordering").content, items: [part("c"), part("a"), part("b")] },
      answerKey: { ...emptyBody("ordering").answerKey, order: ["c", "a", "b"] },
    });
    expect(ordering.content).toMatchObject({ items: [{ id: "a" }, { id: "b" }, { id: "c" }] });
    expect(ordering.answerKey).toMatchObject({ order: ["c", "a", "b"] });
    expect(new Set(Array.from({ length: 100 }, newPartId)).size).toBe(100);
  });

  it("refuses a key that does not fit the content", () => {
    const { content, answerKey } = emptyBody("single_choice");
    const options = [part("a"), part("b")];
    const fits = (key: unknown, parts = options) =>
      questionBodySchema.safeParse({ content: { ...content, options: parts }, answerKey: key })
        .success;
    expect(fits({ ...answerKey, correctOptionId: "a" })).toBe(true);
    expect(fits({ ...answerKey, correctOptionId: "z" })).toBe(false);
    expect(fits(emptyBody("essay").answerKey)).toBe(false);
    expect(fits(answerKey, [part("a"), part("a")])).toBe(false);

    const reading = emptyBody("reading");
    const child = { id: "q", score: 1, content: emptyBody("true_false").content };
    const readingFits = (answers: unknown[]) =>
      questionBodySchema.safeParse({
        content: { ...reading.content, questions: [child] },
        answerKey: { ...reading.answerKey, answers },
      }).success;
    expect(readingFits([{ id: "q", key: emptyBody("true_false").answerKey }])).toBe(true);
    expect(readingFits([{ id: "q", key: emptyBody("essay").answerKey }])).toBe(false);
    expect(readingFits([])).toBe(false);
  });

  it("never puts the answer into what a student sees", () => {
    const body = questionBodySchema.parse({
      content: { ...emptyBody("fill_blank").content, prompt: withBlank("x") },
      answerKey: {
        ...emptyBody("fill_blank").answerKey,
        blanks: [{ id: "x", accepted: ["Hà Nội"] }],
        explanation: text("Hà Nội là thủ đô"),
      },
    });
    expect(JSON.stringify(body.content)).not.toContain("Hà Nội");
    expect(questionText(body.content)).toBe("Thủ đô là ____");
  });
});

describe("tidyBody", () => {
  it("drops what is empty or no longer refers to anything, also within a passage", () => {
    const { content, answerKey } = emptyBody("fill_blank");
    const child = {
      content: { ...content, prompt: withBlank("x") },
      answerKey: {
        ...answerKey,
        explanation: text(""),
        blanks: [
          { id: "x", accepted: [" Hà Nội ", ""] },
          { id: "gone", accepted: ["?"] },
        ],
      },
    } as QuestionBody;
    const tidied = {
      explanation: null,
      blanks: [{ id: "x", accepted: ["Hà Nội"] }],
    };
    expect(tidyBody(child).answerKey).toMatchObject(tidied);

    const reading = emptyBody("reading");
    const passage = {
      content: { ...reading.content, questions: [{ id: "q", score: 1, content: child.content }] },
      answerKey: { ...reading.answerKey, answers: [{ id: "q", key: child.answerKey }] },
    } as QuestionBody;
    const parsed = questionBodySchema.parse(tidyBody(passage));
    expect(parsed.answerKey).toMatchObject({ answers: [{ id: "q", key: tidied }] });
  });
});

describe("findProblems", () => {
  const parse = (content: object, answerKey: object, type: Parameters<typeof emptyBody>[0]) => {
    const empty = emptyBody(type);
    return questionBodySchema.parse({
      content: { ...empty.content, prompt: text("Câu hỏi"), ...content },
      answerKey: { ...empty.answerKey, ...answerKey },
    });
  };

  it.each([
    ["one option", { options: [part("a")] }, { correctOptionId: "a" }, ["tooFewParts"]],
    ["no answer", { options: [part("a"), part("b")] }, {}, ["noCorrectAnswer"]],
    [
      "an empty option",
      { options: [part("a"), part("b", "")] },
      { correctOptionId: "a" },
      ["partEmpty"],
    ],
    [
      "equal options",
      { options: [part("a", "1"), part("b", "1")] },
      { correctOptionId: "a" },
      ["partsRepeated"],
    ],
    ["nothing", { options: [part("a"), part("b")] }, { correctOptionId: "a" }, []],
  ])("reports %s", (_, content, key, expected) => {
    expect(codes(parse(content, key, "single_choice"))).toEqual(expected);
  });

  it("accepts zero and false as answers", () => {
    expect(codes(parse({}, { value: 0 }, "numeric"))).toEqual([]);
    expect(codes(parse({}, { correct: false }, "true_false"))).toEqual([]);
  });

  it("needs an answer for every blank", () => {
    const prompt = withBlank("x");
    expect(codes(parse({}, {}, "fill_blank"))).toEqual(["noBlanks"]);
    expect(codes(parse({ prompt }, {}, "fill_blank"))).toEqual(["blankWithoutAnswer"]);
    expect(
      codes(parse({ prompt }, { blanks: [{ id: "x", accepted: ["a"] }] }, "fill_blank")),
    ).toEqual([]);
  });

  it("says which question of a passage is unfinished", () => {
    const child = emptyBody("true_false");
    const body = parse(
      {
        questions: [
          { id: "a", score: 1, content: { ...child.content, prompt: text("1") } },
          { id: "b", score: 1, content: child.content },
        ],
      },
      {
        answers: [
          { id: "a", key: { ...child.answerKey, correct: true } },
          { id: "b", key: child.answerKey },
        ],
      },
      "reading",
    );
    expect(findProblems(body)).toEqual([
      { code: "promptEmpty", question: 2 },
      { code: "noCorrectAnswer", question: 2 },
    ]);
  });
});

it("search ignores case and accents", () => {
  expect(normalizeForSearch("  Phân SỐ  của Đức ")).toBe("phan so cua duc");
});

describe("layout and languages", () => {
  const paragraph = (text: string, attrs?: object) => ({
    type: "paragraph" as const,
    ...(attrs && { attrs }),
    content: [{ type: "text" as const, text }],
  });

  it("keeps how a paragraph and a picture are shown", () => {
    const doc = {
      type: "doc",
      content: [
        paragraph("a", { align: "center", lang: "en" }),
        {
          type: "image",
          attrs: {
            assetId: "0b7c1a52-7b5e-4a3e-9a53-8f4f0d0f5b1a",
            alt: "",
            align: "right",
            width: 50,
          },
        },
      ],
    };
    expect(richTextSchema.parse(doc)).toEqual(doc);
    const tooWide = { ...doc, content: [{ ...doc.content[1], attrs: { width: 500 } }] };
    expect(richTextSchema.safeParse(tooWide).success).toBe(false);
  });

  it.each([
    ["How many goats are there?", "en"],
    ["Hỏi có bao nhiêu con dê?", "vi"],
    ["Tính chu vi của hình vuông ABCD.", "vi"],
    ["An has 5 apples and Bình has 3 apples. How many are there in all?", "en"],
    ["12 cm", null],
    ["Red", null],
    ["A = B + 5", null],
  ])("tells the language of %s", (text, language) => {
    expect(languageOfText(text)).toBe(language);
  });

  it("offers a choice only when something is said in both", () => {
    const english = paragraph("How many goats are there?");
    const vietnamese = paragraph("Có bao nhiêu con dê?");
    const doc = (...content: ReturnType<typeof paragraph>[]) => ({
      type: "doc" as const,
      content,
    });
    expect(isBilingual(doc(english, vietnamese))).toBe(true);
    expect(isBilingual(doc(english, english))).toBe(false);
    // What someone said in the editor counts more than the words.
    expect(isBilingual(doc(english, paragraph("Red apples", { lang: "vi" })))).toBe(true);
    expect(hasTranslations({ prompt: doc(english), options: [doc(english, vietnamese)] })).toBe(
      true,
    );
    expect(hasTranslations({ prompt: doc(english), options: [doc(vietnamese)] })).toBe(false);
  });
});
