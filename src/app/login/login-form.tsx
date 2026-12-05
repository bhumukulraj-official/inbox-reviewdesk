"use client";

// Credentials sign-in form (prompt 15; S4). signIn(redirect: false) keeps
// the error on this page as text; the message is generic and never reveals
// whether the email exists or the account is throttled (X-SEC3). next-auth
// fetches and replays its CSRF token internally for the callback POST.
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setPending(true);
    const data = new FormData(event.currentTarget);
    const result = await signIn("credentials", {
      redirect: false,
      email: String(data.get("email") ?? ""),
      password: String(data.get("password") ?? ""),
    });
    setPending(false);
    if (result?.error) {
      setError("Email or password is incorrect.");
      return;
    }
    const callbackUrl = searchParams.get("callbackUrl");
    router.push(callbackUrl !== null && callbackUrl.startsWith("/") ? callbackUrl : "/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} aria-labelledby="login-title">
      <div className="field">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          required
        />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <div className="password-row">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            enterKeyHint="done"
            required
          />
          <button
            type="button"
            className="btn btn-secondary"
            aria-pressed={showPassword}
            onClick={() => setShowPassword((current) => !current)}
          >
            {showPassword ? "Hide password" : "Show password"}
          </button>
        </div>
      </div>
      <button className="btn btn-primary" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      {/* Errors are announced text, never colour-only (S4). */}
      <p className="announce" role="status" aria-live="polite">
        {error ?? ""}
      </p>
    </form>
  );
}
