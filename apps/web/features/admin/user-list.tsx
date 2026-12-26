"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { usePendingAction } from "@/components/use-pending-action";
import type { Account } from "@/lib/admin-accounts";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { deleteUserAction, setAccountLockedAction } from "./actions";

export type UserRow = Omit<Account, "createdAt"> & { createdOn: string };

type Change = { id: string; name: string; locked: boolean };

/** One table, which a narrow screen shows as one card for each account. */
export function UserList({ rows }: { rows: UserRow[] }) {
  const { admin, form, roles } = getMessages();
  const [change, setChange] = useState<Change>();
  const [error, setError] = useState<string>();
  const { pending, isRunning, start } = usePendingAction();

  const setLocked = (next: Change, offerUndo: boolean) =>
    start(offerUndo ? next.id : "undo", async () => {
      const result = await setAccountLockedAction(next.id, next.locked).catch(
        () => ({ ok: false, error: form.failed }) as const,
      );
      setError(result.ok ? undefined : result.error);
      setChange(result.ok && offerUndo ? next : undefined);
    });

  const cell = "px-4 py-3 align-middle max-md:block max-md:py-1";

  return (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      {change && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-x-4 rounded-md bg-foreground px-4 py-1.5 text-card"
        >
          <span className="wrap-anywhere">
            {change.locked ? admin.locked(change.name) : admin.unlocked(change.name)}
          </span>
          <button
            type="button"
            className="min-h-11 px-3 font-bold underline underline-offset-4 disabled:opacity-50"
            disabled={pending}
            aria-busy={isRunning("undo")}
            onClick={() => setLocked({ ...change, locked: !change.locked }, false)}
          >
            {isRunning("undo") && <Spinner className="mr-2 inline align-text-bottom" />}
            {admin.undo}
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="rounded-md border bg-card px-6 py-12 text-center font-semibold">
          {admin.none}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border bg-card">
          <table className="w-full text-left max-md:block">
            <thead className="text-[0.95rem] text-muted-foreground max-md:sr-only">
              <tr className="border-b border-line">
                <th scope="col" className="px-4 py-3 font-semibold">
                  {admin.columns.user}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {admin.columns.role}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {admin.columns.createdOn}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {admin.columns.status}
                </th>
                <th scope="col" className="px-4 py-3 font-semibold">
                  {admin.columns.actions}
                </th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-line last:border-0 max-md:block max-md:py-2"
                >
                  <th scope="row" className={cn(cell, "font-semibold wrap-anywhere")}>
                    <div>{row.name}</div>
                    <div className="text-[0.95rem] font-normal text-muted-foreground">
                      {row.email}
                    </div>
                    {row.children > 0 && (
                      <div className="text-[0.95rem] font-normal text-muted-foreground">
                        {admin.children(row.children)}
                      </div>
                    )}
                  </th>
                  <td className={cell}>
                    {row.isStudent ? roles.student : roles.parent}
                    {row.isAdmin && (
                      <span className="ml-2 inline-block rounded-sm bg-accent px-2 py-0.5 text-[0.95rem] font-semibold text-accent-foreground">
                        {admin.badge}
                      </span>
                    )}
                  </td>
                  <td className={cell}>
                    <span className="text-muted-foreground md:hidden">
                      {admin.columns.createdOn}{" "}
                    </span>
                    {row.createdOn}
                  </td>
                  <td className={cell}>
                    <Status row={row} />
                  </td>
                  <td className={cell}>
                    {!row.isAdmin && (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-w-26 whitespace-nowrap"
                          aria-label={
                            row.isLocked ? admin.unlockName(row.name) : admin.lockName(row.name)
                          }
                          disabled={pending}
                          pending={isRunning(row.id)}
                          onClick={() =>
                            setLocked({ id: row.id, name: row.name, locked: !row.isLocked }, true)
                          }
                        >
                          {row.isLocked ? admin.unlock : admin.lock}
                        </Button>
                        <DeleteUser row={row} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Status({ row }: { row: UserRow }) {
  const { admin } = getMessages();
  const badge = "inline-block rounded-sm px-2.5 py-1 text-[0.95rem] font-semibold";
  if (row.isLocked) return <span className="font-semibold text-destructive">{admin.isLocked}</span>;
  if (!row.isConfirmed) {
    return (
      <span className={cn(badge, "bg-warning text-warning-foreground")}>{admin.unconfirmed}</span>
    );
  }
  return <span>{admin.active}</span>;
}

/** Deleting cannot be undone, so the administrator types the account's address first. */
function DeleteUser({ row }: { row: UserRow }) {
  const { admin } = getMessages();
  const [email, setEmail] = useState("");

  return (
    <div className="ml-auto flex">
      <ConfirmAction
        label={admin.deleteName(row.name)}
        confirmLabel={admin.delete}
        title={admin.deleteTitle(row.name)}
        hint={admin.deleteHint}
        action={() => deleteUserAction(row.id, email)}
        trigger={{ icon: <Trash2 aria-hidden className="size-5" /> }}
      >
        <FormField label={admin.typeEmail(row.email)}>
          {(control) => (
            <Input
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              {...control}
            />
          )}
        </FormField>
      </ConfirmAction>
    </div>
  );
}
