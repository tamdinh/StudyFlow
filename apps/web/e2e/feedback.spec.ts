import { expect, test, type Page } from "@playwright/test";
import { register } from "./helpers";

/** Holds back what the server answers, as a slow one would, until told to go on. */
async function holdServer(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    const headers = route.request().headers();
    // Pages asked for by a link, and Server Actions. Not what is fetched ahead.
    if ((headers["rsc"] || headers["next-action"]) && !headers["next-router-prefetch"]) {
      await released;
    }
    await route.continue();
  });
  return release;
}

test("a slow server is waited for in sight", async ({ page }) => {
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/family");
  const loading = page.locator("[data-page-loading]");
  const release = await holdServer(page);

  // A link to another page.
  await page.getByRole("link", { name: "Kho đề" }).filter({ visible: true }).first().click();
  await expect(loading.getByText("Đang tải…")).toBeVisible();

  // A button that runs something on the server.
  const signOut = page.getByRole("button", { name: "Đăng xuất" });
  await signOut.click();
  await expect(signOut).toHaveAttribute("aria-busy", "true");
  await expect(signOut).toBeDisabled();

  release();
  await expect(page).not.toHaveURL(/family/);
  await expect(loading).toHaveCount(0);
});
