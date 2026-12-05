import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  /** Small tracked label above the title, e.g. "Customers · Local". */
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Right-aligned buttons. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions, className, children }: PageHeaderProps) {
  return (
    <header className={cn("mb-5 border-b border-border pb-4", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
          <h1 className="display text-[28px] font-medium leading-tight text-foreground sm:text-[32px]">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** Numbered editorial section heading: "01 — Title". */
export function SectionHeading({ index, title, action, className }: { index?: string; title: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-baseline justify-between gap-3 border-b border-border pb-1.5", className)}>
      <h2 className="flex items-baseline gap-2 text-[13px] font-semibold text-foreground">
        {index && <span className="display text-[13px] italic text-cherry">{index}</span>}
        {title}
      </h2>
      {action}
    </div>
  );
}
