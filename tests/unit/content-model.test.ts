import { describe, expect, it } from "vitest";
import type { CmsContent } from "@/lib/cms-types";
import { toCase, toKnowledge, toPartner, toService } from "@/lib/content-model";
import { getPublishedBySlug, getPublishedContent } from "@/lib/cms";

function item(type: CmsContent["type"], data: Record<string, unknown>, publishedSlug = "published-slug"): CmsContent {
  return {
    id: "id-1", type, slug: "draft-slug", path: "/x/draft-slug", publishedSlug, publishedPath: "/x/" + publishedSlug,
    status: "published", data, publishedData: data, version: 1,
    createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), publishedAt: new Date(0).toISOString(),
  };
}

describe("CMS content normalizers", () => {
  // Regression: a service saved in Studio without `features` crashed /services/[slug] with a 500.
  it("fills safe defaults for a minimal service", () => {
    const service = toService(item("service", { title: "Новая" }));
    expect(service).toMatchObject({ name: "Новая", slug: "published-slug", features: [], process: [], technologies: [], formats: [] });
  });

  it("accepts comma-separated strings for list fields", () => {
    expect(toService(item("service", { name: "x", formats: "DWG, PDF" })).formats).toEqual(["DWG", "PDF"]);
  });

  it("drops malformed case media", () => {
    const c = toCase(item("case", { title: "Кейс", media: [{ src: "https://a/1.jpg" }, { type: "video" }, null, "x"] }));
    expect(c.media).toEqual([{ id: "media-0", type: "image", src: "https://a/1.jpg", poster: undefined, alt: undefined }]);
  });

  it("uses the published slug for routing, not the payload slug", () => {
    expect(toKnowledge(item("knowledge", { title: "RTK", slug: "old" }, "rtk")).slug).toBe("rtk");
    expect(toPartner(item("partner", { title: "P" })).description).toBe("");
  });
});

describe("published content lookups (seed mode, no database)", () => {
  it("serves seed services and finds them by slug", async () => {
    const services = await getPublishedContent("service");
    expect(services.length).toBeGreaterThan(0);
    const first = services[0];
    const found = await getPublishedBySlug("service", String(first.publishedSlug));
    expect(found?.id).toBe(first.id);
    expect(await getPublishedBySlug("service", "does-not-exist")).toBeNull();
  });
});
