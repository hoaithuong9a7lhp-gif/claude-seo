import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-20 w-full rounded-md border border-input bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-foreground placeholder:text-subtle",
      "focus-visible:border-cherry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cherry/15 disabled:cursor-not-allowed disabled:opacity-60",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";
