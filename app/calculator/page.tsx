import { Calculator } from "@/components/calculator";
import { getCalculatorConfigForPage } from "@/lib/calculator-settings";
import { isDraftPreview } from "@/lib/content-source";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({ title: "Калькулятор геодезических работ — Малая геодезия", description: "Предварительная стоимость и срок топосъёмки, аэрофотосъёмки, лазерного сканирования и других работ в тенге за несколько шагов.", path: "/calculator" });

type Props = { searchParams: Promise<{ type?: string | string[] }> };

export default async function CalculatorPage({ searchParams }: Props) {
  // UX-2: a service page passes its name as `?type=…`, so the method is preselected.
  const { type } = await searchParams;
  const initialType = typeof type === "string" && type.length <= 120 ? type : undefined;
  // CAL-1: prices come from the published calculator settings (the draft for editors in Draft Mode),
  // the same config /api/leads prices the lead with.
  const config = await getCalculatorConfigForPage(await isDraftPreview());

  return (
    <section className="section page-content">
      <div className="page-title">
        <p className="eyebrow">Конфигуратор</p>
        <h1>Рассчитать геодезические работы</h1>
        <p>Соберите предварительный состав работ за несколько шагов.</p>
      </div>
      <Calculator initialType={initialType} config={config} />
    </section>
  );
}
