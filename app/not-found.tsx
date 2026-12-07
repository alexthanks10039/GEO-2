import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AlmatyCityScene } from "@/components/almaty-city-scene";
import "./not-found.css";

// Debug list item 43: a unique 404 page (other errors keep the standard pages). Next.js adds noindex itself.
export const metadata: Metadata = {
  title: "Страница не найдена — Малая геодезия",
  description: "Такой страницы нет. Вернитесь на главную или выберите раздел.",
};

export default function NotFound() {
  return (
    <section className="not-found" aria-labelledby="not-found-title">
      {/* The intro (not-found.css): 404 stands over the model while it loads, then goes down to its place under it. */}
      <div className="not-found-stage">
        <AlmatyCityScene />
        <div className="not-found-fall" aria-hidden="true">
          <p className="not-found-code">404</p>
        </div>
      </div>
      <div className="not-found-copy">
        <h1 id="not-found-title">
          <span className="sr-only">Ошибка 404. </span>Кажется, вы потерялись
        </h1>
        <p className="not-found-lead">Такой страницы нет — возможно, адрес изменился. Вернитесь на главную или выберите раздел.</p>
        <div className="not-found-actions">
          <Link className="button button-dark" href="/">На главную <ArrowRight size={17} aria-hidden="true" /></Link>
          <Link className="button button-ghost" href="/services">Услуги</Link>
          <Link className="button button-ghost" href="/calculator">Рассчитать стоимость</Link>
        </div>
        <p className="not-found-credits">
          3D-модель Алматы: данные{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© участники OpenStreetMap</a> (ODbL), рельеф — Terrain Tiles (SRTM). Высоты увеличены для наглядности.
        </p>
      </div>
    </section>
  );
}
