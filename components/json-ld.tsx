import { jsonLdText } from "@/lib/seo";

/** schema.org data for search engines (lib/seo.ts builds it). */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />;
}
