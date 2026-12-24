import { expect, test, type Page } from "@playwright/test";
import { addChild, expectNoSidewaysScroll, password, register } from "./helpers";

/** The columns of the import page, tab-separated. */
type Row = [type: string, prompt: string, a: string, b: string, c: string, answer: string];

/** Writes questions through the import page and publishes each. */
async function publishQuestions(page: Page, rows: Row[]) {
  await page.goto("/questions/import");
  const header = ["Loại", "Câu hỏi", "A", "B", "C", "Đáp án"];
  await page
    .getByLabel("Dán bảng vào đây")
    .fill([header, ...rows].map((row) => row.join("\t")).join("\n"));
  await page.getByRole("button", { name: `Nhập ${rows.length} câu hỏi` }).click();
  await expect(page).toHaveURL("/questions?status=draft");
  await expect(page.getByText(`${rows.length} câu hỏi`, { exact: true })).toBeVisible();
  const links = page.getByRole("main").locator('li a[href^="/questions/"]');
  const addresses = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")!));
  expect(addresses).toHaveLength(rows.length);
  for (const address of addresses) {
    await page.goto(address);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(page.getByRole("main").getByText("Đã xuất bản")).toBeVisible();
  }
}

/** Adds the questions in the given order and publishes. Ends on the exam's page. */
async function createExam(
  page: Page,
  title: string,
  questions: string[],
  fill?: () => Promise<void>,
) {
  await page.goto("/exams/new");
  await page.getByLabel("Tên đề thi").fill(title);
  await fill?.();
  const picker = page.getByRole("region", { name: "Thêm câu hỏi từ ngân hàng" });
  for (const question of questions) {
    await picker
      .getByRole("listitem")
      .filter({ hasText: question })
      .getByRole("button", { name: "Thêm" })
      .click();
  }
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Lưu và xuất bản" }).click();
  await expect(page).toHaveURL(/\/exams\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main").getByText("Đã xuất bản")).toBeVisible();
}

async function assignTo(page: Page, student: string) {
  await page.getByRole("checkbox", { name: student }).check();
  await page.getByRole("button", { name: "Giao bài", exact: true }).click();
  await expect(page.getByText("Đã giao bài.")).toBeVisible();
}

/** From the exam's page to the assignment, as the child finds it. */
async function openAssignment(page: Page, title: string) {
  await page.goto("/family");
  await page.getByRole("link", { name: "Mở trang học" }).click();
  await page
    .getByRole("link", { name: new RegExp(`^(Bắt đầu làm|Làm tiếp|Xem bài): ${title}$`) })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
}

const confirm = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name }).click();
const isMarked = (page: Page) =>
  expect(page.getByRole("region", { name: "Kết quả" })).toBeVisible();
/** The button is at the top, and on the last question also at the bottom. */
const handIn = (page: Page) => page.getByRole("button", { name: "Nộp bài" }).first().click();
async function submit(page: Page) {
  await handIn(page);
  await confirm(page, "Nộp luôn");
  await isMarked(page);
}
const saved = (page: Page) => expect(page.getByRole("status")).toHaveText("Đã lưu");
const question = (page: Page) => page.getByRole("region", { name: /^Câu \d/ });
const next = (page: Page) => page.getByRole("button", { name: "Câu tiếp theo" }).click();

test("a child takes a timed exam on a parent's account, and the parent grades it", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "Minh");
  await publishQuestions(page, [
    ["Một lựa chọn", "Hai cộng hai?", "ba", "bốn", "năm", "B"],
    ["Đúng / Sai", "Nước sôi ở 100 độ C.", "", "", "", "Đúng"],
    ["Tự luận", "Tả con mèo.", "", "", "", ""],
  ]);
  const questionPage = page.url();

  await createExam(
    page,
    "Kiểm tra 15 phút",
    ["Hai cộng hai", "Nước sôi", "Tả con mèo"],
    async () => {
      await page.getByLabel("Hình thức").selectOption("Thi có giờ");
      await expect(page.getByLabel("Thời gian làm bài (phút)")).toHaveValue("45");
      await page.getByLabel("Thời gian làm bài (phút)").fill("15");
      await page.getByLabel("Điểm đạt (% tổng điểm)").fill("60");
    },
  );
  const examPage = page.url();
  await page.getByRole("link", { name: "Xem trước" }).click();
  await expect(page.getByText("Xem trước: câu trả lời không được lưu.")).toBeVisible();
  await expect(question(page)).toContainText("Hai cộng hai?");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Đóng xem trước" }).click();
  await assignTo(page, "Minh");

  await openAssignment(page, "Kiểm tra 15 phút");
  await expect(page.getByText("Bạn có 15 phút.")).toBeVisible();
  await page.getByRole("button", { name: "Bắt đầu làm bài" }).click();
  await expect(question(page)).toContainText("Hai cộng hai?");
  await expect(page.getByRole("timer")).toHaveText(/^1[45]:\d\d$/);
  await expectNoSidewaysScroll(page);

  // The parent's pages are closed from here on.
  const attemptPage = page.url();
  for (const address of [questionPage, examPage, "/questions", "/account", "/reset-password"]) {
    await page.goto(address);
    await expect(page).toHaveURL(/\/learn\/[0-9a-f-]{36}$/);
  }

  // What was answered is there after a reload, also what could not be sent.
  await page.goto(attemptPage);
  await page.getByRole("radio", { name: "bốn" }).check();
  await saved(page);
  await context.setOffline(true);
  await next(page);
  await page.getByRole("radio", { name: "Sai" }).check();
  await page.getByLabel("Đánh dấu để xem lại").check();
  await expect(page.getByText("Mất kết nối.")).toBeVisible();
  await context.setOffline(false);
  await saved(page);
  await page.reload();
  await expect(page.getByRole("radio", { name: "bốn" })).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Câu 2, đã trả lời, đánh dấu xem lại" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Câu 3/ }).click();
  await page.getByLabel("Câu trả lời").fill("Con mèo nhà em màu vàng.");

  // Not saved yet: the last answers go with the submission.
  await handIn(page);
  await expect(page.getByRole("dialog")).toContainText("Em đã làm đủ 3 câu.");
  await expect(page.getByRole("dialog")).toContainText("Còn 1 câu đánh dấu xem lại.");
  await confirm(page, "Nộp luôn");
  await expect(page.getByText("Kết quả sẽ hiện ở đây khi người ra đề công bố.")).toBeVisible();
  await page.goto(attemptPage);
  await isMarked(page);

  await page.getByRole("link", { name: "Về trang phụ huynh" }).click();
  await page.getByLabel("Mật khẩu", { exact: true }).fill("khong-phai-mat-khau");
  await page.getByRole("button", { name: "Về trang phụ huynh" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Về trang phụ huynh" }).click();
  await expect(page).toHaveURL("/exams");

  // The menu leads to the family, which opens on what waits for a mark.
  await page.getByRole("link", { name: "Gia đình", exact: true }).click();
  const waiting = page.getByRole("region", { name: "Bài chờ chấm (1)" });
  await expectNoSidewaysScroll(page);
  await waiting.getByRole("link", { name: "Chấm bài" }).click();
  await expect(page.getByText("Chờ chấm 1 câu")).toBeVisible();
  await expect(page.getByText("Con mèo nhà em màu vàng.")).toBeVisible();
  await page.getByLabel("Điểm (tối đa 1)").last().fill("2");
  await page.getByRole("button", { name: "Lưu điểm" }).last().click();
  await expect(page.getByText("Hãy nhập một số từ 0 đến điểm tối đa")).toBeVisible();
  await page.getByLabel("Điểm (tối đa 1)").last().fill("0,75");
  await page.getByLabel("Nhận xét").last().fill("Viết thêm nhé!");
  await page.getByRole("button", { name: "Lưu điểm" }).last().click();
  await expect(page.getByText("1,75 / 3 điểm")).toBeVisible();
  await expect(page.getByText("Chưa đạt")).toBeVisible();
  await page.getByLabel("Lời phê của bạn cho con").fill("Mẹ rất vui!");
  await page.getByRole("button", { name: "Lưu lời phê" }).click();
  await expect(page.getByText("Đã lưu lời phê.")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.goto("/family");
  await expect(page.getByRole("region", { name: "Minh" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Bài chờ chấm/ })).toHaveCount(0);

  await page.goto(examPage);
  await page.getByRole("button", { name: "Công bố kết quả" }).click();
  await confirm(page, "Công bố kết quả");
  await expect(page.getByText("Chưa công bố")).toHaveCount(0);
  await openAssignment(page, "Kiểm tra 15 phút");
  await expect(page.getByText("Bạn đã dùng hết số lần làm bài.")).toBeVisible();
  await page.getByRole("link", { name: "Xem kết quả" }).click();
  await expect(page.getByText("1,75 / 3 điểm")).toBeVisible();
  await expect(page.getByText("Viết thêm nhé!")).toBeVisible();
  await expect(page.getByText("Mẹ rất vui!")).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("every type of question can be answered and is graded at once", async ({ page }) => {
  test.setTimeout(90_000);
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "Minh");
  await publishQuestions(page, [
    ["Một lựa chọn", "Hai cộng hai?", "ba", "bốn", "năm", "B"],
    ["Nhiều lựa chọn", "Số nào chia hết cho 3?", "9", "10", "12", "A, C"],
    ["Đúng / Sai", "Mặt Trời mọc ở hướng Đông.", "", "", "", "Đúng"],
    ["Điền vào chỗ trống", "I ___ a student. She ___ a teacher.", "", "", "", "am|'m; is|'s"],
    ["Đáp án là số", "Chu vi?", "", "", "", "6,28 ± 0,01"],
    ["Ghép cặp", "Nối con vật.", "mèo -> cat", "chó -> dog", "chim -> bird", ""],
    ["Sắp xếp thứ tự", "Xếp từ bé đến lớn.", "một", "hai", "ba", ""],
  ]);
  await createExam(page, "Ôn tập", [
    "Hai cộng hai",
    "chia hết cho 3",
    "Mặt Trời",
    "a student",
    "Chu vi",
    "Nối con vật",
    "Xếp từ bé",
  ]);
  await assignTo(page, "Minh");
  await openAssignment(page, "Ôn tập");
  await page.getByRole("button", { name: "Bắt đầu làm bài" }).click();

  await page.getByRole("radio", { name: "ba" }).check();
  await page.getByRole("button", { name: "Bỏ chọn" }).click();
  await expect(page.getByRole("radio", { name: "ba" })).not.toBeChecked();
  await page.getByRole("radio", { name: "bốn" }).check();
  await next(page);
  await page.getByRole("checkbox", { name: "9" }).check();
  await page.getByRole("checkbox", { name: "12" }).check();
  await next(page);
  await page.getByRole("radio", { name: "Đúng" }).check();
  await next(page);
  await page.getByLabel("Chỗ trống 1").fill("I’m".slice(1));
  await page.getByLabel("Chỗ trống 2").fill(" IS ");
  await next(page);
  await page.getByLabel("Đáp số").fill("sáu");
  await expect(page.getByRole("textbox", { name: "Đáp số" })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await page.getByLabel("Đáp số").fill("6,28");
  await next(page);
  const matches = { mèo: "cat", chó: "dog", chim: "bird" };
  for (const [left, right] of Object.entries(matches)) {
    const select = question(page)
      .getByRole("listitem")
      .filter({ hasText: left })
      .getByRole("combobox");
    const option = select.locator("option", { hasText: right });
    await select.selectOption(await option.getAttribute("value"));
  }
  await expectNoSidewaysScroll(page);
  await next(page);
  const items = question(page).getByRole("listitem");
  for (const [index, text] of ["một", "hai", "ba"].entries()) {
    for (let position = 2; position > index; position--) {
      if ((await items.nth(position).innerText()).includes(text)) {
        await page.getByRole("button", { name: `Chuyển mục ${position + 1} lên` }).click();
      }
    }
  }
  const keep = page.getByRole("button", { name: "Dùng thứ tự này" });
  if (await keep.isVisible()) await keep.click();
  await expect(items).toHaveText([/một/, /hai/, /ba/]);
  await expectNoSidewaysScroll(page);
  await submit(page);
  await expect(page.getByText("7 / 7 điểm")).toBeVisible();
  await expect(page.getByText("Đúng", { exact: true }).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("an older tab does not overwrite newer answers", async ({ page, context }) => {
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "Minh");
  await publishQuestions(page, [["Trả lời ngắn", "Thủ đô?", "", "", "", "Hà Nội"]]);
  await createExam(page, "Bài ngắn", ["Thủ đô"]);
  // With one child, the list of exams can give it at once.
  await page.goto("/exams");
  const row = page.getByRole("row", { name: "Bài ngắn" });
  await row.getByRole("button", { name: "Giao cho con" }).click();
  await confirm(page, "Giao cho con");
  await expect(row.getByText("Đã giao cho con")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await openAssignment(page, "Bài ngắn");
  await page.getByRole("button", { name: "Bắt đầu làm bài" }).click();
  const field = page.getByLabel("Câu trả lời");
  await expect(field).toBeVisible();
  const other = await context.newPage();
  await other.goto(page.url());
  await field.fill("Huế");
  await saved(page);

  await other.getByLabel("Câu trả lời").fill("Đà Nẵng");
  await expect(other.getByText("đang được làm ở một cửa sổ")).toBeVisible();
  await expect(other.getByLabel("Câu trả lời")).toBeDisabled();
  await other.getByRole("button", { name: "Tải lại bài" }).click();
  await expect(other.getByLabel("Câu trả lời")).toHaveValue("Huế");
  await other.getByLabel("Câu trả lời").fill("Hà Nội");
  await submit(other);

  // The first tab notices when it saves next.
  await field.fill("Vinh");
  await isMarked(page);

  // Only JSON from this site reaches the endpoints.
  const attempt = /attempts\/([0-9a-f-]+)/.exec(page.url())![1];
  const save = `/api/v1/exam-attempts/${attempt}/answers`;
  expect((await page.request.post(save, { form: { answers: "[]" } })).status()).toBe(415);
  expect((await page.request.post(save, { data: { answers: "x" } })).status()).toBe(422);
  await expect
    .poll(
      async () => (await (await page.request.post(save, { data: { answers: [] } })).json()).status,
    )
    .toBe("closed");
  await context.clearCookies();
  expect((await page.request.post(save, { data: { answers: [] } })).status()).toBe(401);
});

test("the exam is handed in by itself when the time is up", async ({ page }) => {
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "Minh");
  await publishQuestions(page, [["Đúng / Sai", "Một cộng một là hai.", "", "", "", "Đúng"]]);
  await createExam(page, "Bài nhanh", ["Một cộng một"], async () => {
    await page.getByLabel("Thời gian làm bài (phút)").fill("5");
  });
  await assignTo(page, "Minh");
  await openAssignment(page, "Bài nhanh");
  await page.clock.install();
  await page.getByRole("button", { name: "Bắt đầu làm bài" }).click();
  await page.getByRole("radio", { name: "Đúng" }).check();
  await page.clock.runFor(1000);
  await saved(page);
  await page.clock.fastForward("04:30");
  await expect(page.getByText("Còn 1 phút.")).toBeAttached();
  await page.clock.fastForward("00:40");
  await isMarked(page);
  await expect(page.getByText("1 / 1 điểm").first()).toBeVisible();
});

test("the marks are kept per child, every time, and the exam can be given again", async ({
  page,
}) => {
  await register(page, "Phụ huynh", "Lan");
  await addChild(page, "Minh");
  await publishQuestions(page, [["Đúng / Sai", "Một cộng một là hai.", "", "", "", "Đúng"]]);
  await createExam(page, "Bài ôn", ["Một cộng một"]);
  await assignTo(page, "Minh");
  const take = async (answer: "Đúng" | "Sai") => {
    await page.goto("/family");
    await page.getByRole("link", { name: "Mở trang học" }).click();
    await page.getByRole("link", { name: "Bắt đầu làm: Bài ôn" }).click();
    await page.getByRole("button", { name: "Bắt đầu làm bài" }).click();
    await page.getByRole("radio", { name: answer }).check();
    await submit(page);
    await page.getByRole("link", { name: "Về trang phụ huynh" }).click();
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Về trang phụ huynh" }).click();
    await expect(page).toHaveURL("/exams");
  };
  await take("Sai");

  // The list of exams says nothing about marks.
  const row = page.getByRole("row", { name: "Bài ôn" });
  await expect(row.getByText("Đã giao cho con")).toBeVisible();
  await expect(row.getByRole("link", { name: "Xem bài làm" })).toHaveCount(0);

  // The old address of the results still leads to them.
  await page.goto("/results");
  await expect(page).toHaveURL("/family");
  const result = page.getByRole("region", { name: "Minh" }).getByRole("listitem", {
    name: "Bài ôn",
  });
  await expect(result.getByRole("link", { name: "Xem bài làm" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await result.getByRole("button", { name: "Giao làm lại" }).click();
  await confirm(page, "Giao làm lại");
  await expect(result.getByText("Con làm lại được")).toBeVisible();

  await take("Đúng");
  await page.goto("/family");
  await expect(result.getByText("đã làm 2 lần")).toBeVisible();
  await expect(result.getByText(/Lần 2 · nộp/)).toBeVisible();
  await expect(result.getByText(/Lần 1 · nộp/)).toBeVisible();
  await expect(result.getByRole("link", { name: "Xem bài làm" })).toHaveCount(2);
  await expectNoSidewaysScroll(page);
});
