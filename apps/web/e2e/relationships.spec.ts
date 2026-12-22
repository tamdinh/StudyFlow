import { expect, test, type Page } from "@playwright/test";
import { addChild, expectNoSidewaysScroll, logIn, password, register } from "./helpers";

/** Creates an invitation with the given button and returns its link. */
async function invite(page: Page, button: string) {
  await page.getByRole("button", { name: button }).click();
  const link = page.getByLabel(button);
  await expect(link).toHaveValue(/\/invite\//);
  return link.inputValue();
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test("a second parent joins the family through a link that works once", async ({
  page,
  browser,
}) => {
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "An");
  await page.getByRole("link", { name: "Gia đình", exact: true }).click();
  const link = await invite(page, "Mời phụ huynh khác");
  await expectNoSidewaysScroll(page);

  const context = await browser.newContext();
  const other = await context.newPage();
  const email = await register(other, "Phụ huynh", "Hùng");
  await expect(heading(other)).toHaveText("Xin chào, Hùng");
  await other.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(other).toHaveURL("/login");

  // Not logged in yet: the invitation is still there afterwards.
  await other.goto(link);
  await other.getByRole("link", { name: "Đăng nhập" }).click();
  await expect(other).toHaveURL(/\/login\?next=/);
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Mật khẩu").fill(password);
  await other.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(other.getByText("Lan mời bạn làm phụ huynh trong Gia đình Lan.")).toBeVisible();
  await other.getByRole("button", { name: "Chấp nhận lời mời" }).click();
  await expect(other.getByRole("listitem", { name: "An" })).toBeVisible();

  await other.goto(link);
  await expect(other.getByText("Liên kết mời này đã hết hạn")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Xóa khỏi gia đình" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa khỏi gia đình" }).click();
  await expect(page.getByText("Hùng")).toHaveCount(0);
  await other.goto("/dashboard");
  await expect(other.getByText("Chưa có hồ sơ nào")).toBeVisible();
  await context.close();
});

test("a teacher invites a child into a group, and the parent can end it", async ({
  page,
  browser,
}) => {
  await register(page, "Giáo viên", "Cô Hoa");
  await page.getByRole("link", { name: "Giảng dạy", exact: true }).click();
  await page.getByLabel("Tên nhóm mới").fill("Toán 5");
  await page.getByRole("button", { name: "Tạo nhóm" }).click();
  const group = page.getByRole("region", { name: "Toán 5" });
  await expect(group.getByText("Nhóm chưa có học sinh.")).toBeVisible();
  const link = await invite(page, "Tạo liên kết mời vào nhóm");
  await expectNoSidewaysScroll(page);

  const context = await browser.newContext();
  const parent = await context.newPage();
  await register(parent, "Phụ huynh", "Lan");
  await addChild(parent, "An");
  await addChild(parent, "Bình");
  await parent.goto(link);
  await expect(parent.getByText("Cô Hoa mời học sinh vào nhóm Toán 5.")).toBeVisible();
  await parent.getByLabel("Chọn học sinh").selectOption("Bình");
  await parent.getByRole("button", { name: "Chấp nhận lời mời" }).click();
  await expect(heading(parent)).toHaveText("Xin chào, Lan");

  await page.reload();
  await expect(page.getByRole("listitem", { name: "Bình" })).toBeVisible();
  await expect(group.getByRole("listitem")).toContainText("Bình");
  await expect(page.getByText("An", { exact: true })).toHaveCount(0);

  await group.getByRole("button", { name: "Bỏ khỏi nhóm" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bỏ khỏi nhóm" }).click();
  await expect(group.getByText("Nhóm chưa có học sinh.")).toBeVisible();
  await group.getByRole("button", { name: "Thêm", exact: true }).click();
  await expect(group.getByRole("listitem")).toContainText("Bình");

  await parent
    .getByRole("listitem", { name: "Bình" })
    .getByRole("link", { name: "Sửa hồ sơ" })
    .click();
  await parent.getByRole("button", { name: "Ngừng liên kết" }).click();
  await parent.getByRole("dialog").getByRole("button", { name: "Ngừng liên kết" }).click();
  await expect(parent.getByText("Chưa có giáo viên nào xem được hồ sơ này.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Chưa có học sinh nào")).toBeVisible();
  await context.close();
});

test("a student with a login joins and leaves a family", async ({ page, browser }) => {
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "An");
  await page.getByRole("link", { name: "Gia đình", exact: true }).click();
  const link = await invite(page, "Mời học sinh có tài khoản riêng");

  const context = await browser.newContext();
  const student = await context.newPage();
  await register(student, "Học sinh", "Minh");
  await student.goto(link);
  await student.getByRole("button", { name: "Chấp nhận lời mời" }).click();
  await expect(heading(student)).toHaveText("Trang học của Minh");

  await page.goto("/dashboard");
  await expect(page.getByRole("listitem", { name: "Minh" })).toContainText("Có tài khoản riêng");

  await student.getByRole("link", { name: "Tài khoản" }).click();
  await expect(student.getByText("Gia đình Lan", { exact: true })).toBeVisible();
  await student.getByRole("button", { name: "Rời gia đình" }).click();
  await student.getByRole("dialog").getByRole("button", { name: "Rời gia đình" }).click();
  await expect(student.getByText("Bạn chưa thuộc gia đình nào.")).toBeVisible();
  await context.close();
});

test("deleting an account needs the password and cannot be undone", async ({ page }) => {
  const email = await register(page, "Phụ huynh", "Lan");
  await page.getByRole("link", { name: "Tài khoản" }).click();
  await page.getByRole("button", { name: "Xóa tài khoản" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Mật khẩu").fill("sai-mat-khau");
  await dialog.getByRole("button", { name: "Xóa tài khoản" }).click();
  await expect(dialog.getByText("Email hoặc mật khẩu không đúng.")).toBeVisible();

  await dialog.getByLabel("Mật khẩu").fill(password);
  await dialog.getByRole("button", { name: "Xóa tài khoản" }).click();
  await expect(page).toHaveURL("/");
  await logIn(page, email);
  await expect(page.getByText("Email hoặc mật khẩu không đúng.")).toBeVisible();
});
