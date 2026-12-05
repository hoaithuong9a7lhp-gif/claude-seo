import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: "!rounded-md !border !border-border-strong !bg-surface !text-foreground !shadow-pop !font-sans",
          title: "!text-[13px] !font-semibold",
          description: "!text-xs !text-muted-foreground whitespace-pre-line",
          error: "!border-l-4 !border-l-danger",
          success: "!border-l-4 !border-l-olive",
        },
      }}
    />
  );
}
