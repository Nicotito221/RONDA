import Link from "next/link";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Talento" };

interface Artist {
  id: string; alias: string; country: string; interests: string[]; experience: string | null; level: number; rating: number;
  provisional: boolean; is_test_data: boolean; wins: number; public_favorite: number; saved: boolean;
}
interface List { id: string; name: string; items: { id: string; alias: string; level: number; country: string; note: string | null }[] }

async function save(fd: FormData) {
  "use server";
  const { db } = await requestDb();
  const id = String(fd.get("artist"));
  try {
    if (fd.get("saved") === "1") await db.rpc("scout_unsave_artist", { p_artist: id });
    else await db.rpc("scout_save_artist", { p_artist: id, p_list_name: "Favoritos", p_note: null });
  } catch (e) {
    redirect(`/talento?error=${errorCode(e)}`);
  }
  redirect(`/talento?${String(fd.get("qs") ?? "")}`);
}

const STYLES = ["boom bap", "trap", "sangre", "temáticas", "flow", "escritura"];

export default async function Talento({ searchParams }: { searchParams: Promise<{ estilo?: string; pais?: string; nivel?: string; victorias?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/talento");
  const isScout = me.roles.includes("scout");
  const level = sp.nivel && /^[1-5]$/.test(sp.nivel) ? Number(sp.nivel) : null;
  const [artists, lists] = await Promise.all([
    db.rpc<Artist[]>("talent_search", { p_style: sp.estilo || null, p_country: sp.pais || null, p_level: level, p_min_wins: Number(sp.victorias ?? 0) || 0 }),
    isScout ? db.rpc<List[]>("scout_my_lists") : Promise.resolve([] as List[]),
  ]);
  const qs = new URLSearchParams(Object.entries({ estilo: sp.estilo, pais: sp.pais, nivel: sp.nivel, victorias: sp.victorias }).filter(([, v]) => v) as [string, string][]).toString();
  const err = errorMessage(sp.error);

  return (
    <>
      <p className="eyebrow">Descubrimiento</p>
      <h1>Talento</h1>
      <p className="muted">
        Artistas por estilo, país, nivel e historial. {isScout
          ? "Como profesional verificado podés guardarlos en listas privadas y enviarles propuestas."
          : <>Guardar perfiles y enviar propuestas es solo para profesionales verificados. <Link href="/verificacion">Pedir verificación</Link></>}
      </p>
      {err && <div className="notice error" role="alert">{err}</div>}

      <form className="card stack" role="search" aria-label="Buscar talento">
        <div className="grid two">
          <div className="field">
            <label htmlFor="estilo">Estilo</label>
            <select id="estilo" name="estilo" defaultValue={sp.estilo ?? ""}>
              <option value="">Todos</option>
              {STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pais">País</label>
            <select id="pais" name="pais" defaultValue={sp.pais ?? ""}>
              <option value="">Todos</option>
              {["AR", "UY", "CL", "MX", "ES"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="nivel">Nivel</label>
            <select id="nivel" name="nivel" defaultValue={sp.nivel ?? ""}>
              <option value="">Todos</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Nivel {n}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="victorias">Victorias oficiales</label>
            <select id="victorias" name="victorias" defaultValue={sp.victorias ?? "0"}>
              <option value="0">Cualquiera</option>
              <option value="1">1 o más</option>
              <option value="3">3 o más</option>
            </select>
          </div>
        </div>
        <button className="btn secondary" type="submit">Buscar</button>
      </form>

      <section className="stack" aria-labelledby="res">
        <h2 id="res" className="sr-only">Resultados</h2>
        {artists.length === 0 ? <div className="card empty-state"><p>No hay artistas con esos filtros.</p></div> : artists.map((a) => (
          <article key={a.id} className="card stack">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div>
                <Link href={`/artistas/${encodeURIComponent(a.alias)}`}><strong>{a.alias}</strong></Link>
                <div className="small muted">
                  {a.country} · nivel {a.level}{a.provisional ? " prov." : ""} · {a.wins} {a.wins === 1 ? "victoria oficial" : "victorias oficiales"} · {a.public_favorite} favorito del público{a.is_test_data ? " · prueba" : ""}
                </div>
              </div>
            </div>
            {a.interests.length > 0 && <div className="row">{a.interests.map((i) => <span key={i} className="pill">{i}</span>)}</div>}
            {isScout && (
              <div className="row">
                <form action={save}>
                  <input type="hidden" name="artist" value={a.id} /><input type="hidden" name="saved" value={a.saved ? "1" : "0"} /><input type="hidden" name="qs" value={qs} />
                  <button className={`chip ${a.saved ? "on" : ""}`} type="submit" aria-pressed={a.saved}>{a.saved ? "✓ Guardado" : "+ Guardar"}</button>
                </form>
                <Link className="btn secondary" href={`/talento/proponer?artista=${a.id}`}>Preparar propuesta</Link>
              </div>
            )}
          </article>
        ))}
      </section>

      {isScout && (
        <section className="card" aria-labelledby="listas">
          <h2 id="listas">Tus listas privadas</h2>
          {lists.length === 0 ? <p className="muted">Todavía no guardaste perfiles. Solo vos ves tus listas.</p> : lists.map((l) => (
            <div key={l.id}>
              <h3>{l.name}</h3>
              <ul className="list-plain">{l.items.map((i) => <li key={i.id}><Link href={`/artistas/${encodeURIComponent(i.alias)}`}>{i.alias}</Link> <span className="small muted">· nivel {i.level} · {i.country}</span></li>)}</ul>
            </div>
          ))}
          <Link className="btn secondary" href="/propuestas">Ver mis propuestas</Link>
        </section>
      )}
    </>
  );
}
