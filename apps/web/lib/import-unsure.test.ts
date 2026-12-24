import { describe, expect, it } from "vitest";
import { isUnsure } from "./import-schemas";

describe("isUnsure", () => {
  it("is no reason that a question came from a photo or has no options", () => {
    expect(isUnsure("medium", [])).toBe(false);
    expect(isUnsure("high", ["scanned", "answerUnverified"])).toBe(false);
  });

  it("keeps a question with a warning or a low confidence out of bulk approval", () => {
    expect(isUnsure("low", [])).toBe(true);
    for (const warning of ["checkFormulas", "missingPicture", "textDiffers", "answerFromMarks"]) {
      expect(isUnsure("high", ["scanned", warning])).toBe(true);
    }
  });
});
