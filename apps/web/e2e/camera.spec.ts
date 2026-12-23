import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, register } from "./helpers";

// A made-up camera that the browser allows without asking. It shows no sheet of paper.
test.use({
  permissions: ["camera"],
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  },
});

test("a parent photographs the pages of an exam", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only a phone offers its camera");
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/imports");
  await page.getByRole("button", { name: "Chụp ảnh đề" }).click();
  const camera = page.getByRole("dialog");
  await expect(camera.getByRole("heading", { name: "Chụp trang 1" })).toBeVisible();
  await expect(camera.getByRole("status")).toContainText("Đưa cả trang giấy vào khung");
  await expectNoSidewaysScroll(page);

  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await expect(camera.getByRole("heading", { name: "Chụp trang 2" })).toBeVisible();
  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await camera.getByRole("button", { name: "Xong (2)" }).click();
  await expect(camera).toBeHidden();
  await expect(page.getByText("Ảnh chụp 1.jpg")).toBeVisible();
  await expect(page.getByText("Ảnh chụp 2.jpg")).toBeVisible();

  // Giving up keeps what was there before.
  await page.getByRole("button", { name: "Chụp ảnh đề" }).click();
  await expect(camera.getByRole("heading", { name: "Chụp trang 3" })).toBeVisible();
  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await camera.getByRole("button", { name: "Hủy" }).click();
  await expect(page.getByText("Ảnh chụp 3.jpg")).toBeHidden();
});
