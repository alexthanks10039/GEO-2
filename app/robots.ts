import type { MetadataRoute } from "next";
import { isIndexable, siteUrl } from "@/lib/seo";

/** robots.txt: the public site for search engines; Studio, the API and the long addresses of Puck pages are not. */
export default function robots(): MetadataRoute.Robots {
  const url = siteUrl();
  // Vercel previews and local servers are never indexed.
  if (!isIndexable()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/studio", "/api/", "/p/", "/time-cube"] },
    sitemap: `${url}/sitemap.xml`,
    host: url,
  };
}
