import {technologies} from "@/lib/data";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({ title: "Технологии съёмки — Малая геодезия", description: "GNSS/RTK, тахеометр, БПЛА и LiDAR: какой метод съёмки подходит задаче и в каком формате будут данные.", path: "/technologies" });

export default function Technologies(){return <section className="section page-content"><div className="page-title"><p className="eyebrow">Methods</p><h1>Технологии</h1><p>Подбираем способ съёмки под объект, рельеф, масштаб и требуемый результат.</p></div><div className="tech-grid">{technologies.map((t,i)=><article className="tech-card" key={t.name}><div><span className="eyebrow">0{i+1}</span><h3>{t.name}</h3><p>{t.short}</p></div></article>)}</div><div className="detail-cta"><div><h2>Не знаете, что выбрать?</h2><p>Пройдите короткий конфигуратор и получите предварительный состав работ.</p></div><a className="button button-dark" href="/calculator">Подобрать метод</a></div></section>}
