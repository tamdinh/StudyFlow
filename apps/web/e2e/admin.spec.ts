import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  expectNoSidewaysScroll,
  fillRegistration,
  linkFromEmail,
  logIn,
  register,
  runWorker,
} from "./helpers";

const env = join(import.meta.dirname, "../../../.env");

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
  expect((await parent.goto("/admin/backup"))?.status()).toBe(404);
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
  await expect(page.getByRole("heading", { name: "Lỗi AI gần đây" })).toBeVisible();

  await page.getByRole("heading", { name: "Anthropic (Claude)" }).click();
  const form = page.getByRole("form", { name: "Anthropic (Claude)" });
  await expect(form.getByLabel("Tên mô hình")).toHaveValue("claude-opus-5-6");
  await form.getByRole("button", { name: "Kiểm tra kết nối" }).click();
  await expect(form.getByRole("alert")).toHaveText("Vui lòng nhập khoá API.");
  await page.getByRole("heading", { name: "OpenRouter" }).click();
  await expect(
    page.getByRole("checkbox", { name: /Cho phép gửi đề đến nơi có thể lưu/ }),
  ).toBeChecked();

  // A default model for questions, and one for each shared subject.
  for (const subject of ["Môn Toán", "Môn Tiếng Anh", "Môn Khoa học"]) {
    await expect(page.getByRole("heading", { name: subject })).toBeVisible();
  }
  await page.getByRole("heading", { name: "Môn Tiếng Anh" }).click();
  const solving = page.getByRole("form", { name: "Môn Tiếng Anh" });
  await solving.getByLabel("Nhà cung cấp").selectOption({ label: "Google Gemini" });
  await expect(solving.getByLabel("Tên mô hình")).toHaveValue("gemini-4-hydrogen");
  await solving.getByRole("button", { name: "Kiểm tra kết nối" }).click();
  await expect(solving.getByRole("alert")).toHaveText("Vui lòng nhập khoá API.");
  await expectNoSidewaysScroll(page);
});

// One test for both destinations: there is one row of settings.
test("an administrator backs everything up", async ({ page }, testInfo) => {
  // One database, and one backup of it at a time.
  test.skip(testInfo.project.name !== "desktop");
  // The first backup copies every file that other tests left in the storage.
  test.setTimeout(120_000);
  await signInAsAdmin(page, testInfo.project.name);
  await page.getByRole("link", { name: "Quản trị" }).click();
  await page.getByRole("link", { name: "Sao lưu" }).click();
  await expect(page.getByRole("heading", { name: "Sao lưu", level: 1 })).toBeVisible();

  // The local stack's storage stands in for the destination. The worker's `.env` has the same keys.
  if (existsSync(env)) process.loadEnvFile(env);
  const form = page.getByRole("form", { name: "Cài đặt sao lưu" });
  // An earlier run may have left Google Drive chosen.
  await form.getByLabel("Loại").selectOption("s3");
  await form.getByLabel("Địa chỉ (endpoint)").fill(process.env.R2_ENDPOINT!);
  await form.getByLabel("Tên bucket").fill("backups");
  await form.getByLabel("Access Key ID").fill(process.env.R2_ACCESS_KEY_ID!);
  await form.getByLabel("Secret Access Key").fill(process.env.R2_SECRET_ACCESS_KEY!);
  await form.getByLabel("Mật khẩu mã hoá").fill("ngan");
  await form.getByRole("button", { name: "Lưu" }).click();
  await expect(form.getByRole("alert")).toContainText("ít nhất 12 ký tự");

  await form.getByLabel("Mật khẩu mã hoá").fill("mat-khau-sao-luu-thu");
  // Never on by itself in the database that the other tests use.
  await form.getByLabel("Tần suất").selectOption("off");
  await form.getByRole("button", { name: "Kiểm tra kết nối" }).click();
  await expect(form.getByRole("status")).toContainText("Kết nối được");
  await form.getByRole("button", { name: "Lưu" }).click();
  await expect(form.getByRole("status")).toContainText("Đã lưu");
  await expect(form.getByLabel("Mật khẩu mã hoá")).toHaveValue("");

  await page.getByRole("button", { name: "Sao lưu ngay" }).click();
  await runWorker();
  const history = page.getByRole("region", { name: "Lịch sử" });
  await expect(history.getByRole("listitem").first()).toContainText("Thành công", {
    timeout: 30_000,
  });
  await expectNoSidewaysScroll(page);

  // Google itself cannot be reached from a test, so this stops where the browser would leave for it.
  await form.getByLabel("Loại").selectOption("google_drive");
  await expect(form.getByText("/admin/backup/google")).toBeVisible();
  await form.getByLabel("Thư mục").fill("StudyFlow");
  await form.getByLabel("Client ID").fill("e2e-client.apps.googleusercontent.com");
  await form.getByLabel("Client secret").fill("e2e-secret");
  await form.getByLabel("Mật khẩu mã hoá").fill("mat-khau-sao-luu-thu");
  await form.getByRole("button", { name: "Lưu" }).click();
  await expect(form.getByRole("status")).toContainText("Đã lưu");

  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ body: "Google" }));
  await page.getByRole("button", { name: "Kết nối với Google" }).click();
  await page.waitForURL("https://accounts.google.com/**");
  const asked = new URL(page.url()).searchParams;
  expect(asked.get("client_id")).toBe("e2e-client.apps.googleusercontent.com");
  expect(asked.get("redirect_uri")).toMatch(/\/admin\/backup\/google$/);

  // A refusal, as when the administrator presses Cancel there.
  await page.goto(`/admin/backup/google?error=access_denied&state=${asked.get("state")}`);
  await expect(page).toHaveURL(/\/admin\/backup\?google=failed/);
  await expect(page.getByRole("alert").filter({ hasText: "Chưa kết nối được" })).toBeVisible();
});
