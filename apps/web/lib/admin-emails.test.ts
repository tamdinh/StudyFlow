import { describe, expect, it } from "vitest";
import { parseAdminEmails } from "./admin-emails";

describe("parseAdminEmails", () => {
  it("names nobody when nothing is set", () => {
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(parseAdminEmails(" , ")).toEqual([]);
  });

  it("reads several addresses, without regard to case", () => {
    expect(parseAdminEmails("A@Example.com, b@example.com c@example.com")).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com",
    ]);
  });
});
