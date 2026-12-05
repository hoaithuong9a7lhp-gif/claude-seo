import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, type, ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex h-8 w-full min-w-0 rounded-md border border-input bg-surface px-2.5 text-[13px] text-foreground placeholder:text-subtle",
      "focus-visible:border-cherry focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cherry/15 disabled:cursor-not-allowed disabled:opacity-60",
      "file:mr-3 file:border-0 file:bg-transparent file:text-[13px] file:font-medium",
      "aria-[invalid=true]:border-danger",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";
