import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/data/EmptyState";
import { t } from "@/lib/i18n";

export default function NotFoundPage() {
  return (
    <EmptyState
      className="py-24"
      title={t("Page not found")}
      description={t("The page you were looking for doesn't exist or was moved.")}
      action={
        <Button asChild variant="outline">
          <Link to="/">{t("Back to dashboard")}</Link>
        </Button>
      }
    />
  );
}
