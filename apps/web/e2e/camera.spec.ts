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
  await page.goto("/exams");
  // The bar at the bottom opens the camera over any page.
  const capture = page
    .getByRole("navigation", { name: "Lối tắt" })
    .getByRole("button", { name: "Chụp đề" });
  const camera = page.getByRole("dialog");

  // Giving up leaves the person where they were.
  await capture.click();
  await expect(camera.getByRole("heading", { name: "Chụp trang 1" })).toBeVisible();
  await expect(camera.getByRole("status")).toContainText("Đưa cả trang giấy vào khung");
  await expectNoSidewaysScroll(page);
  await camera.getByRole("button", { name: "Hủy" }).click();
  await expect(camera).toBeHidden();
  await expect(page).toHaveURL(/\/exams$/);

  await capture.click();
  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await expect(camera.getByRole("heading", { name: "Chụp trang 2" })).toBeVisible();
  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await camera.getByRole("button", { name: "Xong (2)" }).click();
  await expect(camera).toBeHidden();
  await expect(page).toHaveURL(/\/imports$/);
  await expect(page.getByText("Ảnh chụp 1.jpg")).toBeVisible();
  await expect(page.getByText("Ảnh chụp 2.jpg")).toBeVisible();
  // Sending is within reach without scrolling.
  await expect(page.getByRole("button", { name: "Tải lên và tìm câu hỏi" })).toBeInViewport();

  // On the upload page itself the new pages join the others, from either button.
  await capture.click();
  await expect(camera.getByRole("heading", { name: "Chụp trang 3" })).toBeVisible();
  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await camera.getByRole("button", { name: "Xong (1)" }).click();
  await expect(page.getByText("Ảnh chụp 3.jpg")).toBeVisible();

  await page.getByRole("button", { name: "Chụp thêm trang" }).click();
  await expect(camera.getByRole("heading", { name: "Chụp trang 4" })).toBeVisible();
  await camera.getByRole("button", { name: "Chụp trang này" }).click();
  await camera.getByRole("button", { name: "Hủy" }).click();
  await expect(page.getByText("Ảnh chụp 3.jpg")).toBeVisible();
  await expect(page.getByText("Ảnh chụp 4.jpg")).toBeHidden();
  await expectNoSidewaysScroll(page);
});

test("a phone that shows no picture can use its own camera", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only a phone offers its camera");
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/exams");
  await page.getByRole("button", { name: "Chụp đề" }).click();
  await page.getByLabel("Không thấy hình? Chụp bằng máy ảnh của điện thoại").setInputFiles({
    name: "image.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("a photo"),
  });
  await expect(page).toHaveURL(/\/imports$/);
  await expect(page.getByText("image.jpg")).toBeVisible();
});
