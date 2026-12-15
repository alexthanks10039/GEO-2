import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// Baseline security headers. A full Content-Security-Policy is intentionally not enforced yet:
// Puck, the inline theme bootstrap script, external elevation tiles (s3.amazonaws.com) and the
// /time-cube module need an audited allowlist first (see docs/ROADMAP.md, SEC-CSP).
// Studio previews the site in a same-origin iframe, so framing is limited to 'self', not denied.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

// Preview from a phone in the same Wi-Fi (README): `next dev` serves its scripts only to localhost unless told otherwise.
// Only this computer's own addresses, only in development.
const ownAddresses = () =>
  Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === "IPv4" && !address.internal)
    .map((address) => address.address);

const nextConfig: NextConfig = {
  allowedDevOrigins: process.env.NODE_ENV === "development" ? ownAddresses() : undefined,
  poweredByHeader: false,
  // CAD models of the 3D preview are read from disk by their API route (scripts/build-cad-model.ts).
  outputFileTracingIncludes: { "/api/admin/cad-model/[name]": ["./content/cad/**"] },
  // Pages made in Puck live under the site root (debug list 10): an address no route or file serves goes to
  // app/p/[slug], which shows the published page or the 404.
  async rewrites() {
    return { beforeFiles: [], afterFiles: [], fallback: [{ source: "/:slug", destination: "/p/:slug" }] };
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The address carries the revision of the file (lib/almaty-model/revision.ts).
      { source: "/models/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      // Site fonts (app/fonts.css): without this every page load asked the server again for each font (max-age=0).
      // A font is replaced under a new file name, never in place.
      { source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/studio/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex" }] },
    ];
  },
};

export default nextConfig;
