import { normalizeForSearch } from "@studyflow/question-schema";
import { z } from "zod";

export const PAGE_SIZE = 20;

export const accountTabs = ["all", "parent", "student", "unconfirmed", "locked"] as const;
export type AccountTab = (typeof accountTabs)[number];

export type Account = {
  id: string;
  name: string;
  email: string;
  isStudent: boolean;
  isAdmin: boolean;
  isConfirmed: boolean;
  isLocked: boolean;
  createdAt: Date;
  /** Child profiles in this person's families, other than their own. */
  children: number;
};

/** The address of the page. Anything unusable falls back to the first page of everyone. */
export const accountFiltersSchema = z.object({
  tab: z.enum(accountTabs).catch("all"),
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).catch(1),
});
export type AccountFilters = z.infer<typeof accountFiltersSchema>;

const inTab: Record<AccountTab, (account: Account) => boolean> = {
  all: () => true,
  parent: (account) => !account.isStudent,
  student: (account) => account.isStudent,
  unconfirmed: (account) => !account.isConfirmed,
  locked: (account) => account.isLocked,
};

/**
 * One page of the accounts that match, and how many each tab holds. Done here rather than in SQL:
 * the search ignores Vietnamese accents, and a family application has few accounts.
 */
export function selectAccounts(accounts: Account[], { tab, q, page }: AccountFilters) {
  const counts = Object.fromEntries(
    accountTabs.map((name) => [name, accounts.filter(inTab[name]).length]),
  ) as Record<AccountTab, number>;
  const wanted = normalizeForSearch(q);
  const matches = accounts.filter(
    (account) =>
      inTab[tab](account) &&
      normalizeForSearch(`${account.name} ${account.email}`).includes(wanted),
  );
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  return {
    rows: matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    counts,
    page: current,
    pages,
  };
}
