import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateLeadId, LEAD_ID_PATTERN } from "@/lib/lead-id";
import { secretsEqual, clientKey } from "@/lib/request";
import { sessionToken, verifyToken } from "@/lib/admin-auth";
import { databaseSsl } from "@/scripts/db-ssl.mjs";
import { slugify } from "@/lib/cms";

describe("lead ids", () => {
  it("match the documented format", () => {
    const id = generateLeadId(new Date(Date.UTC(2026, 10, 17)));
    expect(id).toMatch(LEAD_ID_PATTERN);
    expect(id.startsWith("GEO-261117-")).toBe(true);
  });

  it("are unique across many generations in the same millisecond", () => {
    const now = new Date();
    const ids = new Set(Array.from({ length: 5000 }, () => generateLeadId(now)));
    expect(ids.size).toBe(5000);
  });

  // Telegram rejects callback_data longer than 64 bytes; the longest one embeds the id and an operator id.
  it("fit into the longest Telegram callback_data", () => {
    const longestOperatorId = "-1001234567890";
    const data = `lead:assign:${generateLeadId()}:${longestOperatorId}`;
    expect(Buffer.byteLength(data, "utf8")).toBeLessThanOrEqual(64);
    expect(Buffer.byteLength(`lead:status:${generateLeadId()}:cancelled`, "utf8")).toBeLessThanOrEqual(64);
  });
});

describe("secret comparison", () => {
  it("compares in constant time and rejects empty values", () => {
    expect(secretsEqual("abc", "abc")).toBe(true);
    expect(secretsEqual("abc", "abd")).toBe(false);
    expect(secretsEqual("abc", "abcd")).toBe(false);
    expect(secretsEqual("", "")).toBe(false);
    expect(secretsEqual(undefined, "x")).toBe(false);
  });

  it("derives the client key from forwarding headers", () => {
    expect(clientKey(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } }))).toBe("1.2.3.4");
    expect(clientKey(new Request("http://x", { headers: { "x-real-ip": "5.6.7.8" } }))).toBe("5.6.7.8");
    expect(clientKey(new Request("http://x"))).toBe("unknown");
  });
});

describe("studio sessions", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
    process.env.ADMIN_PASSWORD = "correct horse battery staple";
  });
  afterEach(() => {
    process.env = { ...env };
  });

  const future = () => Math.floor(Date.now() / 1000) + 3600;

  it("accepts a fresh token", () => {
    expect(verifyToken(sessionToken(future()))).toBe(true);
  });

  it("rejects expired and tampered tokens", () => {
    expect(verifyToken(sessionToken(Math.floor(Date.now() / 1000) - 1))).toBe(false);
    const token = sessionToken(future());
    const [expires, signature] = token.split(".");
    expect(verifyToken(`${Number(expires) + 100}.${signature}`)).toBe(false);
    expect(verifyToken("garbage")).toBe(false);
    expect(verifyToken(undefined)).toBe(false);
  });

  it("revokes all sessions when the admin password changes", () => {
    const token = sessionToken(future());
    process.env.ADMIN_PASSWORD = "a brand new password";
    expect(verifyToken(token)).toBe(false);
  });

  it("revokes all sessions when the session secret changes", () => {
    const token = sessionToken(future());
    process.env.ADMIN_SESSION_SECRET = "t".repeat(40);
    expect(verifyToken(token)).toBe(false);
  });

  it("never authenticates when no password is configured", () => {
    const token = sessionToken(future());
    delete process.env.ADMIN_PASSWORD;
    expect(verifyToken(token)).toBe(false);
  });
});

describe("database TLS policy", () => {
  it("disables TLS only for local databases or explicit opt-out", () => {
    expect(databaseSsl("postgres://u:p@localhost:5432/db", {})).toBe(false);
    expect(databaseSsl("postgres://u:p@127.0.0.1:5432/db", {})).toBe(false);
    expect(databaseSsl("postgres://u:p@db.example.com/db", { DATABASE_SSL: "false" })).toBe(false);
  });

  it("verifies certificates when asked", () => {
    expect(databaseSsl("postgres://db.example.com/db", { DATABASE_SSL: "verify" })).toEqual({ rejectUnauthorized: true });
    expect(databaseSsl("postgres://db.example.com/db", { DATABASE_CA: "-----BEGIN CERTIFICATE-----" })).toEqual({
      rejectUnauthorized: true,
      ca: "-----BEGIN CERTIFICATE-----",
    });
  });

  it("keeps legacy unverified TLS as the default", () => {
    expect(databaseSsl("postgres://db.example.com/db", {})).toEqual({ rejectUnauthorized: false });
  });
});

describe("slugify", () => {
  it("transliterates Russian titles into URL-safe slugs", () => {
    expect(slugify("Топографическая съёмка")).toBe("topograficheskaya-semka");
    expect(slugify("  !!!  ")).toBe("new-item");
    expect(slugify("A".repeat(200)).length).toBeLessThanOrEqual(80);
  });
});
