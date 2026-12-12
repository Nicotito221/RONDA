import Link from "next/link";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Verificación profesional" };

interface MyVerification {
  verified: boolean; type: string | null; organization: string | null;
  last: { status: string; type: string; organization: string; review_note: string | null; created_at: string } | null;
}

const TYPE: Record<string, string> = { productor: "Productor/a", representante: "Representante", organizador: "Organizador/a de eventos", personalidad: "Personalidad del freestyle" };

async function request(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("verification_request", {
      p_type: String(fd.get("type")), p_organization: String(fd.get("organization") ?? ""),
      p_links: String(fd.get("links") ?? ""), p_statement: String(fd.get("statement") ?? ""),
    });
  } catch (e) {
    redirect(`/verificacion?error=${errorCode(e)}`);
  }
  redirect("/verificacion?ok=1");
}

export default async function Verificacion({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db } = await requireProfile("/verificacion");
  const v = await db.rpc<MyVerification>("my_verification");
  const err = errorMessage(sp.error);
  const pending = v.last?.status === "pendiente";

  return (
    <>
      <p className="eyebrow">Talento</p>
      <h1>Verificación profesional</h1>
      <p className="muted">Para productores, representantes y organizadores que buscan talento. Una persona del equipo revisa cada solicitud: no hay insignias automáticas.</p>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && <div className="notice ok" role="status">Solicitud enviada. Te avisamos acá cuando moderación la revise.</div>}

      {v.verified ? (
        <section className="card">
          <h2>Verificado/a</h2>
          <p>{TYPE[v.type ?? ""] ?? "Profesional"}{v.organization ? ` · ${v.organization}` : ""}</p>
          <p className="small muted">La verificación confirma quién sos, no garantiza oportunidades comerciales para nadie.</p>
          <div className="link-row">
            <Link className="btn" href="/talento">Buscar talento</Link>
            <Link className="btn secondary" href="/propuestas">Mis propuestas</Link>
          </div>
        </section>
      ) : (
        <>
          {v.last && (
            <section className="card">
              <h2>Tu última solicitud</h2>
              <p><span className={`chip status-${v.last.status}`}>{v.last.status === "pendiente" ? "En revisión" : v.last.status === "aprobada" ? "Aprobada" : "Rechazada"}</span></p>
              <p className="small">{TYPE[v.last.type]} · {v.last.organization}</p>
              {v.last.review_note && <p className="small muted">Nota de moderación: {v.last.review_note}</p>}
            </section>
          )}
          {!pending && (
            <form action={request} className="card stack">
              <h2>Solicitar verificación</h2>
              <div className="field">
                <label htmlFor="type">Rol</label>
                <select id="type" name="type" defaultValue="productor">
                  {Object.entries(TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="organization">Organización o sello</label>
                <input id="organization" name="organization" type="text" required minLength={2} maxLength={80} />
              </div>
              <div className="field">
                <label htmlFor="links">Enlaces que prueben tu trabajo</label>
                <input id="links" name="links" type="text" required minLength={5} maxLength={500} placeholder="Web, redes oficiales, eventos anteriores" />
              </div>
              <div className="field">
                <label htmlFor="statement">Para qué querés usar RONDA</label>
                <textarea id="statement" name="statement" required minLength={20} maxLength={1000} rows={4} />
              </div>
              <button className="btn block" type="submit">Enviar solicitud</button>
            </form>
          )}
        </>
      )}
    </>
  );
}
