import Link from "next/link";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Propuestas" };

interface Proposal {
  id: string; kind: string; objective: string; message: string; status: string;
  created_at: string; sent_at: string | null; responded_at: string | null; shared_contact: string | null;
  artist: { id: string; alias: string };
  scout: { alias: string; type: string | null; organization: string | null };
}

const KIND: Record<string, string> = { evento: "Invitación a un evento", colaboracion: "Colaboración", representacion: "Representación" };
const STATUS: Record<string, string> = { borrador: "Borrador", enviada: "Enviada", aceptada: "Aceptada", rechazada: "Rechazada", retirada: "Retirada" };
const TYPE: Record<string, string> = { productor: "Productor/a", representante: "Representante", organizador: "Organizador/a", personalidad: "Personalidad" };

async function act(fd: FormData) {
  "use server";
  const id = String(fd.get("id"));
  const op = String(fd.get("op"));
  const { db } = await requestDb();
  try {
    if (op === "enviar") await db.rpc("proposal_send", { p_id: id });
    else if (op === "retirar") await db.rpc("proposal_withdraw", { p_id: id });
    else if (op === "aceptar") await db.rpc("proposal_respond", { p_id: id, p_accept: true, p_share_contact: fd.get("share") === "on" });
    else if (op === "rechazar") await db.rpc("proposal_respond", { p_id: id, p_accept: false, p_share_contact: false });
  } catch (e) {
    redirect(`/propuestas?error=${errorCode(e)}`);
  }
  redirect(`/propuestas?ok=${op}`);
}

const OK: Record<string, string> = {
  borrador: "Borrador guardado. Revisalo y envialo cuando esté listo.",
  enviar: "Propuesta enviada.",
  retirar: "Propuesta retirada.",
  aceptar: "Aceptaste la propuesta.",
  rechazar: "Rechazaste la propuesta. No se compartió ningún dato tuyo.",
};

export default async function Propuestas({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/propuestas");
  const data = await db.rpc<{ received: Proposal[]; sent: Proposal[] }>("my_proposals");
  const err = errorMessage(sp.error);
  const isScout = me.roles.includes("scout");

  return (
    <>
      <p className="eyebrow">Talento</p>
      <h1>Propuestas</h1>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && OK[sp.ok] && <div className="notice ok" role="status">{OK[sp.ok]}</div>}

      <section className="card">
        <h2>Recibidas</h2>
        {data.received.length === 0 && <p className="muted">Todavía no recibiste propuestas. Los profesionales verificados ven tu perfil público y tu historial.</p>}
        <ul className="list-plain stack">
          {data.received.map((p) => (
            <li key={p.id} className="proposal">
              <div className="proposal-head">
                <span className={`chip status-${p.status}`}>{STATUS[p.status]}</span>
                <span className="small muted">{KIND[p.kind]}</span>
              </div>
              <h3>{p.objective}</h3>
              <p className="small">
                De <strong>{p.scout.alias}</strong> · {TYPE[p.scout.type ?? ""] ?? "Profesional"} verificado/a{p.scout.organization ? ` en ${p.scout.organization}` : ""}
                {p.sent_at && <> · {formatInZone(p.sent_at, me.time_zone, { day: "numeric", month: "short" })}</>}
              </p>
              <p className="proposal-msg">{p.message}</p>
              {p.status === "enviada" && (
                <form action={act} className="stack">
                  <input type="hidden" name="id" value={p.id} />
                  <label className="check">
                    <input type="checkbox" name="share" /> Compartir mi correo de contacto si acepto
                  </label>
                  <div className="link-row">
                    <button className="btn" name="op" value="aceptar" type="submit">Aceptar</button>
                    <button className="btn secondary" name="op" value="rechazar" type="submit">Rechazar</button>
                  </div>
                  <p className="small muted" style={{ margin: 0 }}>RONDA no garantiza contratos ni pagos. Tu contacto solo se comparte si marcás la casilla.</p>
                </form>
              )}
              {p.status === "aceptada" && <p className="small muted">{p.shared_contact ? "Compartiste tu correo de contacto." : "Aceptaste sin compartir contacto."}</p>}
            </li>
          ))}
        </ul>
      </section>

      {(isScout || data.sent.length > 0) && (
        <section className="card">
          <h2>Enviadas y borradores</h2>
          {data.sent.length === 0 && <p className="muted">Todavía no preparaste propuestas. <Link href="/talento">Buscar talento</Link></p>}
          <ul className="list-plain stack">
            {data.sent.map((p) => (
              <li key={p.id} className="proposal">
                <div className="proposal-head">
                  <span className={`chip status-${p.status}`}>{STATUS[p.status]}</span>
                  <span className="small muted">Para <Link href={`/artistas/${encodeURIComponent(p.artist.alias)}`}>{p.artist.alias}</Link> · {KIND[p.kind]}</span>
                </div>
                <h3>{p.objective}</h3>
                <p className="proposal-msg">{p.message}</p>
                {p.shared_contact && <p className="notice ok">Contacto compartido: <strong>{p.shared_contact}</strong></p>}
                {(p.status === "borrador" || p.status === "enviada") && (
                  <form action={act} className="link-row">
                    <input type="hidden" name="id" value={p.id} />
                    {p.status === "borrador" && <button className="btn" name="op" value="enviar" type="submit">Enviar a {p.artist.alias}</button>}
                    <button className="btn secondary" name="op" value="retirar" type="submit">{p.status === "borrador" ? "Descartar" : "Retirar"}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <p className="small muted">Máximo 5 propuestas enviadas por día. Enviar es siempre una acción tuya: nada sale solo.</p>
        </section>
      )}
    </>
  );
}
