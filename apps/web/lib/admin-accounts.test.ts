import { describe, expect, it } from "vitest";
import { accountFiltersSchema, PAGE_SIZE, selectAccounts, type Account } from "./admin-accounts";

const account = (name: string, more: Partial<Account> = {}): Account => ({
  id: name,
  name,
  email: `${name.length}@example.com`,
  isStudent: false,
  isAdmin: false,
  isConfirmed: true,
  isLocked: false,
  createdAt: new Date(0),
  children: 0,
  ...more,
});

const accounts = [
  account("Đỗ Thị Hà"),
  account("Gia Bảo", { isStudent: true, isConfirmed: false }),
  account("Thử", { isLocked: true }),
];
const filters = (values: Record<string, string> = {}) => accountFiltersSchema.parse(values);

describe("selectAccounts", () => {
  it("counts every tab, whatever is shown", () => {
    expect(selectAccounts(accounts, filters({ tab: "locked" })).counts).toEqual({
      all: 3,
      parent: 2,
      student: 1,
      unconfirmed: 1,
      locked: 1,
    });
  });

  it("searches names and addresses without regard to accents", () => {
    const { rows } = selectAccounts(accounts, filters({ q: "do thi ha" }));
    expect(rows.map((row) => row.name)).toEqual(["Đỗ Thị Hà"]);
  });

  it("stays on a page that exists", () => {
    const many = Array.from({ length: PAGE_SIZE + 1 }, (_, index) => account(`Người ${index}`));
    expect(selectAccounts(many, filters({ page: "9" }))).toMatchObject({ page: 2, pages: 2 });
    expect(selectAccounts(many, filters({ page: "9" })).rows).toHaveLength(1);
  });

  it("falls back from an unusable address", () => {
    expect(filters({ tab: "owners", page: "-1" })).toEqual({ tab: "all", q: "", page: 1 });
  });
});
