import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/data/EmptyState";

export default function NotFoundPage() {
  return (
    <EmptyState
      className="py-24"
      title="Page not found"
      description="The page you were looking for doesn't exist or was moved."
      action={
        <Button asChild variant="outline">
          <Link to="/">Back to dashboard</Link>
        </Button>
      }
    />
  );
}
