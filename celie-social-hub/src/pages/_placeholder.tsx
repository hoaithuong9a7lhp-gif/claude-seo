import { Hammer } from "lucide-react";
import { PageHeader } from "@/components/data/PageHeader";
import { EmptyState } from "@/components/data/EmptyState";

/** Temporary page body for modules whose UI is still being built. */
export function ModulePlaceholder({ eyebrow, title, description }: { eyebrow: string; title: string; description?: string }) {
  return (
    <>
      <PageHeader eyebrow={eyebrow} title={title} description={description} />
      <EmptyState icon={<Hammer />} title="This module's screen is being built" description="The API is available; the interface will appear here." />
    </>
  );
}
