import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/auth/login/route";

const login = (password: string) =>
  POST(new Request("http://localhost/api/admin/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.9.0.${Math.floor(Math.random() * 250) + 1}` },
    body: JSON.stringify({ password }),
  }));

describe("POST /api/admin/auth/login when Studio auth is not configured (F31)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("says the login is not configured instead of «Неверный пароль» when ADMIN_PASSWORD is missing", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "");
    vi.stubEnv("ADMIN_SESSION_SECRET", "x".repeat(40));
    const response = await login("anything");
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("AUTH_NOT_CONFIGURED");
  });

  it("says the same when the session secret is too short", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "secret-password");
    vi.stubEnv("ADMIN_SESSION_SECRET", "short");
    const response = await login("secret-password");
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("AUTH_NOT_CONFIGURED");
  });
});
