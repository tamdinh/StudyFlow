import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, register } from "./helpers";

const editor = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

async function startQuestion(page: Page, type: string) {
  await page.goto("/questions/new");
  await page.getByRole("link", { name: type }).click();
  await expect(editor(page, "Đề bài").or(editor(page, "Đoạn văn"))).toBeVisible();
}

const save = (page: Page) => page.getByRole("button", { name: "Lưu thay đổi" }).click();
const publish = (page: Page) => page.getByRole("button", { name: "Xuất bản", exact: true }).click();
const status = (page: Page) => page.getByRole("main").getByText(/^(Bản nháp|Đã xuất bản)$/);

/** A small PNG of one colour. */
function png(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = body.reduce((c, byte) => crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8), 0xffffffff);
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    check.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, body, check]);
  };
  const size = 40;
  const header = Buffer.from([0, 0, 0, size, 0, 0, 0, size, 8, 2, 0, 0, 0]);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 0x80)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)));
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", header),
    chunk("IDAT", pixels),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("a parent writes, publishes and revises a question with a formula", async ({ page }) => {
  await register(page, "Phụ huynh", "Cô Hoa");
  // The questions are the second half of the library.
  await page.getByRole("link", { name: "Kho đề", exact: true }).click();
  await page.getByRole("link", { name: "Câu hỏi", exact: true }).click();
  await expect(page.getByText("Chưa có câu hỏi nào")).toBeVisible();
  await startQuestion(page, "Một lựa chọn");

  await editor(page, "Đề bài").click();
  await page.keyboard.type("Tính ");
  await page.getByRole("button", { name: "Công thức" }).first().click();
  const field = page.locator("math-field");
  await expect(field).toBeFocused();
  await page.keyboard.type("1/2");
  await page.getByRole("button", { name: "Chèn công thức" }).click();
  await expect(editor(page, "Đề bài").locator(".katex")).toBeVisible();
  for (const [letter, text] of [
    ["A", "0,5"],
    ["B", "0,2"],
  ]) {
    await editor(page, `Lựa chọn ${letter}`).click();
    await page.keyboard.type(text!);
  }
  await page.getByRole("button", { name: "Xóa lựa chọn D" }).click();
  await page.getByLabel("Lớp", { exact: true }).selectOption("Lớp 5");
  await page.getByLabel("Chương trình", { exact: true }).selectOption("Chương trình mẫu");
  await page.getByLabel("Nhãn").fill("Ôn tập, phân số");
  await expectNoSidewaysScroll(page);

  // Two things are missing, and nothing is saved until they are there.
  await page.getByRole("button", { name: "Lưu và xuất bản" }).click();
  await expect(page.getByText("Chưa có đáp án đúng.")).toBeVisible();
  await expect(page.getByText("Có mục còn trống.")).toBeVisible();
  await page.getByRole("button", { name: "Xóa lựa chọn C" }).click();
  await page.getByLabel("A là đáp án đúng").check();
  await page.getByRole("button", { name: "Lưu và xuất bản" }).click();

  await expect(page).toHaveURL(/\/questions\/[0-9a-f-]{36}$/);
  await expect(status(page)).toHaveText("Đã xuất bản");
  const content = page.getByRole("region", { name: "Nội dung" });
  await expect(content.locator(".katex")).toBeVisible();
  await expect(content.getByRole("listitem").filter({ hasText: "0,5" })).toContainText("Đúng");
  await expect(page.getByText("ôn tập, phân số")).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.getByRole("link", { name: "Xem như học sinh" }).click();
  await expect(page.getByRole("link", { name: "Xem kèm đáp án" })).toBeVisible();
  await expect(content.getByText("Đúng", { exact: true })).toHaveCount(0);

  // A revision is a draft beside the published version.
  await page.getByRole("link", { name: "Sửa", exact: true }).click();
  await editor(page, "Lựa chọn B").click();
  await page.keyboard.press("End");
  await page.keyboard.type("5");
  await save(page);
  await expect(page.getByText("Phiên bản 1 vẫn đang được dùng.")).toBeVisible();
  await expect(content.getByText("0,25")).toBeVisible();
  await page.getByRole("link", { name: "Phiên bản 1" }).click();
  await expect(page.getByText("Bạn đang xem phiên bản 1")).toBeVisible();
  await expect(content.getByText("0,25")).toHaveCount(0);
  await page.getByRole("link", { name: "Xem bản mới nhất" }).click();
  await publish(page);
  await expect(page.getByText("vẫn đang được dùng")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Phiên bản/ })).toHaveCount(2);
});

test("each type of question can be written and read back", async ({ page, isMobile }) => {
  await register(page, "Phụ huynh", "Lan");
  const content = page.getByRole("region", { name: "Nội dung" });

  await startQuestion(page, "Điền vào chỗ trống");
  await editor(page, "Đề bài").click();
  await page.keyboard.type("Thủ đô là ");
  await page.getByRole("button", { name: "Chỗ trống" }).first().click();
  await page.getByLabel("Đáp án cho chỗ trống 1").fill("Hà Nội\nHN");
  await save(page);
  await expect(content.getByText("Hà Nội / HN")).toBeVisible();

  await startQuestion(page, "Đáp án là số");
  await editor(page, "Đề bài").fill("Chu vi?");
  await page.getByLabel("Đáp án đúng").fill("sáu");
  await page.getByLabel("Sai số cho phép").fill("0,01");
  await expect(page.getByText("Hãy nhập một số")).toBeVisible();
  await page.getByLabel("Đáp án đúng").fill("6,28");
  await page.getByLabel("Đơn vị").fill("cm");
  await save(page);
  await expect(content.getByText("6,28 cm (± 0,01)")).toBeVisible();

  await startQuestion(page, "Sắp xếp thứ tự");
  await editor(page, "Đề bài").fill("Xếp từ bé đến lớn");
  for (const [index, text] of ["hai", "một", "ba"].entries()) {
    await editor(page, `Mục ${index + 1}`).fill(text);
  }
  await page.getByRole("button", { name: "Chuyển mục 2 lên" }).click();
  await save(page);
  await expect(content.getByRole("listitem")).toHaveText([/1\.\s*một/, /2\.\s*hai/, /3\.\s*ba/]);

  await startQuestion(page, "Ghép cặp");
  await editor(page, "Đề bài").fill("Nối");
  for (const [index, [left, right]] of [
    ["mèo", "cat"],
    ["chó", "dog"],
    ["chim", "bird"],
  ].entries()) {
    await editor(page, `Mục bên trái ${index + 1}`).fill(left!);
    await editor(page, `Mục bên phải ${index + 1}`).fill(right!);
  }
  await expectNoSidewaysScroll(page);
  await save(page);
  await expect(content.getByRole("listitem")).toHaveText([/mèo.*cat/, /chó.*dog/, /chim.*bird/]);

  await startQuestion(page, "Đọc hiểu");
  await editor(page, "Đoạn văn").fill("Lan has a cat.");
  await page.getByLabel("Loại câu hỏi mới").selectOption("Đúng / Sai");
  await page.getByRole("button", { name: "Thêm câu hỏi" }).click();
  await page.getByLabel("Loại câu hỏi mới").selectOption("Trả lời ngắn");
  await page.getByRole("button", { name: "Thêm câu hỏi" }).click();
  const first = page.getByRole("region", { name: "Câu 1" });
  await first.getByRole("textbox", { name: "Đề bài" }).fill("Lan has a dog.");
  await first.getByLabel("Sai").check();
  await first.getByLabel("Điểm").fill("0,5");
  await page.getByRole("button", { name: "Lưu và xuất bản" }).click();
  await expect(page.getByText("Câu 2: Đề bài còn trống.")).toBeVisible();
  await page
    .getByRole("region", { name: "Câu 2" })
    .getByRole("textbox", { name: "Đề bài" })
    .fill("What does Lan have?");
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Lưu và xuất bản" }).click();
  await expect(status(page)).toHaveText("Đã xuất bản");
  await expect(page.getByText("1,5 điểm")).toBeVisible();

  await page.goto("/questions?q=LAN+HAS");
  await expect(page.getByText("1 câu hỏi", { exact: true })).toBeVisible();
  await page.getByLabel("Tìm trong nội dung").fill("");
  // A phone shows the other filters on request.
  if (isMobile) await page.getByRole("button", { name: "Bộ lọc" }).click();
  await page.getByLabel("Loại câu hỏi").selectOption("Ghép cặp");
  await page.getByRole("button", { name: "Lọc", exact: true }).click();
  await expect(page.getByText("1 câu hỏi", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Bỏ lọc" }).click();
  await expect(page.getByText("5 câu hỏi", { exact: true })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("a picture in a question is shown to its owner only", async ({ page, browser }) => {
  await register(page, "Phụ huynh", "Cô Hoa");
  await startQuestion(page, "Tự luận");
  await editor(page, "Đề bài").fill("Mô tả hình này.");
  await page.getByRole("button", { name: "Hình ảnh" }).first().click();
  await page.getByLabel("Chọn hình").setInputFiles({
    name: "hinh.png",
    mimeType: "image/png",
    buffer: Buffer.from("not a picture"),
  });
  await page.getByRole("button", { name: "Chèn hình" }).click();
  await expect(page.getByText("Không tải được hình.")).toBeVisible();
  await page
    .getByLabel("Chọn hình")
    .setInputFiles({ name: "hinh.png", mimeType: "image/png", buffer: png() });
  await page.getByLabel("Mô tả hình").fill("Một hình vuông");
  await page.getByRole("button", { name: "Chèn hình" }).click();
  await expect(editor(page, "Đề bài").getByRole("img", { name: "Một hình vuông" })).toBeVisible();
  await save(page);

  const image = page
    .getByRole("region", { name: "Nội dung" })
    .getByRole("img", { name: "Một hình vuông" });
  await expect(image).toHaveJSProperty("naturalWidth", 40);
  const address = await image.evaluate((element: HTMLImageElement) => element.src);

  const context = await browser.newContext();
  const other = await context.newPage();
  expect((await other.request.get(address)).status()).toBe(404);
  await register(other, "Phụ huynh", "Thầy Tuấn");
  expect((await other.request.get(address)).status()).toBe(404);
  const upload = { "content-type": "application/octet-stream" };
  const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
  const refused = await other.request.post("/api/v1/question-assets", {
    headers: upload,
    data: svg,
  });
  expect(refused.status()).toBe(422);
  await other.goto(page.url());
  await expect(other.getByText("Không tìm thấy trang")).toBeVisible();
  await context.close();
});

test("a bilingual question is laid out in the editor and read in one language", async ({
  page,
}) => {
  await register(page, "Phụ huynh", "Cô Lan");
  await startQuestion(page, "Tự luận");
  const prompt = editor(page, "Đề bài");
  const english = "How many sides does a square have?";
  const vietnamese = "Hình vuông có bao nhiêu cạnh?";
  // Two lines that belong together, as a document that was broken into lines leaves them.
  await prompt.fill("How many sides");
  await prompt.press("Enter");
  await prompt.pressSequentially("does a square have?");
  await prompt.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Nối dòng bị ngắt" }).click();
  await expect(prompt.locator("p")).toHaveText([english]);
  await prompt.press("ControlOrMeta+ArrowDown");
  await prompt.press("End");
  await prompt.press("Enter");
  await prompt.pressSequentially(vietnamese);
  await page.getByRole("button", { name: "Canh giữa" }).click();

  await page.getByRole("button", { name: "Hình ảnh" }).first().click();
  await page
    .getByLabel("Chọn hình")
    .setInputFiles({ name: "hinh.png", mimeType: "image/png", buffer: png() });
  await page.getByLabel("Mô tả hình", { exact: true }).fill("Một hình vuông");
  await page.getByRole("button", { name: "Chèn hình" }).click();
  const picture = prompt.getByRole("img", { name: "Một hình vuông" });
  await picture.click();
  await page.getByRole("button", { name: "Canh giữa" }).click();
  await page.getByRole("combobox", { name: "Độ rộng hình" }).selectOption("50");
  await expect(picture).toHaveAttribute("data-align", "center");
  await expect(picture).toHaveAttribute("data-width", "50");
  await expectNoSidewaysScroll(page);
  await save(page);

  const content = page.getByRole("region", { name: "Nội dung" });
  await expect(content.getByRole("img", { name: "Một hình vuông" })).toHaveAttribute(
    "data-width",
    "50",
  );
  await expect(content.getByText(vietnamese)).toHaveCSS("text-align", "center");
  await expect(content.getByRole("button", { name: "Song ngữ" })).toBeVisible();
  await content.getByRole("button", { name: "English" }).click();
  await expect(content.getByText(english)).toBeVisible();
  await expect(content.getByText(vietnamese)).toBeHidden();
  // The choice stays on this device.
  await page.reload();
  await expect(content.getByText(vietnamese)).toBeHidden();
  await content.getByRole("button", { name: "Tiếng Việt" }).click();
  await expect(content.getByText(vietnamese)).toBeVisible();
  await expect(content.getByText(english)).toBeHidden();
  await expectNoSidewaysScroll(page);
});

test("questions come from a spreadsheet as drafts, after their mistakes are fixed", async ({
  page,
}) => {
  await register(page, "Phụ huynh", "Cô Hoa");
  await page.goto("/questions/import");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tải bảng mẫu" }).click();
  const template = await (await download).path();
  const table = page.getByLabel("Dán bảng vào đây");

  await table.fill("Loại\tCâu hỏi\tA\tB\tĐáp án\nMột lựa chọn\tx\t1\t2\tC");
  await expect(page.getByText("Dòng 2: Đáp án không đúng cách ghi")).toBeVisible();
  await page.getByLabel("Hoặc chọn tệp CSV").setInputFiles(template);
  await expect(page.getByText("9 câu hỏi sẵn sàng để nhập.")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByLabel("Môn học").selectOption("Toán");
  await page.getByRole("button", { name: "Nhập 9 câu hỏi" }).click();
  await expect(page).toHaveURL("/questions?status=draft");
  await expect(page.getByText("9 câu hỏi", { exact: true })).toBeVisible();
});

test("a parent builds a curriculum and uses it", async ({ page }) => {
  await register(page, "Phụ huynh", "Cô Hoa");
  await page.goto("/curriculum");
  await page.getByLabel("Lớp", { exact: true }).selectOption("Lớp 3");
  await expect(page).toHaveURL(/grade=/);
  await page.getByLabel("Tên chương trình mới").fill("Sách mới");
  await page.getByRole("button", { name: "Thêm chương trình" }).click();
  const card = page.getByRole("region", { name: "Sách mới" });
  await card.getByLabel("Tên chủ đề mới").fill("Bảng nhân");
  await card.getByRole("button", { name: "Thêm chủ đề", exact: true }).click();
  await card.getByText("Thêm chủ đề con").first().click();
  await card.getByLabel("Chủ đề con mới của Bảng nhân").fill("Nhân 7");
  await card.getByRole("button", { name: "Thêm chủ đề con" }).click();
  await expect(card.getByText("Nhân 7", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Đổi tên: Nhân 7" }).click();
  await card.getByLabel("Tên mới").fill("Nhân 8");
  await card.getByRole("button", { name: "Đổi tên", exact: true }).click();
  await expect(card.getByText("Nhân 8", { exact: true })).toBeVisible();
  await expectNoSidewaysScroll(page);

  const [subject = ""] = await page
    .getByLabel("Môn học", { exact: true })
    .locator("option:checked")
    .allTextContents();
  await startQuestion(page, "Đúng / Sai");
  await page.getByLabel("Môn học", { exact: true }).selectOption(subject);
  await page.getByLabel("Lớp", { exact: true }).selectOption("Lớp 3");
  await page.getByLabel("Chương trình", { exact: true }).selectOption("Sách mới");
  await page.getByLabel("Chủ đề", { exact: true }).selectOption("Bảng nhân");
  await page.getByLabel("Chủ đề con", { exact: true }).selectOption("Nhân 8");
  await save(page);
  await expect(page.getByText("Bảng nhân · Nhân 8")).toBeVisible();

  await page.goto("/curriculum");
  await page.getByLabel("Lớp", { exact: true }).selectOption("Lớp 3");
  await expect(page).toHaveURL(/grade=/);
  await card.getByRole("button", { name: "Xóa", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(page.getByText("Không xóa được vì đang có câu hỏi")).toBeVisible();
});

test("a student has no question bank", async ({ page }) => {
  await register(page, "Học sinh", "Minh");
  await expect(page.getByRole("link", { name: "Câu hỏi", exact: true })).toHaveCount(0);
  for (const path of ["/questions", "/questions/new", "/questions/import", "/curriculum"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/learn/);
  }
});
