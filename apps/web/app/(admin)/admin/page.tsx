import type { Metadata } from "next";
import Form from "next/form";
import { FormButton } from "@/components/form-button";
import Link from "@/components/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RegistrationSwitch } from "@/features/admin/registration-switch";
import { UserList } from "@/features/admin/user-list";
import {
  accountFiltersSchema,
  accountTabs,
  selectAccounts,
  type AccountFilters,
} from "@/lib/admin-accounts";
import { requireAdmin } from "@/lib/auth/current-user";
import { formatDate } from "@/lib/dates";
import { getDatabase } from "@/lib/db";
import { getAdminEmails } from "@/lib/env/server";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { isRegistrationOpen, listAccounts } from "@/services/admin";

const { admin: text } = getMessages();

export const metadata: Metadata = { title: text.title };

function pageHref({ tab, q, page }: AccountFilters) {
  const query = new URLSearchParams();
  if (tab !== "all") query.set("tab", tab);
  if (q) query.set("q", q);
  if (page > 1) query.set("page", String(page));
  return query.size > 0 ? `/admin?${query}` : "/admin";
}

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  await requireAdmin();
  const filters = accountFiltersSchema.parse(await searchParams);
  const db = getDatabase();
  const [accounts, registrationOpen] = await Promise.all([
    listAccounts(db, getAdminEmails()),
    isRegistrationOpen(db),
  ]);
  const { rows, counts, page, pages } = selectAccounts(accounts, filters);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-extrabold">{text.title}</h1>
        <RegistrationSwitch open={registrationOpen} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={text.filterLabel} className="flex flex-wrap gap-2">
          {accountTabs.map((tab) => (
            <Link
              key={tab}
              href={pageHref({ ...filters, tab, page: 1 })}
              aria-current={tab === filters.tab ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center rounded-md border-[1.5px] bg-card px-4 font-semibold",
                "aria-[current]:border-foreground aria-[current]:bg-foreground aria-[current]:text-card",
              )}
            >
              {text.tabs[tab]} ({counts[tab]})
            </Link>
          ))}
        </nav>
        <Form action="/admin" role="search" className="flex w-full gap-2 sm:w-auto">
          {filters.tab !== "all" && <input type="hidden" name="tab" value={filters.tab} />}
          <Input
            // Starts again from the address when that changes.
            key={filters.q}
            type="search"
            name="q"
            defaultValue={filters.q}
            aria-label={text.searchLabel}
            placeholder={text.searchHint}
            className="h-11 sm:w-70"
          />
          <FormButton variant="outline" size="sm">
            {text.search}
          </FormButton>
        </Form>
      </div>

      <UserList
        rows={rows.map(({ createdAt, ...row }) => ({ ...row, createdOn: formatDate(createdAt) }))}
      />

      {pages > 1 && (
        <nav aria-label={text.pages} className="flex items-center justify-center gap-4">
          {page > 1 && (
            <Link
              href={pageHref({ ...filters, page: page - 1 })}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {text.previousPage}
            </Link>
          )}
          <span className="text-sm">{text.page(page, pages)}</span>
          {page < pages && (
            <Link
              href={pageHref({ ...filters, page: page + 1 })}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {text.nextPage}
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
