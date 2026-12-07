import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { TelegramStudio } from "@/components/studio/telegram-studio";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Telegram и заявки — Malaya Studio",
  robots: { index: false, follow: false },
};

export default async function StudioTelegramPage() {
  if (!(await isAdminAuthenticated())) redirect("/studio/login");
  return <TelegramStudio />;
}
