import { describe, expect, it } from "vitest";
import { z } from "zod";
import { httpUrlSchema, parseEnv, postgresUrlSchema, supabasePublishableKeySchema } from "./env.ts";

const schema = z.object({
  API_URL: httpUrlSchema,
  DATABASE_URL: postgresUrlSchema,
  OPTIONAL_URL: postgresUrlSchema.optional(),
});

const valid = {
  API_URL: "https://example.com",
  DATABASE_URL: "postgresql://user:password@localhost:5432/app",
};

function legacyKey(role: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ iss: "supabase", role })}.signature`;
}

describe("parseEnv", () => {
  it("returns only the declared variables", () => {
    expect(parseEnv(schema, { ...valid, UNRELATED: "x" })).toEqual(valid);
  });

  it("treats blank values as missing", () => {
    expect(parseEnv(schema, { ...valid, OPTIONAL_URL: "" })).toEqual(valid);
    expect(() => parseEnv(schema, { ...valid, API_URL: "  " })).toThrow("API_URL: is missing");
  });

  it("reports every problem without revealing values", () => {
    const parse = () => parseEnv(schema, { DATABASE_URL: "mysql://root:hunter2@db/app" });
    expect(parse).toThrow("API_URL: is missing");
    expect(parse).toThrow("DATABASE_URL: must be a postgresql:// URL");
    expect(parse).not.toThrow("hunter2");
  });
});

describe("supabasePublishableKeySchema", () => {
  it.each(["sb_publishable_abc", legacyKey("anon")])("accepts a public key", (key) => {
    expect(supabasePublishableKeySchema.safeParse(key).success).toBe(true);
  });

  it.each(["sb_secret_abc", legacyKey("service_role"), "not-a-key", "a.b.c"])(
    "rejects %s",
    (key) => {
      expect(supabasePublishableKeySchema.safeParse(key).success).toBe(false);
    },
  );
});
