import type { Metadata } from "next";
import { ConfirmAction } from "@/components/confirm-action";
import { InviteLink } from "@/features/invitations/invite-link";
import { OpenInvitations } from "@/features/invitations/open-invitations";
import {
  deleteGroupAction,
  endTeachingAction,
  removeFromGroupAction,
} from "@/features/teaching/actions";
import { AddToGroup } from "@/features/teaching/add-to-group";
import { GroupForm } from "@/features/teaching/group-form";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listOpenInvitations } from "@/services/invitations";
import { getTeaching } from "@/services/teaching";

const { students: studentText, teaching: text } = getMessages();

export const metadata: Metadata = { title: text.title };

export default async function TeachingPage() {
  const { claims } = await requireAdult();
  const db = getDatabase();
  const [{ students, groups }, invitations] = await Promise.all([
    getTeaching(db, claims),
    listOpenInvitations(db, claims),
  ]);
  return (
    <>
      <h1 className="text-2xl font-semibold">{text.title}</h1>

      <section aria-labelledby="students" className="flex max-w-2xl flex-col gap-4">
        <h2 id="students" className="text-lg font-semibold">
          {text.students}
        </h2>
        {students.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-card p-6">
            <p className="font-medium">{text.noStudents}</p>
            <p className="mt-1 text-muted-foreground">{text.noStudentsHint}</p>
          </div>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {students.map(({ id, displayName, gradeLevel }) => (
              <li
                key={id}
                aria-label={displayName}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2"
              >
                <span className="wrap-anywhere">
                  {displayName}
                  <span className="text-sm text-muted-foreground">
                    {" · "}
                    {gradeLevel ? studentText.grade(gradeLevel) : studentText.noGrade}
                  </span>
                </span>
                <ConfirmAction
                  size="sm"
                  label={text.end}
                  title={text.endTitle(displayName)}
                  hint={text.endHint}
                  action={endTeachingAction.bind(null, claims.sub, id)}
                />
              </li>
            ))}
          </ul>
        )}
        <InviteLink
          label={text.invite}
          hint={text.inviteHint}
          target={{ kind: "teacher", groupId: null }}
        />
        <OpenInvitations invitations={invitations.filter(({ kind }) => kind === "teacher")} />
      </section>

      <section aria-labelledby="groups" className="flex max-w-2xl flex-col gap-4">
        <h2 id="groups" className="text-lg font-semibold">
          {text.groups}
        </h2>
        {groups.map((group) => {
          const isMember = ({ id }: { id: string }) => group.studentIds.includes(id);
          const members = students.filter(isMember);
          const others = students.filter((student) => !isMember(student));
          return (
            <section
              key={group.id}
              aria-label={group.name}
              className="flex flex-col gap-4 rounded-lg border bg-card p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold wrap-anywhere">{group.name}</h3>
                <ConfirmAction
                  size="sm"
                  label={text.deleteGroup}
                  title={text.deleteGroupTitle(group.name)}
                  hint={text.deleteGroupHint}
                  action={deleteGroupAction.bind(null, group.id)}
                />
              </div>
              {members.length === 0 ? (
                <p className="text-muted-foreground">{text.emptyGroup}</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {members.map(({ id, displayName }) => (
                    <li
                      key={id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2"
                    >
                      <span className="wrap-anywhere">{displayName}</span>
                      <ConfirmAction
                        size="sm"
                        label={text.removeFromGroup}
                        title={text.removeFromGroupTitle(displayName)}
                        hint={text.removeFromGroupHint}
                        action={removeFromGroupAction.bind(null, group.id, id)}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {others.length > 0 && <AddToGroup groupId={group.id} students={others} />}
              <InviteLink
                label={text.inviteToGroup}
                hint={text.inviteHint}
                target={{ kind: "teacher", groupId: group.id }}
              />
            </section>
          );
        })}
        <GroupForm />
      </section>
    </>
  );
}
