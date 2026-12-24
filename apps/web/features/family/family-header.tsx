import { Tabs } from "@/components/tabs";
import { getMessages } from "@/lib/i18n";

/** A parent's children: how they did, and who belongs to the family. */
export function FamilyHeader() {
  const { family: text, results } = getMessages();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-extrabold">{text.title}</h1>
      <Tabs
        label={text.title}
        tabs={[
          { href: "/family", label: results.ofChildren.title, exact: true },
          { href: "/family/members", label: text.members },
        ]}
      />
    </div>
  );
}
