import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "@/lib/i18n";
import { CollaborationsTab } from "./CollaborationsTab";
import { CreatorFormDialog } from "./CreatorFormDialog";
import { CreatorSheet } from "./CreatorSheet";
import { CreatorsTab } from "./CreatorsTab";
import type { Creator } from "./types";

export default function CreatorsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") === "collaborations" ? "collaborations" : "creators";
  const selectedId = searchParams.get("id");
  const [editing, setEditing] = useState<Creator | null | undefined>(undefined);

  const setSelected = (id: string | null) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("id", id);
        else next.delete("id");
        return next;
      },
      { replace: true },
    );

  // Filters differ per tab (creator vs collaboration statuses), so switching tabs starts clean.
  const onTabChange = (v: string) => setSearchParams(v === "collaborations" ? { tab: v } : {}, { replace: true });

  return (
    <>
      <PageHeader
        eyebrow={t("Customers")}
        title={t("Creators")}
        description={t("Real local creators, reviewed on merit, with separately agreed collaborations and a manual verification window. Follower counts are self-reported or checked by hand; nothing is scraped.")}
      />
      <Tabs value={tab} onValueChange={onTabChange}>
        <TabsList className="mb-1">
          <TabsTrigger value="creators">{t("Creators")}</TabsTrigger>
          <TabsTrigger value="collaborations">{t("Collaborations")}</TabsTrigger>
        </TabsList>
        <TabsContent value="creators">
          <CreatorsTab selectedId={selectedId} onSelect={setSelected} onAdd={() => setEditing(null)} />
        </TabsContent>
        <TabsContent value="collaborations">
          <CollaborationsTab onOpenCreator={setSelected} />
        </TabsContent>
      </Tabs>

      <CreatorSheet creatorId={selectedId} onOpenChange={(o) => !o && setSelected(null)} onEdit={(c) => setEditing(c)} />
      <CreatorFormDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} creator={editing ?? null} />
    </>
  );
}
