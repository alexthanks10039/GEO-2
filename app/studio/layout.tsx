import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StudioFrameGuard } from "@/components/studio/studio-frame-guard";

/** The editor is never indexed, in any environment. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Every Studio page: never inside a frame (debug list 28). */
export default function StudioLayout({ children }: { children: ReactNode }) {
  return <StudioFrameGuard>{children}</StudioFrameGuard>;
}
