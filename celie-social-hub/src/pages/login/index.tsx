import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { FullScreenLoader, useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { LanguageToggle } from "@/components/layout/LanguageSwitch";

/** Only same-app relative paths are allowed as a post-login destination. */
function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) return "/";
  return next;
}

export default function LoginPage() {
  const { me, loading, login } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const next = safeNext(params.get("next"));

  if (loading) return <FullScreenLoader />;
  if (me) return <Navigate to={me.user.must_change_password ? "/change-password" : next} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(email.trim(), password);
      navigate(result.user.must_change_password ? "/change-password" : next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.code === "csrf_rejected" ? t("The request was blocked. Reload the page and try again.") : err.message);
      } else {
        setError(t("Could not reach the server. Check your connection and try again."));
      }
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-espresso px-12 py-12 text-cream lg:flex">
        <div className="flex items-center justify-between border-b border-cream/20 pb-4">
          <span className="eyebrow text-cream/70">Celie Nail Studio</span>
          <span className="eyebrow text-cream/70">{t("Tân Phú · Saigon")}</span>
        </div>
        <div className="max-w-md">
          <p className="eyebrow text-ochre">{t("The studio desk")}</p>
          <h1 className="display mt-4 text-[56px] leading-[0.95] italic">
            Celie
            <span className="block not-italic text-cream/90">Social Hub</span>
          </h1>
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-cream/75">
            {t("Plan the week's posts, answer every message by hand, and look after the neighbourhood — one desk for the whole studio.")}
          </p>
        </div>
        <ul className="grid grid-cols-3 gap-6 border-t border-cream/20 pt-5 text-[12px] leading-snug text-cream/70">
          <li>
            <span className="display block text-lg text-cream">01</span>
            {t("Human approval before anything is published")}
          </li>
          <li>
            <span className="display block text-lg text-cream">02</span>
            {t("Official APIs only — no passwords or cookies stored")}
          </li>
          <li>
            <span className="display block text-lg text-cream">03</span>
            {t("Consent first for every customer record")}
          </li>
        </ul>
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <span className="display text-4xl italic text-cherry">Celie</span>
            <span className="eyebrow ml-2">Social Hub</span>
          </div>
          <p className="eyebrow">{t("Staff sign-in")}</p>
          <h2 className="display mt-2 text-3xl text-foreground">{t("Welcome back")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{t("Use the account your studio administrator created for you.")}</p>

          <form className="mt-8 space-y-5" onSubmit={onSubmit} noValidate>
            {error && (
              <div role="alert" className="flex gap-2 rounded-md border border-danger/30 bg-danger-50 px-3 py-2.5 text-sm text-danger">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">{t("Email")}</Label>
              <Input id="email" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t("Password")}</Label>
              <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <Button type="submit" className="w-full" size="lg" loading={submitting} disabled={!email || !password}>
              {t("Sign in")}
            </Button>
          </form>
          <p className="mt-8 border-t border-border pt-4 text-xs leading-relaxed text-subtle">
            {t("Forgot your password? Ask an owner or manager to reset it from Users & roles. Accounts lock for 15 minutes after 5 failed attempts.")}
          </p>
          <LanguageToggle className="mt-4" />
        </div>
      </main>
    </div>
  );
}
