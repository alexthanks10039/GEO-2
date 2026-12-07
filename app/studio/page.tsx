import { PuckStudio } from "@/components/studio/puck/editor";
import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { StudioWorkspace } from "@/components/studio/studio-workspace";
import { puckPageProblem } from "@/lib/site-pages";

export const metadata = {
  title: "Malaya Studio",
  description: "Внутренний визуальный редактор и проектировщик сайта.",
};

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ engine?: string; page?: string; title?: string }>;
}) {
  const params = await searchParams;
  if (!(await isAdminAuthenticated())) redirect("/studio/login");
  if (params.engine !== "puck") return <StudioWorkspace />;
  // Any page Puck may hold (debug list 10); anything else opens the homepage.
  const slug = params.page && !puckPageProblem(params.page) ? params.page : "home";
  return <PuckStudio key={slug} slug={slug} title={(params.title ?? "").trim().slice(0, 120)} />;
}
