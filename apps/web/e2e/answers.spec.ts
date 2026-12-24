import { expect, test, type Browser } from "@playwright/test";
import { expectNoSidewaysScroll, register, runWorker } from "./helpers";

/** A one-page PDF of these lines. */
async function pdfOf(browser: Browser, name: string, lines: string[]) {
  const page = await browser.newPage();
  await page.setContent(
    `<meta charset="utf-8">${lines.map((line) => `<p style="font-size:18px">${line}</p>`).join("")}`,
  );
  const buffer = await page.pdf({ format: "A4" });
  await page.close();
  return { name, mimeType: "application/pdf", buffer };
}

test("a parent adds the answers that an exam does not have", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/imports");
  await page
    .getByLabel("Tài liệu (PDF, DOCX hoặc ảnh chụp)")
    .setInputFiles(
      await pdfOf(browser, "de-khong-dap-an.pdf", [
        "Câu 1. Số nào lớn nhất?",
        "A. 3 &nbsp; B. 9 &nbsp; C. 5",
        "Câu 2. Số nào nhỏ nhất?",
        "A. 3 &nbsp; B. 9 &nbsp; C. 5",
        "Câu 3. Sáu cộng sáu bằng mấy?",
      ]),
    );
  await page.getByRole("checkbox", { name: "Đây là đề của kỳ thi chính thức" }).check();
  await page.getByRole("button", { name: "Tải lên và tìm câu hỏi" }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
  const importAddress = page.url();
  await runWorker();
  await expect(page.getByText("3 câu chưa có đáp án.")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: "Thêm đáp án" }).click();

  await expect(page.getByText("Đã có đáp án 0/3 câu")).toBeVisible();
  const line = (number: number) =>
    page.getByRole("listitem", { name: `Câu ${number}`, exact: true });
  await expectNoSidewaysScroll(page);

  // By hand: a letter from the keyboard, and on to the next question.
  await page.getByRole("button", { name: "Câu 1, đáp án A" }).focus();
  await page.keyboard.press("b");
  await expect(page.getByRole("button", { name: "Câu 1, đáp án B" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Câu 2, đáp án A" })).toBeFocused();
  await page.getByRole("button", { name: "Lưu đáp án" }).click();
  await expect(page.getByText("Đã lưu 1 câu.")).toBeVisible();

  // From a file that is added afterwards.
  await page
    .getByLabel("Tệp đáp án (PDF, DOCX hoặc ảnh chụp)")
    .setInputFiles(
      await pdfOf(browser, "dap-an.pdf", ["ĐÁP ÁN", "Câu 1: C", "Câu 2: A", "Câu 3: 12"]),
    );
  await expect(page.getByText("Đang đọc dap-an.pdf.")).toBeVisible();
  await runWorker();
  await expect(page.getByText("thấy 3 đáp án, khớp 3 câu")).toBeVisible({ timeout: 15_000 });
  // What is empty is filled in, and what was chosen stays until the parent says otherwise.
  await expect(page.getByRole("button", { name: "Câu 2, đáp án A" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(line(3).getByRole("textbox")).toHaveValue("12");
  await expect(line(3).getByText("Máy chấm tự động")).toBeVisible();
  await expect(line(1).getByText("Tệp ghi: C")).toBeVisible();
  await expect(page.getByText("2 câu chưa lưu")).toBeVisible();
  await expectNoSidewaysScroll(page);
  // The bar to save stays within reach, above the one at the bottom of a phone.
  await line(1).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Lưu đáp án" }).click({ trial: true });
  await page.screenshot({ path: test.info().outputPath("sheet.png") });

  await page.getByRole("button", { name: "Lưu và duyệt 3 câu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Lưu và duyệt 3 câu" }).click();
  await expect(line(1).getByText("Đã duyệt")).toBeVisible();
  await expect(page.getByText("Đã có đáp án 3/3 câu")).toBeVisible();

  // A question that is in the bank can still be corrected, pasting a list too.
  await page.getByText("Dán hoặc gõ cả bảng đáp án").click();
  await page.getByRole("textbox", { name: "Bảng đáp án" }).fill("1C 2A 3. 12");
  await page.getByRole("button", { name: "Điền vào phiếu" }).click();
  await expect(page.getByText("Đã điền 3 câu.")).toBeVisible();
  await page.getByRole("button", { name: "Lưu đáp án" }).click();
  await expect(page.getByText("Đã lưu 1 câu.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Câu 1, đáp án C" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The paper is official: the sheet filled it in, and it still has exactly its questions.
  await page.goto(importAddress);
  await page.getByRole("link", { name: "de-khong-dap-an", exact: true }).click();
  await expect(page.getByText("Đề chính thức", { exact: true })).toBeVisible();
  await expect(page.getByText(/^3 câu · /)).toBeVisible();
  await expect(page.getByRole("link", { name: "Đáp án", exact: true })).toBeVisible();
});
