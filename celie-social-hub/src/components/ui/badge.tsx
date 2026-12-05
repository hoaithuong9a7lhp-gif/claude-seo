import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-px text-[11px] font-medium leading-4 [&_svg]:size-3",
  {
    variants: {
      tone: {
        neutral: "border-border-strong bg-surface text-foreground",
        info: "border-info/25 bg-info-50 text-info",
        success: "border-success/25 bg-success-50 text-success",
        warning: "border-warning/25 bg-warning-50 text-warning",
        danger: "border-danger/25 bg-danger-50 text-danger",
        muted: "border-border bg-muted text-muted-foreground",
        brand: "border-cherry bg-cherry text-primary-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
