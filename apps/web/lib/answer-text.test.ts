import { describe, expect, it } from "vitest";
import { parseAnswerText } from "./answer-text";

const read = (text: string) => {
  const list = parseAnswerText(text);
  if (!list) return null;
  return "letters" in list
    ? list.letters.join("")
    : list.numbered.map(({ number, answer }) => `${number}=${answer}`);
};

describe("a pasted list of answers", () => {
  it.each([
    "1A 2C 3B",
    "1.A, 2.C, 3.B",
    "1-A  2-C  3-B",
    "Câu 1: A\nCâu 2: C\nCâu 3: B",
    "ĐÁP ÁN\n1) A\n2) C\n3) B",
    "Câu\t1\t2\t3\nĐáp án\tA\tC\tB",
    "| 1 | 2 | 3 |\n| A | C | B |",
    "1\tA\n2\tC\n3\tB",
  ])("is read from %j", (text) => {
    expect(read(text)).toEqual(["1=A", "2=C", "3=B"]);
  });

  it("may have numbers and words as answers", () => {
    expect(read("1. 12  2. 3,5  3. Hà Nội")).toEqual(["1=12", "2=3,5", "3=Hà Nội"]);
    expect(read("1. 2 quả\n2. 3 - 1")).toEqual(["1=2 quả", "2=3 - 1"]);
    expect(read("1\t2\t3\n10\t11\t12")).toEqual(["1=10", "2=11", "3=12"]);
  });

  it("may name only some questions, or parts of one", () => {
    expect(read("5B 9D")).toEqual(["5=B", "9=D"]);
    expect(read("2a. Đúng\n2b. Sai")).toEqual(["2a=Đúng", "2b=Sai"]);
  });

  it("may be letters alone, in the order of the questions", () => {
    expect(read("acbda")).toBe("ACBDA");
    expect(read("A, C\nB, D")).toBe("ACBD");
    expect(read("ĐSĐ")).toBe("ĐSĐ");
  });

  it("is nothing when no answer can be told", () => {
    expect(read("Chúc các em làm bài tốt")).toBeNull();
    expect(read("")).toBeNull();
  });
});
