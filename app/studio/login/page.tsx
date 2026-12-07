import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { StudioLoginForm } from "@/components/studio/studio-login-form";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Вход — Malaya Studio",
  robots: { index: false, follow: false },
};

export default async function StudioLoginPage() {
  // Already signed in (or dev auth bypass): go straight to Studio instead of looping.
  if (await isAdminAuthenticated()) redirect("/studio");

  return (
    <div className="studio-login">
      <section className="studio-login-card" aria-labelledby="studio-login-title">
        <span className="studio-login-kicker">MALAYA STUDIO / AUTH</span>
        <h1 id="studio-login-title">Studio</h1>
        <p>Внутренний редактор сайта. Введите пароль администратора.</p>
        <StudioLoginForm />
      </section>
    </div>
  );
}
