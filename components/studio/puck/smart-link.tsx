import Link from "next/link";
import type { ReactNode } from "react";
import { isExternal, safeHref } from "@/components/studio/puck/links";

/** A link of a Puck block: internal pages through Next.js, external ones in a new tab; unsafe addresses are replaced. */
export function SmartLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const target = safeHref(href);
  return isExternal(target) ? (
    <a className={className} href={target} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <Link className={className} href={target}>
      {children}
    </Link>
  );
}
