export interface BillingSummary {
  plan: {
    code: string;
    name: string;
    description: string;
    price_amount: number;
    currency: string;
    interval_months: number;
    max_active_tournaments: number;
    max_registrations_per_period: number;
    is_test: boolean;
  } | null;
  subscription: { id: string; status: string; provider: string; cancel_requested_at: string | null; created_at: string } | null;
  coverage_until: string | null;
  payments: { status: string; amount: number; currency: string; paid_at: string | null; covers_from: string | null; covers_until: string | null }[];
}

const SUB_LABEL: Record<string, string> = {
  pendiente: "Pago pendiente",
  autorizada: "Renovación automática activa",
  cancelacion_programada: "Renovación cancelada",
  pausada: "Pausada",
  finalizada: "Finalizada",
};

const PAY_LABEL: Record<string, string> = {
  pendiente: "Pendiente",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
  reembolsado: "Reembolsado",
  contracargo: "Contracargo",
  cancelado: "Cancelado",
};

const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(iso)) : "—";

const fmtMoney = (amount: number, currency: string) => new Intl.NumberFormat("es-AR", { style: "currency", currency }).format(Number(amount));

export function BillingSummaryView({ summary }: { summary: BillingSummary }) {
  const { plan, subscription: sub, coverage_until } = summary;
  return (
    <>
      <section className={`card ${coverage_until ? "accent" : ""}`} aria-live="polite">
        <p className="eyebrow">Estado</p>
        {coverage_until ? (
          <>
            <h2>Podés inscribirte en campeonatos</h2>
            <p>Cobertura paga hasta <strong>{fmtDate(coverage_until)}</strong> (hora de Buenos Aires).</p>
          </>
        ) : (
          <>
            <h2>Sin cobertura paga</h2>
            <p className="muted">
              {sub?.status === "pendiente"
                ? "Iniciaste el pago, pero todavía no recibimos la confirmación del proveedor. Volver del checkout no activa beneficios."
                : "Todavía no tenés un pago confirmado."}
            </p>
          </>
        )}
        {sub && (
          <p className="small">
            <span className="pill">{SUB_LABEL[sub.status] ?? sub.status}</span>
          </p>
        )}
      </section>

      {plan && (
        <section className="card">
          <p className="eyebrow">Plan</p>
          <h3>{plan.name}</h3>
          <p>
            <strong>{fmtMoney(plan.price_amount, plan.currency)}</strong> cada {plan.interval_months === 1 ? "mes" : `${plan.interval_months} meses`}
            {plan.is_test && <span className="pill warn" style={{ marginLeft: "0.5rem" }}>importe de prueba</span>}
          </p>
          <p className="small muted">{plan.description}</p>
        </section>
      )}

      {summary.payments.length > 0 && (
        <section className="card">
          <h2>Historial de cobros</h2>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr><th scope="col">Estado</th><th scope="col">Importe</th><th scope="col">Cubre hasta</th></tr>
              </thead>
              <tbody>
                {summary.payments.map((p, i) => (
                  <tr key={i}>
                    <td>{PAY_LABEL[p.status] ?? p.status}</td>
                    <td>{fmtMoney(p.amount, p.currency)}</td>
                    <td>{p.status === "aprobado" ? fmtDate(p.covers_until) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
