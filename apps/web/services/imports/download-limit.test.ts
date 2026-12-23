import { expect, it } from "vitest";
import { endDownload, startDownload } from "./download-limit";

it("allows one download at a time, and ten in ten minutes", () => {
  expect(startDownload("hoa", 0)).toBe(true);
  expect(startDownload("hoa", 1)).toBe(false);
  expect(startDownload("minh", 1)).toBe(true);
  endDownload("hoa");
  for (let time = 2; time <= 10; time += 1) {
    expect(startDownload("hoa", time)).toBe(true);
    endDownload("hoa");
  }
  expect(startDownload("hoa", 11)).toBe(false);
  expect(startDownload("hoa", 10 * 60 * 1000)).toBe(true);
});
