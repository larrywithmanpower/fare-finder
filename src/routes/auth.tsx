import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Plane } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useT, type Translate } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Flight Price Notifier" },
      { name: "description", content: "Sign in to manage your fare alerts." },
      { property: "og:title", content: "Sign in — Flight Price Notifier" },
      { property: "og:description", content: "Sign in to manage your fare alerts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "forgot" | "reset";

/**
 * 把 Supabase 回傳的錯誤翻成使用者看得懂的話
 * 對照 supabase-js 的 AuthError：code 是機器用的錯誤碼、status 是 HTTP 狀態，
 * 連不上（斷網、服務停擺）時是 AuthRetryableFetchError 或瀏覽器的 TypeError
 */
function friendlyError(err: unknown, t: Translate): string {
  const e = (err ?? {}) as { code?: string; status?: number; name?: string; message?: string };
  const message = e.message ?? "";
  if (
    e.name === "AuthRetryableFetchError" ||
    e.name === "TypeError" ||
    /failed to fetch|network|load failed/i.test(message)
  ) {
    return t("auth.err.network");
  }
  if (e.code === "invalid_credentials" || /invalid login credentials/i.test(message)) {
    return t("auth.err.invalid");
  }
  if (e.code === "email_not_confirmed") return t("auth.err.unconfirmed");
  if (e.code === "user_already_exists" || /already registered/i.test(message)) {
    return t("auth.err.exists");
  }
  if (e.code === "weak_password") return t("auth.err.weak");
  if (e.code === "email_address_invalid" || e.code === "validation_failed") {
    return t("auth.err.email");
  }
  if (e.status === 429 || e.code?.startsWith("over_")) return t("auth.err.rate");
  if (e.code === "same_password") return t("auth.err.samePassword");
  return t("auth.err.generic");
}

function AuthPage() {
  const { t } = useT();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // 從重設密碼信點進來：網址帶 reset=1，Supabase 也會發 PASSWORD_RECOVERY，兩個都接
  useEffect(() => {
    // 連結過期或已用過：Supabase 會在網址 # 後面帶 error_code，改成請使用者重寄
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("error_code")) {
      setMode("forgot");
      setError(t("auth.err.linkExpired"));
      window.history.replaceState({}, "", window.location.pathname);
    } else if (new URLSearchParams(window.location.search).get("reset") === "1") {
      setMode("reset");
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("reset");
    });
    return () => subscription.unsubscribe();
    // 只在進頁時看一次網址
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        navigate({ to: "/dashboard" });
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        // 專案關掉了 Confirm email，註冊當下就會拿到 session，直接進 dashboard
        // 之後若把 Confirm email 開回來，signUp 不會給 session，才顯示收信提示
        if (data.session) {
          navigate({ to: "/dashboard" });
        } else {
          setNotice(t("auth.checkEmail"));
        }
      }
    } catch (err) {
      setError(friendlyError(err, t));
    } finally {
      setLoading(false);
    }
  }

  // 忘記密碼：寄重設連結。不管信箱有沒有註冊都回一樣的話，避免被拿來試探誰有帳號
  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth?reset=1`,
      });
      if (error) throw error;
      setNotice(t("auth.forgotSent"));
    } catch (err) {
      setError(friendlyError(err, t));
    } finally {
      setLoading(false);
    }
  }

  // 從信裡點回來後設定新密碼，成功就直接進 dashboard
  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      window.history.replaceState({}, "", window.location.pathname);
      navigate({ to: "/dashboard" });
    } catch (err) {
      setError(friendlyError(err, t));
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  // 忘記密碼、設定新密碼都放在登入那一側，面板維持在右邊
  const signin = mode !== "signup";

  const messages = (
    <>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm leading-relaxed text-destructive"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-primary/40 bg-accent px-3.5 py-2.5 text-sm leading-relaxed text-accent-foreground"
        >
          {notice}
        </p>
      )}
    </>
  );

  const labelClass = "block text-[11px] uppercase tracking-[0.16em] text-muted-foreground";
  const fieldClass =
    "w-full border-0 border-b border-input bg-transparent py-2.5 text-base outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:shadow-[0_1px_0_0_var(--color-primary)]";
  const submitClass =
    "mt-1 h-12 w-full rounded-xl bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-all hover:brightness-110 disabled:opacity-60 glow-primary";
  const linkClass =
    "border-b border-primary/50 py-1 font-semibold text-primary transition-colors hover:border-primary";

  // 忘記密碼：只填 Email，寄出重設連結
  function renderForgot(idPrefix: string) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <p className="mb-2.5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Reset password
          </p>
          <h1 className="font-display text-3xl tracking-tight sm:text-[34px]">
            {t("auth.forgotTitle")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t("auth.forgotSub")}
          </p>
        </div>
        <form onSubmit={handleForgot} className="flex flex-col gap-5">
          <div>
            <label htmlFor={`${idPrefix}-forgot-email`} className={labelClass}>
              Email
            </label>
            <input
              id={`${idPrefix}-forgot-email`}
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass}
            />
          </div>
          {messages}
          <button type="submit" disabled={loading} className={submitClass}>
            {loading ? "…" : t("auth.forgotCta")}
          </button>
        </form>
        <p className="text-sm text-muted-foreground">
          <button type="button" onClick={() => switchMode("signin")} className={linkClass}>
            {t("auth.backToSignin")}
          </button>
        </p>
      </div>
    );
  }

  // 從信裡點回來：設定新密碼
  function renderReset(idPrefix: string) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <p className="mb-2.5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Reset password
          </p>
          <h1 className="font-display text-3xl tracking-tight sm:text-[34px]">
            {t("auth.resetTitle")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("auth.resetSub")}</p>
        </div>
        <form onSubmit={handleReset} className="flex flex-col gap-5">
          <div>
            <label htmlFor={`${idPrefix}-new-password`} className={labelClass}>
              {t("auth.newPasswordLabel")}
            </label>
            <div className="relative">
              <input
                id={`${idPrefix}-new-password`}
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${fieldClass} pr-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={t(showPassword ? "auth.hidePw" : "auth.showPw")}
                aria-pressed={showPassword}
                className="absolute right-0 bottom-0 inline-flex h-11 w-11 items-center justify-end text-muted-foreground transition-colors hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t("auth.pwHint")}</p>
          </div>
          {messages}
          <button type="submit" disabled={loading} className={submitClass}>
            {loading ? "…" : t("auth.resetCta")}
          </button>
        </form>
      </div>
    );
  }

  // 登入那一側目前要顯示哪一種表單
  function renderLeft(idPrefix: string) {
    if (mode === "forgot") return renderForgot(idPrefix);
    if (mode === "reset") return renderReset(idPrefix);
    return renderForm("signin", idPrefix);
  }

  // 表單本體：電腦版兩個模式並排各放一份（切換時淡入淡出），手機版只放目前模式那份
  function renderForm(formMode: "signin" | "signup", idPrefix: string) {
    const isSignin = formMode === "signin";
    return (
      <div className="flex flex-col gap-6">
        <div>
          <p className="mb-2.5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            {isSignin ? "Returning traveller" : "New traveller"}
          </p>
          <h1 className="font-display text-3xl tracking-tight sm:text-[34px]">
            {t(isSignin ? "auth.signinTitle" : "auth.signupTitle")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t(isSignin ? "auth.signinSub" : "auth.signupSub")}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div>
            <label
              htmlFor={`${idPrefix}-email`}
              className="block text-[11px] uppercase tracking-[0.16em] text-muted-foreground"
            >
              Email
            </label>
            <input
              id={`${idPrefix}-email`}
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border-0 border-b border-input bg-transparent py-2.5 text-base outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:shadow-[0_1px_0_0_var(--color-primary)]"
            />
          </div>
          <div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={`${idPrefix}-password`} className={labelClass}>
                {t("auth.passwordLabel")}
              </label>
              {isSignin && (
                <button
                  type="button"
                  onClick={() => switchMode("forgot")}
                  className="py-1 text-xs text-muted-foreground transition-colors hover:text-primary"
                >
                  {t("auth.forgotLink")}
                </button>
              )}
            </div>
            <div className="relative">
              <input
                id={`${idPrefix}-password`}
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                autoComplete={isSignin ? "current-password" : "new-password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border-0 border-b border-input bg-transparent py-2.5 pr-11 text-base outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:shadow-[0_1px_0_0_var(--color-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={t(showPassword ? "auth.hidePw" : "auth.showPw")}
                aria-pressed={showPassword}
                className="absolute right-0 bottom-0 inline-flex h-11 w-11 items-center justify-end text-muted-foreground transition-colors hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t("auth.pwHint")}</p>
          </div>

          {messages}

          <button
            type="submit"
            disabled={loading}
            className="mt-1 h-12 w-full rounded-xl bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-all hover:brightness-110 disabled:opacity-60 glow-primary"
          >
            {loading ? "…" : t(isSignin ? "auth.signinCta" : "auth.signupCta")}
          </button>
        </form>

        <p className="text-sm text-muted-foreground">
          {t(isSignin ? "auth.toSignupQ" : "auth.toSigninQ")}{" "}
          <button
            type="button"
            onClick={() => switchMode(isSignin ? "signup" : "signin")}
            className="border-b border-primary/50 py-1 font-semibold text-primary transition-colors hover:border-primary"
          >
            {t(isSignin ? "auth.toSignupLink" : "auth.toSigninLink")}
          </button>
        </p>
      </div>
    );
  }

  // 面板上的歡迎語，登入、註冊各一組
  const panelCopy = (
    <div className="flex flex-col gap-3.5">
      <p className="text-[11px] uppercase tracking-[0.24em] text-primary">Flight Price Notifier</p>
      <p className="font-display text-3xl leading-[1.15] text-foreground md:text-[40px]">
        {t(signin ? "auth.panelSigninA" : "auth.panelSignupA")}
        <br />
        <span className="italic text-primary">
          {t(signin ? "auth.panelSigninB" : "auth.panelSignupB")}
        </span>
      </p>
      <p className="max-w-[300px] text-sm leading-relaxed text-muted-foreground md:text-foreground/75">
        {t(signin ? "auth.panelSigninBody" : "auth.panelSignupBody")}
      </p>
    </div>
  );

  // 面板與飛機的移動都走同一條緩動曲線；系統開「減少動態效果」時直接到位
  const slide =
    "transition-[left,clip-path] duration-700 ease-[cubic-bezier(.65,0,.35,1)] motion-reduce:transition-none";

  return (
    <div className="hero-glow flex min-h-screen flex-col overflow-hidden bg-background text-foreground">
      {/* 裝飾層：夜空星點，不接受任何互動 */}
      <div className="starfield pointer-events-none absolute inset-0 opacity-60" aria-hidden />

      <header className="relative mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6 sm:py-6">
        <Link to="/" className="group inline-flex min-h-11 items-center gap-2.5">
          <Plane className="h-4 w-4 text-primary" aria-hidden />
          <span className="font-display text-base tracking-tight transition-colors group-hover:text-primary sm:text-lg">
            Flight Price Notifier
          </span>
        </Link>
        <span className="flex items-center gap-2.5">
          <LanguageSwitcher />
          <ThemeToggle />
        </span>
      </header>

      <main className="relative flex flex-1 flex-col items-center justify-center px-4 pb-16 pt-2 sm:px-6 sm:pb-24 sm:pt-4">
        {/* 電腦版：左右兩份表單，斜切面板左右滑動蓋住不用的那份 */}
        <div className="fade-up relative hidden h-[540px] w-full max-w-[920px] overflow-hidden rounded-[22px] border border-border bg-card surface-sheen md:block">
          <div
            inert={!signin}
            className={`absolute inset-y-0 left-0 flex w-1/2 flex-col justify-center px-14 transition-opacity duration-300 ${signin ? "opacity-100" : "opacity-0"}`}
          >
            {renderLeft("signin")}
          </div>
          <div
            inert={signin}
            className={`absolute inset-y-0 right-0 flex w-1/2 flex-col justify-center px-14 transition-opacity duration-300 ${signin ? "opacity-0" : "opacity-100"}`}
          >
            {renderForm("signup", "signup")}
          </div>

          <div
            aria-hidden
            className={`auth-sky absolute inset-y-0 z-10 w-[56%] ${slide}`}
            style={{
              left: signin ? "44%" : "0%",
              clipPath: signin
                ? "polygon(14% 0, 100% 0, 100% 100%, 0 100%)"
                : "polygon(0 0, 100% 0, 86% 100%, 0 100%)",
            }}
          >
            <div className="starfield absolute inset-0 opacity-80" />
            <div className="horizon-line breathe absolute inset-x-0 bottom-16 h-px" />
            <div
              className={`absolute inset-0 flex flex-col justify-center ${signin ? "pr-14 pl-[30%]" : "pr-[30%] pl-14"}`}
            >
              {panelCopy}
            </div>
            <Plane
              className={`absolute bottom-[52px] h-6 w-6 text-primary transition-[left] duration-700 ease-[cubic-bezier(.65,0,.35,1)] motion-reduce:transition-none`}
              strokeWidth={1.8}
              style={{ left: signin ? "78%" : "14%" }}
            />
          </div>
        </div>

        {/* 手機版：面板在上、表單在下，切換時面板底部的斜邊反過來 */}
        <div className="fade-up relative w-full max-w-md overflow-hidden rounded-[22px] border border-border bg-card surface-sheen md:hidden">
          <div
            aria-hidden
            className="auth-sky relative h-[300px] transition-[clip-path] duration-700 ease-[cubic-bezier(.65,0,.35,1)] motion-reduce:transition-none"
            style={{
              clipPath: signin
                ? "polygon(0 0, 100% 0, 100% 80%, 0 100%)"
                : "polygon(0 0, 100% 0, 100% 100%, 0 80%)",
            }}
          >
            <div className="starfield absolute inset-0 opacity-80" />
            <div className="horizon-line breathe absolute inset-x-0 bottom-20 h-px" />
            <div className="absolute inset-x-6 top-7">{panelCopy}</div>
            <Plane
              className={`absolute bottom-[68px] h-[22px] w-[22px] text-primary transition-[left] duration-700 ease-[cubic-bezier(.65,0,.35,1)] motion-reduce:transition-none`}
              strokeWidth={1.8}
              style={{ left: signin ? "78%" : "12%" }}
            />
          </div>
          <div key={mode} className="fade-in px-6 pt-2 pb-7">
            {mode === "signup" ? renderForm("signup", "m") : renderLeft("m")}
          </div>
        </div>

        <p
          className="fade-up mt-6 text-center text-xs leading-relaxed text-muted-foreground"
          style={{ animationDelay: "0.2s" }}
        >
          {t("auth.privacy")}
        </p>
      </main>
    </div>
  );
}
