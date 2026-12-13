import Link from "next/link";
import { Icon } from "@/components/Icon";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rivales" };

interface Artist {
  id: string;
  alias: string;
  country: string;
  level: number;
  provisional: boolean;
  experience: string | null;
  interests: string[];
  is_test_data: boolean;
}
interface Challenge {
  id: string;
  direction: "enviado" | "recibido";
  rival_alias: string;
  rival_level: number;
  visibility: string;
  status: string;
  expires_at: string;
  battle_public_id: string | null;
}

async function challenge(formData: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("challenge_create", { p_rival_id: String(formData.get("rival")), p_visibility: formData.get("visibility") === "privada" ? "privada" : "publica" });
  } catch (e) {
    redirect(`/rivales?error=${errorCode(e)}`);
  }
  redirect("/rivales?ok=enviado");
}

async function respond(formData: FormData) {
  "use server";
  const { db } = await requestDb();
  const accept = formData.get("accept") === "1";
  let r: { public_id?: string };
  try {
    r = await db.rpc("challenge_respond", { p_challenge_id: String(formData.get("id")), p_accept: accept });
  } catch (e) {
    redirect(`/rivales?error=${errorCode(e)}`);
  }
  redirect(accept && r.public_id ? `/b/${r.public_id}` : "/rivales");
}

async function withdraw(formData: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("challenge_withdraw", { p_challenge_id: String(formData.get("id")) });
  } catch (e) {
    redirect(`/rivales?error=${errorCode(e)}`);
  }
  redirect("/rivales");
}

const initial = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";

export default async function Rivales({ searchParams }: { searchParams: Promise<{ q?: string; nivel?: string; pais?: string; error?: string; ok?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/rivales");
  const level = sp.nivel ? Number(sp.nivel) : null;
  const [artists, challenges] = await Promise.all([
    db.rpc<Artist[]>("search_artists", { p_query: sp.q ?? null, p_level: Number.isFinite(level) ? level : null, p_country: sp.pais ?? null }),
    db.rpc<Challenge[]>("my_challenges"),
  ]);
  const received = challenges.filter((c) => c.direction === "recibido" && c.status === "pendiente");
  const sent = challenges.filter((c) => c.direction === "enviado" && c.status === "pendiente");
  const pendingWith = new Set([...received, ...sent].map((c) => c.rival_alias));
  const msg = errorMessage(sp.error);

  return (
    <>
      <header className="page-head">
        <div>
          <p className="kicker"><span className="dot" />Cara a cara</p>
          <h1>Rivales</h1>
          <p className="lead">Desafiá a alguien que conozcas, o dejá que RONDA te encuentre rival de tu nivel.</p>
        </div>
        <div className="actions"><Link className="btn lg" href="/buscar">Buscar rival por nivel</Link></div>
      </header>
      {msg && <div className="notice error" role="alert">{msg}</div>}
      {sp.ok && <div className="notice ok" role="status">Desafío enviado. Tiene 24 horas para responder.</div>}

      <div className="detail left">
      <aside className="detail-aside">
      <form className="card o-2" role="search" aria-label="Buscar artistas">
        <div className="field">
          <label htmlFor="q">Buscar por nombre</label>
          <input id="q" name="q" type="text" defaultValue={sp.q ?? ""} placeholder="Ej.: Tano" />
        </div>
        <div className="grid two">
          <div className="field">
            <label htmlFor="nivel">Nivel</label>
            <select id="nivel" name="nivel" defaultValue={sp.nivel ?? ""}>
              <option value="">Todos</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Nivel {n}{n === me.level ? " (el tuyo)" : ""}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pais">País</label>
            <select id="pais" name="pais" defaultValue={sp.pais ?? ""}>
              <option value="">Todos</option>
              {["AR", "UY", "CL", "MX", "ES"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <button className="btn secondary" type="submit">Buscar</button>
      </form>

      {sent.length > 0 && (
        <section className="card o-4" aria-labelledby="enviados">
          <h2 id="enviados">Desafíos enviados</h2>
          <ul className="list-plain">
            {sent.map((c) => (
              <li key={c.id} className="artist">
                <span>A <strong>{c.rival_alias}</strong> · vence {new Date(c.expires_at).toLocaleString("es-AR", { timeZone: me.time_zone, hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}</span>
                <form action={withdraw}><input type="hidden" name="id" value={c.id} /><button className="btn secondary" type="submit">Retirar</button></form>
              </li>
            ))}
          </ul>
        </section>
      )}
      </aside>
      <div className="detail-main">
      {received.length > 0 && (
        <section className="card accent o-1" aria-labelledby="recibidos">
          <h2 id="recibidos"><span className="badge-dot" aria-hidden="true" />Te desafiaron</h2>
          <ul className="list-plain">
            {received.map((c) => (
              <li key={c.id} className="artist">
                <div className="row">
                  <span className="avatar" aria-hidden="true">{initial(c.rival_alias)}</span>
                  <div>
                    <strong>{c.rival_alias}</strong>
                    <div className="small muted">Nivel {c.rival_level} · batalla {c.visibility}</div>
                  </div>
                </div>
                <div className="row">
                  <form action={respond}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="accept" value="1" />
                    <button className="btn" type="submit">Aceptar</button></form>
                  <form action={respond}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="accept" value="0" />
                    <button className="btn secondary" type="submit">Rechazar</button></form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="o-3" aria-labelledby="resultados">
        <h2 id="resultados" className="sr-only">Resultados</h2>
        {artists.length === 0 ? (
          <div className="card empty-state"><span className="ico"><Icon name="search" /></span><div><p style={{ margin: 0 }}>No encontramos artistas con esos filtros.</p><Link className="btn secondary sm" href="/rivales">Ver todos</Link></div></div>
        ) : (
          <ul className="list-plain card">
            {artists.map((a) => (
              <li key={a.id} className="artist">
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  <span className="avatar" aria-hidden="true">{initial(a.alias)}</span>
                  <div>
                    <strong>{a.alias}</strong>
                    <div className="small muted">
                      Nivel {a.level}{a.provisional ? " (provisional)" : ""} · {a.country}{a.experience ? ` · ${a.experience}` : ""}
                    </div>
                    {a.is_test_data && <span className="pill warn small">prueba</span>}
                  </div>
                </div>
                {pendingWith.has(a.alias) ? (
                  <span className="pill">Desafío pendiente</span>
                ) : (
                  <form action={challenge} className="row">
                    <input type="hidden" name="rival" value={a.id} />
                    <label className="sr-only" htmlFor={`vis-${a.id}`}>Visibilidad</label>
                    <select id={`vis-${a.id}`} name="visibility" defaultValue="publica" style={{ width: "auto" }}>
                      <option value="publica">Pública</option>
                      <option value="privada">Privada</option>
                    </select>
                    <button className="btn" type="submit" aria-label={`Desafiar a ${a.alias}`}>Desafiar</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      </div>
      </div>
      <p className="small muted"><Link href="/agenda">Ver mis batallas en la agenda</Link></p>
    </>
  );
}
