import { describe, expect, it } from "vitest";
import { registerSchema } from "@/features/auth/schemas";
import { adultAccountSchema, studentSchema } from "./form-schemas";

describe("studentSchema", () => {
  it("tidies the name", () => {
    expect(studentSchema.parse({ displayName: "  Bảo   An ", gradeLevel: null })).toEqual({
      displayName: "Bảo An",
      gradeLevel: null,
    });
  });

  it.each([
    { displayName: "   ", gradeLevel: 5 },
    { displayName: "x".repeat(81), gradeLevel: 5 },
    { displayName: "An", gradeLevel: 0 },
    { displayName: "An", gradeLevel: 13 },
    { displayName: "An", gradeLevel: 1.5 },
  ])("rejects $displayName in grade $gradeLevel", (student) => {
    expect(studentSchema.safeParse(student).success).toBe(false);
  });
});

describe("adultAccountSchema", () => {
  it("puts the roles in the one order that the database accepts", () => {
    const roles = ["teacher", "parent", "teacher"];
    expect(adultAccountSchema.parse({ displayName: "Lan", roles }).roles).toEqual([
      "parent",
      "teacher",
    ]);
  });

  it.each([[[]], [["student"]], [["admin"]]])("rejects the roles %j", (roles) => {
    expect(adultAccountSchema.safeParse({ displayName: "Lan", roles }).success).toBe(false);
  });
});

describe("registerSchema", () => {
  const valid = {
    displayName: "Lan",
    email: "lan@example.com",
    password: "mat-khau-1",
    accountRole: "parent",
  };

  it("accepts a complete registration", () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    { password: "1234567" },
    // Fewer than 72 characters, but more than 72 bytes.
    { password: "ậ".repeat(30) },
    { email: "lan@" },
    { accountRole: null },
  ])("rejects %j", (change) => {
    expect(registerSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });
});
