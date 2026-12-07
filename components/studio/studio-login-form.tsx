"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function StudioLoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || "Не удалось войти");
      }
      setPassword("");
      router.replace("/studio");
      router.refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Не удалось войти");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <label>
        <span>Пароль</span>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "studio-login-error" : undefined}
          required
          autoFocus
        />
      </label>
      <button type="submit" disabled={busy || !password}>
        {busy ? "Проверяем…" : "Войти"}
      </button>
      {error && (
        <div className="studio-login-error" id="studio-login-error" role="alert">
          {error}
        </div>
      )}
    </form>
  );
}
