import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, type Page } from "@playwright/test";

// The local Supabase stack's mail catcher.
const mailpit = "http://127.0.0.1:54324/api/v1";

const root = join(import.meta.dirname, "../../..");

/**
 * Reads all documents and makes all backups that are waiting, without AI. The worker itself is tested
 * in Python.
 */
export async function runWorker(ai: Record<string, string> = {}) {
  if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
  await promisify(execFile)(process.env.PYTHON ?? "python3", ["-m", "document_worker", "--once"], {
    cwd: join(root, "apps/document-worker/src"),
    env: { ...process.env, AI_PROVIDER: "", OPENAI_API_KEY: "", ...ai },
  });
}

export const password = "mat-khau-thu-nghiem";
export const newEmail = () => `e2e-${randomUUID()}@example.com`;

/** The link in the only email, so far, whose link leads to the given callback. */
export async function linkFromEmail(email: string, flow: "confirm" | "reset"): Promise<string> {
  let link: string | undefined;
  await expect(async () => {
    const query = encodeURIComponent(`to:${email}`);
    const { messages } = (await (await fetch(`${mailpit}/search?query=${query}`)).json()) as {
      messages: { ID: string }[];
    };
    for (const { ID } of messages) {
      const { HTML } = (await (await fetch(`${mailpit}/message/${ID}`)).json()) as { HTML: string };
      const href = /href="([^"]+)"/.exec(HTML)?.[1]?.replaceAll("&amp;", "&");
      if (href && decodeURIComponent(href).endsWith(`/auth/callback/${flow}`)) link = href;
    }
    expect(link).toBeDefined();
  }).toPass({ timeout: 15_000 });
  return link!;
}

export async function fillRegistration(page: Page, role: string, name: string, email: string) {
  await page.goto("/register");
  await page.getByRole("radio", { name: role }).check();
  await page.getByLabel("Họ và tên").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(page.getByRole("heading", { name: "Kiểm tra email của bạn" })).toBeVisible();
}

/** Registers, and opens the link in the confirmation email, which signs the person in. */
export async function register(page: Page, role: string, name: string) {
  const email = newEmail();
  await fillRegistration(page, role, name, email);
  await page.goto(await linkFromEmail(email, "confirm"));
  return email;
}

export async function logIn(page: Page, email: string, withPassword = password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(withPassword);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}

export async function addChild(page: Page, name: string, grade?: string) {
  await page.getByRole("link", { name: "Thêm hồ sơ học sinh" }).click();
  await page.getByLabel("Tên học sinh").fill(name);
  if (grade) await page.getByLabel("Lớp").selectOption(grade);
  await page.getByRole("button", { name: "Thêm hồ sơ" }).click();
  await expect(page.getByRole("listitem", { name })).toBeVisible();
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
}
