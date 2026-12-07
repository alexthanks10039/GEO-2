import { beforeEach, describe, expect, it, vi } from "vitest";

const reorderContent = vi.fn();
vi.mock("@/lib/admin-auth", () => ({ requireAdminApi: async () => ({ ok: true }) }));
vi.mock("@/lib/cms", async () => {
  const types = await import("@/lib/cms-types");
  return {
    isContentType: (value: string) => (types.CONTENT_TYPES as readonly string[]).includes(value),
    reorderContent: (...args: unknown[]) => reorderContent(...args),
  };
});

const { PUT } = await import("@/app/api/admin/content/[type]/order/route");

function call(type: string, body: unknown) {
  const request = new Request("http://localhost/api/admin/content/" + type + "/order", { method: "PUT", body: JSON.stringify(body) });
  return PUT(request, { params: Promise.resolve({ type }) });
}

describe("PUT /api/admin/content/[type]/order (site order of records)", () => {
  beforeEach(() => reorderContent.mockReset());

  it("saves the order and returns it", async () => {
    reorderContent.mockResolvedValue(["b", "a"]);
    const response = await call("service", { ids: ["b", "a"] });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, ids: ["b", "a"] });
    expect(reorderContent).toHaveBeenCalledWith("service", ["b", "a"]);
  });

  it("refuses the homepage, calculator settings and unknown types", async () => {
    for (const type of ["page", "calculator", "nope"]) expect((await call(type, { ids: ["a"] })).status).toBe(404);
    expect(reorderContent).not.toHaveBeenCalled();
  });

  it("refuses a missing or malformed list", async () => {
    expect((await call("case", {})).status).toBe(400);
    expect((await call("case", { ids: [] })).status).toBe(400);
    expect((await call("case", { ids: [1, 2] })).status).toBe(400);
  });

  it("explains a missing database (503) and a stale list (409)", async () => {
    reorderContent.mockRejectedValueOnce(new Error("DATABASE_URL is required for writes"));
    const noDb = await call("case", { ids: ["a"] });
    expect(noDb.status).toBe(503);
    expect((await noDb.json()).message).toMatch(/базой данных/);
    reorderContent.mockRejectedValueOnce(new Error("Content not found"));
    expect((await call("case", { ids: ["gone"] })).status).toBe(409);
  });
});
