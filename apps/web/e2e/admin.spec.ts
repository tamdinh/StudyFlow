import { expect, test, type Page } from "@playwright/test";
import {
  expectNoSidewaysScroll,
  fillRegistration,
  linkFromEmail,
  logIn,
  register,
} from "./helpers";

test.skip(!!process.env.E2E_BASE_URL, "Needs ADMIN_EMAILS to be the test's own addresses.");

/** Each project has one administrator, who stays in the local database from run to run. */
async function signInAsAdmin(page: Page, project: string) {
  const email = `e2e-admin-${project}@example.com`;
  await logIn(page, email);
  const refused = page.getByRole("alert").filter({ hasText: "không đúng" });
  const signedIn = page.getByRole("button", { name: "Đăng xuất" });
  await expect(refused.or(signedIn)).toBeVisible();
  if (await refused.isVisible()) {
    await fillRegistration(page, "Phụ huynh", "Quản trị viên", email);
    await page.goto(await linkFromEmail(email, "confirm"));
    await expect(signedIn).toBeVisible();
  }
}

test("an administrator locks, unlocks and deletes an account", async ({ browser }, testInfo) => {
  const parent = await (await browser.newContext()).newPage();
  const name = `Phụ huynh ${testInfo.project.name} ${Date.now()}`;
  const email = await register(parent, "Phụ huynh", name);
  await expect(parent.getByRole("link", { name: "Quản trị" })).toHaveCount(0);
  expect((await parent.goto("/admin"))?.status()).toBe(404);
  expect((await parent.goto("/admin/ai"))?.status()).toBe(404);
  await parent.goto("/account");

  const admin = await (await browser.newContext()).newPage();
  await signInAsAdmin(admin, testInfo.project.name);
  await admin.getByRole("link", { name: "Quản trị" }).click();
  await expect(admin.getByRole("heading", { name: "Người dùng" })).toBeVisible();
  await admin.getByRole("searchbox", { name: "Tìm người dùng" }).fill(email);
  await admin.getByRole("button", { name: "Tìm", exact: true }).click();
  const row = admin.getByRole("row").filter({ hasText: email });
  await expect(row).toContainText("Hoạt động");
  await expectNoSidewaysScroll(admin);

  await row.getByRole("button", { name: `Khoá ${name}` }).click();
  await expect(row).toContainText("Đã khoá");
  // The login made before the lock is over at once.
  await parent.reload();
  await expect(parent).toHaveURL(/\/login/);
  await logIn(parent, email);
  await expect(parent.getByRole("alert").filter({ hasText: "đã bị khoá" })).toBeVisible();

  await admin.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(row).toContainText("Hoạt động");
  // Unlocking gives back the login that was made before.
  await parent.goto("/account");
  await expect(parent.getByRole("button", { name: "Đăng xuất" })).toBeVisible();

  await row.getByRole("button", { name: `Xoá ${name}` }).click();
  const dialog = admin.getByRole("dialog", { name: `Xoá tài khoản của ${name}?` });
  await dialog.getByRole("textbox").fill("khac@example.com");
  await dialog.getByRole("button", { name: "Xoá tài khoản" }).click();
  await expect(dialog.getByRole("alert")).toContainText("không khớp");
  await dialog.getByRole("textbox").fill(email);
  await dialog.getByRole("button", { name: "Xoá tài khoản" }).click();
  await expect(admin.getByText("Không có người dùng nào khớp.")).toBeVisible();
});

// Nothing is saved: the choice would reach the document worker of the import test, which runs meanwhile.
test("an administrator finds where the AI is set up", async ({ page }, testInfo) => {
  await signInAsAdmin(page, testInfo.project.name);
  await page.getByRole("link", { name: "Quản trị" }).click();
  await page.getByRole("link", { name: "AI đọc đề" }).click();
  await expect(page.getByRole("heading", { name: "AI đọc đề" })).toBeVisible();

  await page.getByRole("heading", { name: "Anthropic (Claude)" }).click();
  const form = page.getByRole("form", { name: "Anthropic (Claude)" });
  await expect(form.getByLabel("Tên mô hình")).toHaveValue("claude-opus-5-6");
  await form.getByRole("button", { name: "Kiểm tra kết nối" }).click();
  await expect(form.getByRole("alert")).toHaveText("Vui lòng nhập khoá API.");
  await expectNoSidewaysScroll(page);
});
