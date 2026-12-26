import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, register, runWorker } from "./helpers";

const root = join(import.meta.dirname, "../../..");
const worker = join(root, "apps/document-worker");
const exam = join(worker, "tests/fixtures/exam.pdf");

const confirmed = "Xác nhận câu này đã đúng";

async function upload(
  page: Page,
  file: Parameters<ReturnType<Page["locator"]>["setInputFiles"]>[0],
) {
  await page.goto("/imports");
  await page.getByLabel("Tài liệu (PDF, DOCX hoặc ảnh chụp)").setInputFiles(file);
  await page.getByRole("button", { name: "Tải lên và tìm câu hỏi" }).click();
}
const card = (page: Page, number: number) =>
  page.getByRole("article", { name: new RegExp(`^Câu ${number} `) });
/** One question is shown at a time. */
async function open(page: Page, number: number) {
  await page.getByRole("button", { name: new RegExp(`^Câu ${number}, `) }).click();
  return card(page, number);
}
const chips = (page: Page) =>
  page.getByRole("list", { name: "Chọn câu để xem" }).getByRole("button");

test("a parent imports an exam and decides on every question", async ({
  page,
  browser,
  isMobile,
}) => {
  test.setTimeout(120_000);
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/questions");
  await page.getByRole("link", { name: "Nhập từ tài liệu" }).click();
  await expect(page.getByText("Chưa có tài liệu nào.")).toBeVisible();
  await upload(page, exam);
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Tài liệu đang được đọc.")).toBeVisible();

  await runWorker();
  // The page notices by itself.
  await expect(page.getByText("7 chờ duyệt")).toBeVisible({ timeout: 15_000 });
  await expect(chips(page)).toHaveCount(7);
  const picture = page.getByRole("img", { name: "Ảnh trang 1 của tài liệu" });
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(500);
  await expectNoSidewaysScroll(page);

  // The source of a question is on the page where it was found.
  await open(page, 5);
  // On a phone the document is above the questions, and has to be asked for.
  if (isMobile) await card(page, 5).getByRole("button", { name: "Xem trong tài liệu" }).click();
  await expect(page.getByRole("img", { name: "Ảnh trang 2 của tài liệu" })).toBeVisible();
  await expect(page.getByTestId("source-region")).toBeInViewport();

  // The page of the document can be made larger, and fill the screen.
  const width = async () =>
    (await page.getByRole("img", { name: /^Ảnh trang 2/ }).boundingBox())!.width;
  const fitted = await width();
  await page.getByRole("button", { name: "Phóng to" }).click();
  await page.getByRole("button", { name: "Phóng to" }).click();
  expect(await width()).toBeCloseTo(fitted * 1.5, -1);
  await page.getByRole("button", { name: /^Đang xem 150%/ }).click();
  await page.getByRole("button", { name: "Toàn màn hình" }).click();
  await expect(page.getByRole("button", { name: "Thu lại" })).toBeInViewport();
  await expectNoSidewaysScroll(page);
  // Beside it, on a large screen, the question stays.
  await expect(card(page, 5)).toBeVisible({ visible: !isMobile });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Toàn màn hình" })).toBeVisible();
  if (!isMobile) {
    // The line between the two can be moved, and stays where it was put.
    const line = page.getByRole("separator", { name: "Kéo để đổi độ rộng đề gốc" });
    await line.press("ArrowRight");
    await expect(line).toHaveAttribute("aria-valuenow", "60");
    await page.reload();
    await expect(line).toHaveAttribute("aria-valuenow", "60");
  }

  // A picture can be cut out of the page and put below the question.
  const third = await open(page, 3);
  await third.getByRole("button", { name: "Cắt hình từ đề gốc" }).click();
  const use = third.getByRole("button", { name: "Dùng hình này" });
  await expect(use).toBeEnabled();
  const area = third.getByTestId("crop-page");
  await area.scrollIntoViewIfNeeded();
  const box = (await area.boundingBox())!;
  const view = page.viewportSize()!;
  // Drawn inside the part of the page that is on the screen.
  const y = (Math.max(box.y, 0) + Math.min(box.y + box.height, view.height)) / 2;
  await page.mouse.move(box.x + box.width * 0.2, y - 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, y + 60, { steps: 5 });
  await page.mouse.up();
  const frame = (await third.getByTestId("crop-frame").boundingBox())!;
  expect(frame.width / box.width).toBeCloseTo(0.5, 1);
  await use.click();
  const added = third.locator('img[src^="/api/v1/question-assets/"]');
  await expect(added).toHaveCount(1);
  await added.scrollIntoViewIfNeeded();
  await expect
    .poll(() => added.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(100);
  await expectNoSidewaysScroll(page);
  await third.getByRole("button", { name: "Bỏ hình" }).click();
  await expect(added).toHaveCount(0);

  // One question is read again, from a frame around it on its page. Nothing changes before it is
  // taken over.
  const again = await open(page, 3);
  await again.getByRole("button", { name: "Nhập lại câu này" }).click();
  const panel = again.getByRole("region", { name: "Nhập lại câu 3" });
  const read = panel.getByRole("button", { name: "Đọc vùng này" });
  await expect(read).toBeEnabled();
  await expectNoSidewaysScroll(page);
  await read.click();
  await expect(panel.getByText("Đang đọc câu này.")).toBeVisible();
  await runWorker();
  const result = again.getByRole("region", { name: "Bản mới của câu 3" });
  await expect(result.getByRole("button", { name: "Dùng bản mới" })).toBeVisible({
    timeout: 15_000,
  });
  await expectNoSidewaysScroll(page);
  await result.getByRole("button", { name: "Dùng bản mới" }).click();
  await expect(result).toHaveCount(0);
  await expect(chips(page)).toHaveCount(7);
  await expect(card(page, 3).getByRole("button", { name: "Nhập lại câu này" })).toBeVisible();

  // A photo of one that was missed. It is shown first, and added only when asked to.
  await page.getByRole("button", { name: "Thêm câu bị sót" }).click();
  const missed = page.getByRole("region", { name: "Thêm câu bị sót" });
  await missed
    .getByLabel("Chụp hoặc chọn ảnh câu này")
    .setInputFiles(join(worker, "tests/fixtures/exam.jpg"));
  await expect(missed.getByText("Đang đọc câu này.")).toBeVisible();
  await runWorker();
  const added2 = page.getByRole("region", { name: /vừa đọc$/ });
  await expect(added2.getByRole("button", { name: "Thêm câu này" })).toBeVisible({
    timeout: 15_000,
  });
  await added2.getByRole("button", { name: "Không thêm" }).click();
  await expect(chips(page)).toHaveCount(7);

  // Nothing is in the question bank before someone approves it.
  await (await open(page, 1)).getByRole("button", { name: confirmed }).click();
  // On to the next one by itself.
  await expect(card(page, 2)).toBeVisible();
  await expect((await open(page, 1)).getByText("Đã duyệt")).toBeVisible();
  await (await open(page, 2)).getByRole("button", { name: "Từ chối" }).click();
  await expect(card(page, 2).getByText("Đã từ chối")).toBeVisible();
  await card(page, 2).getByRole("button", { name: "Xem xét lại" }).click();
  await expect(card(page, 2).getByRole("button", { name: "Từ chối" })).toBeVisible();
  await expect(page.getByText("6 chờ duyệt · 1 đã duyệt · 0 đã từ chối")).toBeVisible();

  // Correct one before approving it.
  await (await open(page, 4)).getByRole("link", { name: "Sửa" }).click();
  await expect(page.getByRole("heading", { name: /^Sửa câu hỏi tìm được/ })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("textbox", { name: "Lựa chọn C", exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" và Mai");
  await page.getByRole("button", { name: "Lưu và duyệt" }).click();
  await expect(card(page, 4).getByText("Đã duyệt")).toBeVisible();
  await card(page, 4).getByRole("link", { name: "Mở trong ngân hàng câu hỏi" }).click();
  await expect(page.getByText("Hoa và Mai")).toBeVisible();
  await expect(page.getByText("exam.pdf, trang 1")).toBeVisible();

  // The question stands beside the place in the document where it was read.
  await expect(page.getByText("Lấy từ exam.pdf, câu 4, trang 1")).toBeVisible();
  await expect(page.getByTestId("source-region")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // A mistake found later is corrected from the document, and published from there.
  await page.getByRole("link", { name: "Đối chiếu cả đề" }).click();
  await card(page, 4).getByRole("link", { name: "Sửa câu này" }).click();
  await expect(page.getByTestId("source-region")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("textbox", { name: "Lựa chọn C", exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Lan");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(card(page, 4)).toContainText("Hoa và Mai Lan");
  await card(page, 4).getByRole("button", { name: "Xuất bản bản sửa" }).click();
  await expect(card(page, 4).getByText("Bản sửa chưa xuất bản")).toBeHidden();
  await page.goto("/questions");
  await expect(page.getByRole("main").getByText("Số nào lớn nhất trong các số sau?")).toBeVisible();
  await expect(page.getByRole("main").getByText("Hình tam giác dưới đây")).toBeHidden();

  // Someone else finds neither the page nor the files.
  await page.goto("/imports");
  await page.getByRole("link", { name: /exam\.pdf/ }).click();
  await expect(chips(page)).toHaveCount(7);
  const address = new URL(page.url()).pathname;
  const other = await (await browser.newContext()).newPage();
  await register(other, "Phụ huynh", "Anh Minh");
  expect((await other.goto(address))?.status()).toBe(404);
  for (const path of ["file", "pages/1", "pages/1/picture"]) {
    const response = await other.request.get(`/api/v1/document-imports${address.slice(8)}/${path}`);
    expect(response.status()).toBe(404);
  }

  await page.getByRole("button", { name: "Xóa tài liệu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa tài liệu" }).click();
  await expect(page.getByText("Chưa có tài liệu nào.")).toBeVisible();
  await page.goto("/questions");
  await expect(page.getByRole("main").getByText("Số nào lớn nhất trong các số sau?")).toBeVisible();
});

test("files that are not documents are refused, and so are students", async ({ page, browser }) => {
  await register(page, "Phụ huynh", "Chị Hoa");
  await upload(page, {
    name: "de-thi.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("not a PDF"),
  });
  await expect(page.getByText("Tệp này không phải PDF, DOCX, JPG hoặc PNG.")).toBeVisible();

  const student = await (await browser.newContext()).newPage();
  await register(student, "Học sinh", "An");
  await student.goto("/imports");
  await expect(student).not.toHaveURL(/imports/);
});

test("photos of two pages become one document", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, "Phụ huynh", "Anh Minh");
  await upload(
    page,
    // The second page was photographed twice, and the order of the files is not that of the pages.
    [
      ["trang 11.jpg", "exam.jpg"],
      ["trang 10.jpg", "exam.jpg"],
      ["trang 9.jpg", "sideways.jpg"],
    ].map(([name, fixture]) => ({
      name: name!,
      mimeType: "image/jpeg",
      buffer: readFileSync(join(worker, "tests/fixtures", fixture!)),
    })),
  );
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "trang 9.pdf" })).toBeVisible();
  await runWorker();
  await expect(page.getByText("9 chờ duyệt")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Trang 2" }).click();
  await expect(page.getByRole("img", { name: "Ảnh trang 2 của tài liệu" })).toBeVisible();
});

test("a photo in the format of an iPhone becomes questions", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, "Phụ huynh", "Chị Hoa");
  await upload(page, join(worker, "../web/e2e/fixtures/page.heic"));
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/, { timeout: 30_000 });

  await runWorker();
  await expect(page.getByText("2 chờ duyệt")).toBeVisible({ timeout: 15_000 });
  await expect(card(page, 1)).toContainText("Một cộng một bằng mấy?");
  // The photo states no answers, and none is made up.
  await expect(page.getByRole("button", { name: /^Duyệt 2 câu/ })).toBeHidden();

  // With a file of answers, both questions are complete.
  await page.goto("/imports");
  await page.getByRole("radio", { name: "Tệp đáp án riêng" }).check();
  await page.getByRole("button", { name: "Tải lên và tìm câu hỏi" }).click();
  await expect(page.getByText("Hãy chọn tệp hoặc chụp ảnh đề.")).toBeVisible();
  const fixtures = join(worker, "../web/e2e/fixtures");
  await page
    .getByLabel("Tài liệu (PDF, DOCX hoặc ảnh chụp)")
    .setInputFiles(join(fixtures, "page.heic"));
  await page.getByRole("button", { name: "Tải lên và tìm câu hỏi" }).click();
  await expect(page.getByText("Hãy chọn tệp đáp án.")).toBeVisible();
  await page
    .getByLabel("Tệp đáp án (PDF, DOCX hoặc ảnh chụp)")
    .setInputFiles(join(fixtures, "answers.png"));
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Tải lên và tìm câu hỏi" }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await runWorker();
  await expect(page.getByRole("button", { name: /^Duyệt 2 câu/ })).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("navigation", { name: "Phân trang" }).getByRole("button"),
  ).toHaveCount(2);
});

test("a draft exam is made of a document", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/imports");
  await page.getByLabel("Tài liệu (PDF, DOCX hoặc ảnh chụp)").setInputFiles(exam);
  await page.getByRole("checkbox", { name: "Đây là đề của kỳ thi chính thức" }).check();
  await page.getByRole("button", { name: "Tải lên và tìm câu hỏi" }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
  await runWorker();
  await expect(page.getByText("7 chờ duyệt")).toBeVisible({ timeout: 15_000 });
  for (const number of [4, 1]) {
    await (await open(page, number)).getByRole("button", { name: confirmed }).click();
    await expect(page.getByRole("button", { name: `Câu ${number}, Đã duyệt` })).toBeVisible();
  }
  await (await open(page, 2)).getByRole("button", { name: "Từ chối" }).click();
  await expect(card(page, 2).getByText("Đã từ chối")).toBeVisible();

  // The document names no title, so the file does. What it leaves open is listed, not made up.
  const draft = page.getByRole("link", { name: "exam", exact: true });
  await draft.click();
  await expect(page.getByRole("heading", { name: "exam", level: 1 })).toBeVisible();
  await expect(page.getByText("Bản nháp")).toBeVisible();
  await expect(page.getByText(/^2 câu · /)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /^1\./ })).toContainText(
    "Số nào lớn nhất",
  );
  await expect(page.getByText("Thời gian làm bài (đang để trống)")).toBeVisible();
  await expect(page.getByText("Còn 4 câu trong tài liệu")).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The rest at once.
  await page.getByRole("link", { name: "Duyệt câu hỏi" }).click();
  const all = page.getByRole("button", { name: "Duyệt 4 câu đã đủ đáp án" });
  await all.click();
  await page.getByRole("dialog").getByRole("button", { name: "Duyệt 4 câu" }).click();
  await expect(page.getByText("0 chờ duyệt · 6 đã duyệt · 1 đã từ chối")).toBeVisible();
  await expect(all).toBeHidden();
  await draft.click();
  await expect(page.getByText(/^6 câu · /)).toBeVisible();

  // An official paper keeps its questions: none can be added, removed or moved.
  await expect(page.getByText("Đề chính thức", { exact: true })).toBeVisible();
  const address = page.url();
  await page.getByRole("link", { name: "Sửa", exact: true }).click();
  await expect(page.getByLabel("Thời gian làm bài (phút)")).toHaveValue("");
  const remove = page.getByRole("button", { name: "Bỏ câu 1 khỏi đề" });
  const picker = page.getByRole("heading", { name: "Thêm câu hỏi từ ngân hàng" });
  await expect(page.getByLabel("Điểm của câu 1")).toBeVisible();
  for (const hidden of [remove, picker, page.getByRole("button", { name: "Thêm phần" })]) {
    await expect(hidden).toBeHidden();
  }
  await expectNoSidewaysScroll(page);
  // Saving what it may still change keeps the mark and the questions.
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page).toHaveURL(address);
  await expect(page.getByText(/^6 câu · /)).toBeVisible();
  await page.getByRole("button", { name: "Mở khóa câu hỏi" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mở khóa câu hỏi" }).click();
  await expect(page.getByText("Đề chính thức", { exact: true })).toBeHidden();
  await page.getByRole("link", { name: "Sửa", exact: true }).click();
  await expect(remove).toBeVisible();
  await expect(picker).toBeVisible();
});

test("a link must lead to a file that everyone can open", async ({ page }) => {
  await register(page, "Phụ huynh", "Chị Hoa");
  await page.goto("/imports");
  await page.getByLabel("Link trên mạng").check();
  const link = page.getByLabel("Link đến đề thi");
  const submit = page.getByRole("button", { name: "Lấy tệp và tìm câu hỏi" });
  await expectNoSidewaysScroll(page);
  await link.fill("không phải link");
  await submit.click();
  await expect(page.getByText("Link này không đúng.")).toBeVisible();
  // The application itself: our server must not fetch what only it can reach.
  for (const address of [new URL("/", page.url()).href, "http://127.0.0.1/", "localhost/de.pdf"]) {
    await link.fill(address);
    await submit.click();
    await expect(page.getByText("Không lấy được tệp từ link này.")).toBeVisible();
    await page.getByLabel("Tệp trên máy").check();
    await page.getByLabel("Link trên mạng").check();
  }
  // Another site can send this type of content without asking.
  const refused = await page.request.post("/api/v1/document-imports/from-link", {
    headers: { "Content-Type": "text/plain" },
    data: "{}",
  });
  expect(refused.status()).toBe(415);
});
