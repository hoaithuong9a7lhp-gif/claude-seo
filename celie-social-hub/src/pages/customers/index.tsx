import { ModulePlaceholder } from "../_placeholder";

export default function CustomersPage({ customerType }: { customerType: "local" | "international" }) {
  return (
    <ModulePlaceholder
      eyebrow="Customers"
      title={customerType === "local" ? "Local CRM" : "International CRM"}
      description="Consent-first customer records with segmentation, deduplication and export."
    />
  );
}
