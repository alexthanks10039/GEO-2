import type { Metadata } from "next";
import type { ReactNode } from "react";
// Studio's own styles, in their old order. They used to be in the root layout and so went to every visitor of the
// site (~23 KB of render-blocking CSS); the Puck blocks' styles stay there (components/studio/puck/puck.css).
import "@/components/studio/studio.css";
import "@/components/studio/studio-workspace.css";
import "@/components/studio/content-studio.css";
import "@/components/studio/puck/puck-editor.css";
import "@/components/studio/studio-auth.css";
import { StudioFrameGuard } from "@/components/studio/studio-frame-guard";

/** The editor is never indexed, in any environment. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Every Studio page: never inside a frame (debug list 28). */
export default function StudioLayout({ children }: { children: ReactNode }) {
  return <StudioFrameGuard>{children}</StudioFrameGuard>;
}
