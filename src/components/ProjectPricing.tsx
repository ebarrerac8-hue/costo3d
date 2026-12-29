import { useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext';
import type { ProjectRecord } from '../models/types';
import { href } from '../router';
import { formatMoney, formatNumber, formatPct } from '../utils/format';
import { costFormValues, MONEY_COST_FIELDS, priceWithCosts, readProjectMoney, TIME_COST_FIELDS } from '../utils/projectPricing';
import { profitAtTotal, profitAtSale, quoteLines } from '../utils/projects';
import { NumberField } from './Fields';

export default function ProjectPricing({ project }: { project: ProjectRecord }) {
  const { data, saveProject } = useApp();
  const [sale, setSale] = useState(String(project.saleTotal ?? ''));
  const [unitPrice, setUnitPrice] = useState(String(project.quoteUnitPrice ?? ''));
  const [costs, setCosts] = useState(() => project.kind === 'sale' ? null : costFormValues(project));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const rate = data.settings.laborHourValue;
  const historical = project.kind === 'sale';
  const requiresPayment = historical && project.saleTotal !== undefined;
  const pieces = historical ? project.pieces : project.input.pieces;
  const adjusted = !historical && costs ? priceWithCosts(project, costs, rate) : undefined;
  const saleAmount = readProjectMoney(sale);
  const quoteAmount = readProjectMoney(unitPrice);
  let preview: ProjectRecord | undefined;
  if (!saleAmount.error && !quoteAmount.error) {
    if (historical && (!requiresPayment || saleAmount.value !== undefined)) {
      preview = { ...project, saleTotal: saleAmount.value, quoteUnitPrice: quoteAmount.value };
    } else if (!historical && adjusted?.project) {
      preview = { ...adjusted.project, saleTotal: saleAmount.value, quoteUnitPrice: quoteAmount.value };
    }
  }
  const quote = preview && preview.kind !== 'sale' && quoteLines(preview);
  const saleProfit = preview && profitAtSale(preview);
  const r = preview?.kind === 'sale' ? undefined : preview?.result;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !preview) return;
    setSaved(false);
    setSaving(true);
    try {
      setSaved(await saveProject({ ...preview, updatedAt: new Date().toISOString() }));
    } finally {
      setSaving(false);
    }
  }

  function changeCost(key: keyof NonNullable<typeof costs>, value: string) {
    setCosts((current) => current && { ...current, [key]: value });
    setSaved(false);
  }

  return (
    <section className="card stack-sm">
      <h2>{requiresPayment ? 'Cobro registrado' : 'Cotización y venta'}</h2>
      <form className="stack-sm" onSubmit={submit} noValidate>
        <fieldset className="market-fields grid-2" disabled={saving}>
          <NumberField id="project-sale-total" label="Total cobrado" prefix="Q"
            hint={`Monto de ${pieces} ${pieces === 1 ? 'pieza' : 'piezas'}.${requiresPayment ? '' : ' Dejalo vacío si todavía no cobraste.'}`}
            value={sale} onChange={(value) => { setSale(value); setSaved(false); }} error={saleAmount.error ?? (requiresPayment && !sale.trim() ? 'Ingresa el monto cobrado.' : undefined)} />
          <NumberField id="project-quote-unit" label="Precio a cotizar por pieza" prefix="Q"
            hint={historical ? undefined : 'Dejá vacío para usar el precio recomendado, o guarda aquí un precio por pieza para el PDF.'}
            value={unitPrice} onChange={(value) => { setUnitPrice(value); setSaved(false); }} error={quoteAmount.error} />
        </fieldset>
        {costs && adjusted && <details className="market-form-section">
          <summary>Ajustar mano de obra y otros gastos</summary>
          <div className="stack-sm">
            <p className="field-hint">
              Al cambiar los minutos de trabajo se usa la tarifa de {formatMoney(rate)} por hora de Configuración.
              Ingresa solo el tiempo que trabajaste en el pedido.
            </p>
            <fieldset className="market-fields grid-3" disabled={saving} aria-label="Tiempo de trabajo">
              {TIME_COST_FIELDS.map(({ key, label }) => (
                <NumberField key={key} id={`pricing-${key}`} label={label} suffix="min"
                  value={costs[key]} onChange={(value) => changeCost(key, value)} error={adjusted.errors[key]} />
              ))}
            </fieldset>
            {project.kind !== 'sale' && project.input.keychain && <p className="field-hint">
              Argolla, bolsa, sticker y purga adicional se editan en el cálculo del llavero. Aquí puedes agregar otros gastos del pedido.
            </p>}
            <fieldset className="market-fields grid-3" disabled={saving} aria-label="Gastos del pedido">
              {MONEY_COST_FIELDS.map(({ key, label }) => (
                <NumberField key={key} id={`pricing-${key}`} label={project.kind !== 'sale' && project.input.keychain && key === 'packagingCost' ? 'Empaque extra del pedido' : label} prefix="Q"
                  value={costs[key]} onChange={(value) => changeCost(key, value)} error={adjusted.errors[key]} />
              ))}
            </fieldset>
            {r && <p className="field-hint">Mano de obra calculada {formatMoney(r.laborCost)} por {formatNumber(r.activeMinutes, 2)} min.</p>}
          </div>
        </details>}
        {preview && preview.kind !== 'sale' && r && quote && <>
          <dl className="mini-stats">
            <div><dt>Costo del pedido</dt><dd>{formatMoney(r.totalCost)}</dd></div>
            <div><dt>Mínimo por pieza</dt><dd>{formatMoney(Math.ceil(r.minPricePerUnit * 100 - 1e-9) / 100)}</dd></div>
            <div><dt>Por pieza con margen de {formatPct(r.effective.marginPct)}</dt><dd>{formatMoney(r.recommendedPricePerUnit)}</dd></div>
          </dl>
          <dl className="mini-stats">
            <div><dt>Total a cotizar</dt><dd>{formatMoney(quote.total)}</dd></div>
            <div><dt>Ganancia estimada al cotizar</dt><dd>{formatMoney(profitAtTotal(preview, quote.total))}</dd></div>
            {saleProfit !== undefined && <div><dt>Ganancia sobre el cobro</dt><dd>{formatMoney(saleProfit)}</dd></div>}
          </dl>
          {quote.total < r.minPrice - 1e-9 && <p className="field-warn">La cotización queda por debajo del costo y las comisiones registrados.</p>}
          {saleProfit !== undefined && saleProfit < -1e-9 && <p className="field-warn">El cobro no cubre el costo y las comisiones registrados.</p>}
          <p className="field-hint">La vista previa incluye los gastos ingresados y las comisiones del proyecto. Los cambios se aplican al guardar.</p>
        </>}
        {r?.laborCost === 0 && <p className="field-hint">Este cálculo tiene Q0 de mano de obra. Puedes añadir tu tiempo en Ajustar mano de obra y otros gastos.</p>}
        <div className="actions tight">
          <button className="btn primary" type="submit" disabled={saving || !preview}>{saving ? 'Guardando…' : requiresPayment ? 'Guardar cobro' : 'Guardar cotización y venta'}</button>
          {!historical && <a className="btn secondary" href={href(`/imprimir/${project.id}/cotizacion`)}>Ver cotización</a>}
          {saved && <span role="status">Cambios guardados</span>}
        </div>
      </form>
    </section>
  );
}
