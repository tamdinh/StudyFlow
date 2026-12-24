import { expect, test } from "@playwright/test";
import {
  addChild,
  expectNoSidewaysScroll,
  fillRegistration,
  linkFromEmail,
  logIn,
  newEmail,
  password,
  register,
} from "./helpers";

test("a parent registers, manages a child's profile and opens the child's page", async ({
  page,
}) => {
  await register(page, "Phụ huynh", "Lan");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gia đình");

  // The empty state, then the form's own validation.
  await expect(page.getByText("Chưa có hồ sơ nào")).toBeVisible();
  await page.getByRole("link", { name: "Thêm hồ sơ học sinh" }).click();
  await page.getByRole("button", { name: "Thêm hồ sơ" }).click();
  await expect(page.getByText("Vui lòng nhập tên.")).toBeVisible();
  await page.getByRole("link", { name: "Hủy" }).click();

  await addChild(page, "An", "Lớp 5");
  await addChild(page, "Bình");
  await expect(page.getByRole("listitem", { name: "An" })).toContainText("Lớp 5");
  await expectNoSidewaysScroll(page);

  await page.getByRole("listitem", { name: "An" }).getByRole("link", { name: "Sửa hồ sơ" }).click();
  await expect(page.getByLabel("Lớp")).toHaveValue("5");
  await page.getByLabel("Tên học sinh").fill("Bảo An");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();

  const child = page.getByRole("listitem", { name: "Bảo An" });
  await child.getByRole("link", { name: "Mở trang học" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chào Bảo An!");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Về trang phụ huynh" }).click();
  await expect(page.getByRole("region", { name: "Bảo An" })).toBeVisible();
  await page.getByRole("link", { name: "Con và phụ huynh" }).click();

  await child.getByRole("link", { name: "Sửa hồ sơ" }).click();
  await page.getByRole("button", { name: "Xóa hồ sơ" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa hồ sơ" }).click();
  await expect(page.getByRole("listitem", { name: "Bình" })).toBeVisible();
  await expect(child).toHaveCount(0);
});

test("a parent cannot open another family's child", async ({ page, browser }) => {
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "An");
  const learnUrl = await page.getByRole("link", { name: "Mở trang học" }).getAttribute("href");
  const editUrl = await page.getByRole("link", { name: "Sửa hồ sơ" }).getAttribute("href");

  const context = await browser.newContext();
  const stranger = await context.newPage();
  await register(stranger, "Phụ huynh", "Hùng");
  for (const url of [learnUrl!, editUrl!, "/learn/not-an-id"]) {
    await stranger.goto(url);
    await expect(stranger.getByRole("heading", { level: 1 })).toHaveText("Không tìm thấy trang");
  }
  await context.close();
});

test("a student has their own page and cannot open the parents' pages", async ({ page }) => {
  await register(page, "Học sinh", "Minh");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chào Minh!");
  const ownUrl = page.url();
  for (const url of ["/dashboard", "/family", "/students/new"]) {
    await page.goto(url);
    await expect(page).toHaveURL(ownUrl);
  }

  await page.getByRole("link", { name: "Tài khoản" }).click();
  await page.getByLabel("Họ và tên").fill("Minh Anh");
  await page.getByLabel("Lớp").selectOption("Lớp 7");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByText("Đã lưu thay đổi.")).toBeVisible();
  await page.getByRole("link", { name: "Bàn học" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chào Minh Anh!");
  await expect(page.getByText("Lớp 7")).toBeVisible();
});

test("only parents and students can register, and a parent changes their name", async ({
  page,
}) => {
  await page.goto("/register");
  await expect(page.getByRole("radio")).toHaveCount(2);
  await register(page, "Phụ huynh", "Hoa");
  await page.getByRole("link", { name: "Tài khoản" }).click();
  await page.getByLabel("Họ và tên").fill("Hoa Lê");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByText("Đã lưu thay đổi.")).toBeVisible();
  await page.getByRole("link", { name: "Gia đình", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gia đình");
});

test("login needs a confirmed email and the right password", async ({ page, browser }) => {
  const email = newEmail();
  await fillRegistration(page, "Phụ huynh", "Lan", email);
  await logIn(page, email);
  await expect(page.getByText("Email này chưa được xác nhận.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Gửi lại email xác nhận" })).toBeVisible();

  // Opened in another browser, the link confirms the address but cannot sign anyone in.
  const context = await browser.newContext();
  const phone = await context.newPage();
  await phone.goto(await linkFromEmail(email, "confirm"));
  await expect(phone).toHaveURL(/\/login\?notice=confirm-failed$/);
  await context.close();

  await logIn(page, email, "sai-mat-khau");
  await expect(page.getByText("Email hoặc mật khẩu không đúng.")).toBeVisible();
  await logIn(page, email);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gia đình");
});

test("signing out closes every page that needs a login", async ({ page }) => {
  await register(page, "Phụ huynh", "Lan");
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL("/login");
  for (const url of [
    "/family",
    "/family/members",
    "/account",
    "/students/new",
    "/learn",
    "/reset-password",
  ]) {
    await page.goto(url);
    await expect(page).toHaveURL("/login");
  }
});

test("a forgotten password can be replaced", async ({ page }) => {
  const email = await register(page, "Phụ huynh", "Lan");
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL("/login");

  await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
  await expect(page.getByRole("heading", { name: "Đặt lại mật khẩu" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Gửi liên kết" }).click();
  await expect(page.getByText(`Nếu ${email} có tài khoản`)).toBeVisible();
  await page.goto(await linkFromEmail(email, "reset"));

  await page.getByLabel("Mật khẩu mới").fill("mat-khau-moi-hon");
  await page.getByRole("button", { name: "Lưu mật khẩu mới" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gia đình");

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL("/login");
  await logIn(page, email, password);
  await expect(page.getByText("Email hoặc mật khẩu không đúng.")).toBeVisible();
  await logIn(page, email, "mat-khau-moi-hon");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gia đình");
});
