import { expect, test } from "@playwright/test";
import { healthResponseSchema } from "@studyflow/validation/health";
import { expectNoSidewaysScroll } from "./helpers";

test("home page is served in Vietnamese and fits the screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Góc Làm Bài");
  await expectNoSidewaysScroll(page);
});

test("an unknown address gives a 404 page that leads home", async ({ page }) => {
  const response = await page.goto("/khong-ton-tai");
  expect(response?.status()).toBe(404);
  await page.getByRole("link", { name: "Về trang chủ" }).click();
  await expect(page).toHaveURL("/");
});

test("health check reaches the database", async ({ request }) => {
  const response = await request.get("/api/v1/health");
  expect(response.status()).toBe(200);
  expect(healthResponseSchema.parse(await response.json()).checks.database).toBe("ok");
});

test("responses carry the security headers", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-powered-by"]).toBeUndefined();
});
