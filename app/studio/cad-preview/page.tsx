import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CadPreviewLoader } from "@/components/studio/cad-preview-loader";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { CAD_MODELS } from "@/lib/cad-model/catalog";

export const metadata: Metadata = {
  title: "3D-сцена: предпросмотр анимации — Studio",
  robots: { index: false, follow: false },
};

/** The 404 page's motion on a CAD model, alone, with every setting on a panel (components/cad-scene, docs/3d/cad-scene.md). */
export default async function CadPreviewPage() {
  if (!(await isAdminAuthenticated())) redirect("/studio/login");
  return <CadPreviewLoader models={CAD_MODELS.map(({ name, title, sourceUnits }) => ({ name, title, sourceUnits }))} />;
}
