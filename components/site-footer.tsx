import Link from "next/link";
import { INTERNAL_ROUTES } from "@/components/studio/puck/links";

/** Every section of the site (the list Puck's link field suggests), the home page through the logo — debug list 21. */
export const FOOTER_LINKS = INTERNAL_ROUTES.filter((route) => route.href !== "/");

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div>
        {/* Named by its visible text (axe: label-content-name-mismatch), like the logo in the header. */}
        <Link className="brand footer-brand" href="/">
          <span className="brand-mark" aria-hidden="true">G</span>
          <span>МАЛАЯ{" "}<br />ГЕОДЕЗИЯ</span>
        </Link>
        <p>Геодезия как цифровой продукт: задача → данные → результат.</p>
      </div>
      <nav className="footer-links" aria-label="Разделы сайта">
        {FOOTER_LINKS.map((route) => (
          <Link key={route.href} href={route.href}>{route.label}</Link>
        ))}
      </nav>
      <div className="footer-note">GEOSPATIAL / ALMATY / 2026</div>
    </footer>
  );
}
