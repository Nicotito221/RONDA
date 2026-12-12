import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { formatInZone, zonedWallTimeToUtc } from "@/lib/time";
import { T_STATUS, type TournamentCard } from "@/lib/tournament-ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Administrar campeonatos" };

const NEXT_EVENTS: Record<string, [string, string][]> = {
  borrador: [["publicar", "Publicar"]],
  publicado: [["abrir_inscripcion", "Abrir inscripción"]],
  inscripcion_abierta: [["cerrar_inscripcion", "Cerrar inscripción"]],
  inscripcion_cerrada: [["iniciar", "Iniciar"], ["abrir_inscripcion", "Reabrir inscripción"]],
  en_curso: [["finalizar", "Finalizar"]],
};

async function create(formData: FormData) {
  "use server";
  const { db } = await requestDb();
  const tz = "America/Argentina/Buenos_Aires";
  const t = (k: string) => zonedWallTimeToUtc(String(formData.get(k)), tz).toISOString();
  try {
    await db.rpc("admin_tournament_create", {
      p_slug: String(formData.get("slug")).trim().toLowerCase(),
      p_name: String(formData.get("name")).trim(),
      p_description: String(formData.get("description") ?? ""),
      p_level_min: Number(formData.get("level_min")),
      p_level_max: Number(formData.get("level_max")),
      p_size: Number(formData.get("size")),
      p_min_participants: Number(formData.get("min")),
      p_registration_opens_at: t("opens"),
      p_registration_closes_at: t("closes"),
      p_starts_at: t("starts"),
      p_ends_at: t("ends"),
      p_rules_text: String(formData.get("rules") ?? ""),
      p_is_test_data: true,
    });
  } catch (e) {
    redirect(`/admin/campeonatos?error=${errorCode(e)}`);
  }
  redirect("/admin/campeonatos?ok=1");
}

async function transition(formData: FormData) {
  "use server";
  const { db } = await requestDb();
  try {
    await db.rpc("admin_tournament_transition", {
      p_slug: String(formData.get("slug")), p_event: String(formData.get("event")), p_reason: String(formData.get("reason") ?? "") || null,
    });
  } catch (e) {
    redirect(`/admin/campeonatos?error=${errorCode(e)}`);
  }
  redirect("/admin/campeonatos");
}

export default async function Admin({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/admin/campeonatos");
  if (!me.roles.includes("administrador")) notFound(); // sin permisos: no revela que la página existe
  const list = await db.rpc<(TournamentCard & { waitlist_count: number; min_participants: number })[]>("admin_tournaments");
  const err = errorMessage(sp.error);
  const d = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 11) + "20:00";

  return (
    <>
      <p className="eyebrow">Administración</p>
      <h1>Campeonatos</h1>
      {err && <div className="notice error" role="alert">{err}</div>}
      {sp.ok && <div className="notice ok" role="status">Campeonato creado como borrador.</div>}

      <section className="card">
        <h2>Todos</h2>
        <ul className="list-plain">
          {list.map((t) => (
            <li key={t.slug}>
              <div className="artist">
                <div>
                  <Link href={`/admin/campeonatos/${t.slug}`}><strong>{t.name}</strong></Link>
                  <div className="small muted">
                    {t.seats_taken}/{t.size} (mín. {t.min_participants}) · espera {t.waitlist_count} · empieza {formatInZone(t.starts_at, me.time_zone, { weekday: undefined })}
                  </div>
                </div>
                <span className={`pill ${T_STATUS[t.status]?.tone ?? ""}`}>{T_STATUS[t.status]?.text ?? "Borrador"}</span>
              </div>
              <div className="row" style={{ marginTop: "0.5rem" }}>
                {(NEXT_EVENTS[t.status] ?? []).map(([ev, label]) => (
                  <form key={ev} action={transition}>
                    <input type="hidden" name="slug" value={t.slug} /><input type="hidden" name="event" value={ev} />
                    <button className="btn secondary" type="submit">{label}</button>
                  </form>
                ))}
                {!["finalizado", "cancelado"].includes(t.status) && (
                  <details>
                    <summary className="small">Cancelar…</summary>
                    <form action={transition} className="row">
                      <input type="hidden" name="slug" value={t.slug} /><input type="hidden" name="event" value="cancelar" />
                      <label className="sr-only" htmlFor={`r-${t.slug}`}>Motivo</label>
                      <input id={`r-${t.slug}`} name="reason" type="text" placeholder="Motivo (obligatorio)" required />
                      <button className="btn danger" type="submit">Cancelar campeonato</button>
                    </form>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <form action={create} className="card stack">
        <h2>Nuevo campeonato (de prueba)</h2>
        <div className="grid two">
          <div className="field"><label htmlFor="name">Nombre</label><input id="name" name="name" type="text" required minLength={3} maxLength={80} /></div>
          <div className="field"><label htmlFor="slug">Identificador en la URL</label><input id="slug" name="slug" type="text" required pattern="[a-z0-9\-]{3,60}" placeholder="copa-verano" /></div>
        </div>
        <div className="field"><label htmlFor="description">Descripción</label><textarea id="description" name="description" rows={2} /></div>
        <div className="grid two">
          <div className="field"><label htmlFor="level_min">Nivel mínimo</label><input id="level_min" name="level_min" type="number" min={1} max={10} defaultValue={1} /></div>
          <div className="field"><label htmlFor="level_max">Nivel máximo</label><input id="level_max" name="level_max" type="number" min={1} max={10} defaultValue={2} /></div>
          <div className="field"><label htmlFor="size">Llave</label><select id="size" name="size" defaultValue="8"><option value="8">8 participantes</option><option value="16">16 participantes</option></select></div>
          <div className="field"><label htmlFor="min">Mínimo para jugarse</label><input id="min" name="min" type="number" min={2} max={16} defaultValue={4} /></div>
          <div className="field"><label htmlFor="opens">Abre inscripción</label><input id="opens" name="opens" type="datetime-local" required defaultValue={d(0)} /></div>
          <div className="field"><label htmlFor="closes">Cierra inscripción</label><input id="closes" name="closes" type="datetime-local" required defaultValue={d(7)} /></div>
          <div className="field"><label htmlFor="starts">Inicio</label><input id="starts" name="starts" type="datetime-local" required defaultValue={d(10)} /></div>
          <div className="field"><label htmlFor="ends">Final</label><input id="ends" name="ends" type="datetime-local" required defaultValue={d(12)} /></div>
        </div>
        <div className="field"><label htmlFor="rules">Reglamento</label><textarea id="rules" name="rules" rows={4} /></div>
        <p className="small muted">Horarios en Buenos Aires. Se crea como borrador y marcado como prueba.</p>
        <button className="btn" type="submit">Crear borrador</button>
      </form>
    </>
  );
}
