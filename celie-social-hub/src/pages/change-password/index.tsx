import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, Check, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";

/** Mirrors the server policy (length over complexity); the server remains the authority. */
function checks(pw: string, context: string[]) {
  const lower = pw.toLowerCase();
  return [
    { label: t("At least 12 characters"), ok: pw.length >= 12 },
    { label: t("Not a single repeated character"), ok: pw.length > 0 && !/^(.)\1+$/.test(pw) },
    { label: t("Does not contain your name or email"), ok: pw.length > 0 && !context.some((c) => c.length >= 4 && lower.includes(c.toLowerCase())) },
  ];
}

export default function ChangePasswordPage() {
  const { me, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const forced = !!me?.user.must_change_password;
  const context = me ? [me.user.email.split("@")[0], me.user.display_name] : [];
  const rules = checks(next, context);
  const mismatch = confirm.length > 0 && confirm !== next;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErrors([]);
    if (next !== confirm) {
      setErrors([t("The new passwords do not match.")]);
      return;
    }
    setSubmitting(true);
    try {
      await apiPost("/auth/change-password", { current_password: current, new_password: next });
      await refresh();
      notifySuccess(t("Password changed"), t("Other sessions for your account were signed out."));
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setErrors([err.message, ...err.detailLines]);
      else setErrors([t("Could not reach the server.")]);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md">
        <span className="display text-3xl italic text-cherry">Celie</span>
        <p className="eyebrow mt-8">{forced ? t("One more step") : t("Account security")}</p>
        <h1 className="display mt-2 text-3xl">{forced ? t("Set your own password") : t("Change password")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {forced
            ? t("Your account was created with a temporary password. Choose a new one to continue.")
            : t("Changing your password signs out your other sessions.")}
        </p>

        <form className="mt-8 space-y-5" onSubmit={onSubmit} noValidate>
          {errors.length > 0 && (
            <div role="alert" className="flex gap-2 rounded-md border border-danger/30 bg-danger-50 px-3 py-2.5 text-sm text-danger">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <ul className="space-y-0.5">
                {errors.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="current">{forced ? t("Temporary password") : t("Current password")}</Label>
            <Input id="current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new">{t("New password")}</Label>
            <Input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            <ul className="mt-2 space-y-1 text-xs">
              {rules.map((r) => (
                <li key={r.label} className={cn("flex items-center gap-1.5", r.ok ? "text-success" : "text-subtle")}>
                  {r.ok ? <Check className="size-3.5" /> : <Circle className="size-3" />}
                  {r.label}
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm">{t("Confirm new password")}</Label>
            <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch} />
            {mismatch && <p className="text-xs text-danger">{t("Passwords do not match.")}</p>}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Button type="submit" loading={submitting} disabled={!current || !next || !confirm || mismatch || rules.some((r) => !r.ok)}>
              {t("Save new password")}
            </Button>
            {forced ? (
              <Button type="button" variant="ghost" onClick={() => void logout().then(() => navigate("/login", { replace: true }))}>
                {t("Sign out")}
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => navigate(-1)}>
                {t("Cancel")}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
