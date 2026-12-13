import { ReportForm } from "@/components/moderation/ReportForm";
import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { loadEvent, loadLive, roomOpen, type EventView } from "./data";
import { ArenaClock, ResultBanner } from "@/components/battle/ArenaClock";
import { PrepCheck } from "@/components/battle/PrepCheck";
import { ChampionshipPanel, type ChampionshipInfo } from "@/components/tournament/ChampionshipPanel";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { COMMON_TIME_ZONES, formatInZone, toWallTime, zoneLabel, zonedWallTimeToUtc } from "@/lib/time";
import { Countdown, LocalTime } from "@/components/Countdown";
import { CopyLink } from "@/components/CopyLink";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { text: string; tone: string }> = {
  rival_confirmado: { text: "Rival confirmado: falta elegir cuándo", tone: "lime" },
  programacion_pendiente: { text: "Acordando horario", tone: "warn" },
  preparacion_inmediata: { text: "Batalla ahora: sala abierta", tone: "lime" },
  programada: { text: "Programada", tone: "blue" },
  check_in: { text: "Check-in abierto", tone: "lime" },
  preparacion: { text: "Preparación", tone: "lime" },
  cuenta_regresiva: { text: "Por empezar", tone: "pink" },
  en_curso: { text: "En vivo", tone: "pink" },
  evaluacion: { text: "Evaluación", tone: "pink" },
  suspendida: { text: "Suspendida", tone: "warn" },
  finalizada: { text: "Finalizada", tone: "" },
  cancelada: { text: "Cancelada", tone: "pink" },
  sin_resultado: { text: "Sin resultado", tone: "" },
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const v = await loadEvent(id);
  if (!v) return { title: "Batalla no disponible" };
  const [a, b] = v.participants;
  const title = `${a?.alias} vs ${b?.alias}`;
  const when = v.scheduled_start_at && v.reference_time_zone ? formatInZone(v.scheduled_start_at, v.reference_time_zone) : STATUS[v.status]?.text;
  return {
    title,
    description: `Batalla de freestyle en RONDA. ${when ?? ""}`,
    openGraph: { title: `${title} · RONDA`, description: `Batalla de freestyle. ${when ?? ""}`, type: "website" },
    robots: v.visibility === "privada" || v.is_test_data ? { index: false } : undefined,
  };
}

// ───────── Acciones ─────────
function back(id: string, error?: unknown): never {
  redirect(error === undefined ? `/b/${id}` : `/b/${id}?error=${errorCode(error)}`);
}

async function chooseMode(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  try {
    await db.rpc("battle_choose_mode", { p_public_id: id, p_choice: String(formData.get("choice")) });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function propose(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const tz = String(formData.get("tz"));
  const { db } = await requestDb();
  try {
    const start = zonedWallTimeToUtc(String(formData.get("start")), tz);
    await db.rpc("propose_schedule", { p_public_id: id, p_start_at: start.toISOString(), p_time_zone: tz, p_duration_minutes: Number(formData.get("duration") ?? 15) });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function respond(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  try {
    await db.rpc("respond_schedule", { p_public_id: id, p_version: Number(formData.get("version")), p_accept: formData.get("accept") === "1" });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function withdrawProposal(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  try {
    await db.rpc("withdraw_proposal", { p_public_id: id, p_version: Number(formData.get("version")) });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function cancel(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  try {
    await db.rpc("cancel_battle", { p_public_id: id, p_reason: String(formData.get("reason") ?? "") });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function attend(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db, user } = await requestDb();
  if (!user) redirect(`/ingresar?next=/b/${id}`);
  try {
    await db.rpc("toggle_attendance", { p_public_id: id });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function checkIn(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  try {
    await db.rpc("battle_check_in", { p_public_id: id });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

async function setReady(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db } = await requestDb();
  let checks: unknown = {};
  try { checks = JSON.parse(String(formData.get("checks") ?? "{}")); } catch { checks = {}; }
  try {
    await db.rpc("battle_set_ready", { p_public_id: id, p_ready: formData.get("ready") === "1", p_checks: checks });
  } catch (e) {
    back(id, e);
  }
  back(id);
}

// ───────── Página ─────────
const initial = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";

export default async function Encuentro({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; reporte?: string }> }) {
  const { id } = await params;
  const { error, reporte } = await searchParams;
  const v = await loadEvent(id);
  if (!v) notFound(); // inexistente o privada sin permiso: misma respuesta
  const { db, user } = await requestDb();
  const me = user ? await db.rpc<{ time_zone: string } | null>("my_profile") : null;
  const h = await headers();
  const url = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}/b/${v.public_id}`;
  const [a, b] = v.participants;
  const st = STATUS[v.status] ?? { text: v.status, tone: "" };
  const isParticipant = v.my_slot !== null;
  const open = roomOpen(v);
  const terminal = ["finalizada", "cancelada", "sin_resultado"].includes(v.status);
  const viewerTz = me?.time_zone ?? v.reference_time_zone ?? "America/Argentina/Buenos_Aires";
  const msg = errorMessage(error);
  const live = await loadLive(v.public_id);
  const aliases: [string, string] = [a?.alias ?? "?", b?.alias ?? "?"];
  const myReady = live?.readiness.find((r) => r.slot === v.my_slot);
  const rivalReady = live?.readiness.find((r) => r.slot !== v.my_slot);
  const preActive = ["rival_confirmado", "programacion_pendiente", "programada"].includes(v.status);
  const clockStates = ["cuenta_regresiva", "en_curso", "evaluacion"];
  const champ = v.kind === "campeonato" ? await db.rpc<ChampionshipInfo | null>("championship_battle_info", { p_public_id: v.public_id }) : null;
  const voteClosed = !!live?.vote_closes_at && new Date(live.vote_closes_at).getTime() <= new Date(live.server_now).getTime();

  return (
    <>
      {msg && <div className="notice error" role="alert">{msg}</div>}
      {reporte === "enviado" && <div className="notice ok" role="status">Reporte enviado. Lo revisa el equipo de moderación.</div>}
      <div className="encounter">
      <div className="encounter-stage">
      <ViewTransition name={`battle-${v.public_id}`} share="morph" default="none">
      <section className="poster" aria-labelledby="titulo">
        <div className="poster-tags">
          <span className="pill">Batalla {v.kind === "campeonato" ? "de campeonato" : "casual"}</span>
          <span className="pill">{v.visibility === "publica" ? "Pública" : "Privada"}</span>
          {v.is_test_data && <span className="pill warn">Prueba</span>}
        </div>
        <h1 id="titulo" className="sr-only">{a?.alias} vs {b?.alias}</h1>
        <div className="versus" aria-hidden="true">
          <Mc p={a} />
          <span className="vs">VS</span>
          <Mc p={b} />
        </div>
        <p style={{ textAlign: "center" }}><span className={`pill ${st.tone}`}>{st.text}</span></p>

        {v.scheduled_start_at && v.reference_time_zone && (
          <div className="stack" style={{ textAlign: "center" }}>
            <p style={{ margin: 0 }}>
              <strong>{formatInZone(v.scheduled_start_at, viewerTz)}</strong>{" "}
              <span className="muted">({zoneLabel(v.scheduled_start_at, viewerTz)}, {viewerTz.replace(/_/g, " ")})</span>
            </p>
            {v.reference_time_zone !== viewerTz && (
              <p className="small muted" style={{ margin: 0 }}>
                Acordada en {v.reference_time_zone.replace(/_/g, " ")}: {formatInZone(v.scheduled_start_at, v.reference_time_zone)}
              </p>
            )}
            <LocalTime iso={v.scheduled_start_at} shownZone={viewerTz} />
            {!terminal && new Date(v.scheduled_start_at).getTime() > Date.now() && (
              <Countdown targetIso={v.scheduled_start_at} serverNowIso={v.server_now} />
            )}
          </div>
        )}
        {v.status === "cancelada" && v.cancelled_reason && <p className="small muted" style={{ textAlign: "center" }}>Motivo: {v.cancelled_reason}</p>}
      </section>
      </ViewTransition>
      </div>
      <div className="encounter-body">
      {live?.result && <ResultBanner result={live.result} aliases={aliases} />}
      {champ && <ChampionshipPanel info={champ} publicId={v.public_id} status={v.status} aliases={aliases} isParticipant={isParticipant} voteClosed={voteClosed} tz={viewerTz} />}

      {live && clockStates.includes(v.status) && (
        <ArenaClock kind={v.kind} publicId={v.public_id} mySlot={(v.my_slot as 1 | 2 | null) ?? null} aliases={aliases} loggedIn={!!user} format={v.format} initial={live} />
      )}

      {isParticipant && v.status === "check_in" && (
        <section className="card accent stack" aria-labelledby="checkin">
          <h2 id="checkin" style={{ margin: 0 }}>Check-in</h2>
          <p className="muted" style={{ margin: 0 }}>
            Confirmá que estás. Si alguien no hace check-in dentro de los {5} minutos posteriores al horario, la batalla queda sin resultado por ausencia.
          </p>
          <ul className="checklist">
            <li><span>Vos</span><span className={`state ${myReady?.checked_in ? "ok" : "wait"}`}>{myReady?.checked_in ? "Presente" : "Falta"}</span></li>
            <li><span>Tu rival</span><span className={`state ${rivalReady?.checked_in ? "ok" : "wait"}`}>{rivalReady?.checked_in ? "Presente" : "Falta"}</span></li>
          </ul>
          {!myReady?.checked_in && (
            <form action={checkIn}><input type="hidden" name="id" value={v.public_id} /><button className="btn block" type="submit">Estoy acá</button></form>
          )}
        </section>
      )}

      {isParticipant && (v.status === "preparacion_inmediata" || v.status === "preparacion") && (
        <>
          <PrepCheck publicId={v.public_id} action={setReady} iAmReady={!!myReady?.ready} />
          <section className="card" aria-labelledby="listos">
            <h2 id="listos" style={{ margin: 0 }}>¿Quién está listo?</h2>
            <ul className="checklist">
              <li><span>Vos</span><span className={`state ${myReady?.ready ? "ok" : "wait"}`}>{myReady?.ready ? "Listo" : "Preparándote"}</span></li>
              <li><span>Tu rival</span><span className={`state ${rivalReady?.ready ? "ok" : "wait"}`}>{rivalReady?.ready ? "Listo" : "Preparándose"}</span></li>
            </ul>
            <p className="small muted" style={{ margin: 0 }}>Con los dos listos, el servidor arranca una cuenta regresiva de 10 segundos, sortea quién empieza y elige la temática.</p>
          </section>
        </>
      )}

      {!isParticipant && (v.status === "preparacion_inmediata" || v.status === "preparacion" || v.status === "check_in") && (
        <section className="card">
          <h2>Se están preparando</h2>
          <p className="muted" style={{ margin: 0 }}>Los MCs están probando audio y video. La batalla arranca cuando los dos confirmen.</p>
        </section>
      )}

      {open && !terminal && (
        <section className="card accent">
          <h2>{isParticipant ? "Arena" : "En vivo"}</h2>
          <Link className="btn block" href={`/b/${v.public_id}/sala`}>{isParticipant ? "Entrar a la arena" : "Mirar gratis"}</Link>
        </section>
      )}

      {isParticipant && preActive && <ParticipantPanel v={v} myTz={me?.time_zone ?? "America/Argentina/Buenos_Aires"} />}

      {!terminal && (
        <section className="card" aria-labelledby="asistencia">
          <h2 id="asistencia">Público</h2>
          <p>
            <strong>{v.attendance_count}</strong> {v.attendance_count === 1 ? "persona confirmó" : "personas confirmaron"} que va a estar.
            <span className="small muted"> No son espectadores conectados.</span>
          </p>
          <form action={attend}>
            <input type="hidden" name="id" value={v.public_id} />
            <button className={`btn ${v.i_attend || isParticipant ? "secondary" : ""}`} type="submit" aria-pressed={v.i_attend}>
              {v.i_attend ? "Ya no voy" : user ? "Voy a estar" : "Ingresá para confirmar"}
            </button>
          </form>
        </section>
      )}

      {v.visibility === "publica" && !terminal && (
        <section className="card" aria-labelledby="compartir">
          <h2 id="compartir">Compartir</h2>
          <p className="small muted">El enlace sirve antes, durante y después. Si cambia el horario, se actualiza solo.</p>
          <CopyLink url={url} title={`${a?.alias} vs ${b?.alias} · RONDA`} message={`${a?.alias} vs ${b?.alias} en RONDA. Vení a mirar: ${url}`} />
          <div className="share-grid two">
            {v.scheduled_start_at && <a className="btn secondary" href={`/b/${v.public_id}/calendario.ics`}>Agregar al calendario</a>}
            <a className="btn secondary" href={`/b/${v.public_id}/cartel`}>Descargar cartel para historias</a>
          </div>
        </section>
      )}
      {v.visibility === "privada" && <p className="small muted">Batalla privada: solo la ven ustedes dos.</p>}
      {user && <ReportForm battle={v.public_id} back={`/b/${v.public_id}`} label="Reportar esta batalla" />}
      {v.status === "programacion_pendiente" || v.status === "rival_confirmado" ? <AutoRefresh seconds={10} /> : null}
      {["preparacion_inmediata", "preparacion", "check_in"].includes(v.status) || (v.status === "programada" && open) || (v.status === "evaluacion" && voteClosed) ? <AutoRefresh seconds={3} /> : null}
      </div>
      </div>
    </>
  );
}

function Mc({ p }: { p?: EventView["participants"][number] }) {
  if (!p) return <div className="mc"><span className="avatar big">?</span><strong>…</strong></div>;
  return (
    <div className="mc">
      <span className="avatar big">{initial(p.alias)}</span>
      <strong>{p.alias}</strong>
      <span className="small muted">Nivel {p.level}{p.provisional ? " prov." : ""} · {p.country}</span>
    </div>
  );
}

function ParticipantPanel({ v, myTz }: { v: EventView; myTz: string }) {
  const rival = v.participants.find((p) => !p.is_me);
  const mine = v.participants.find((p) => p.is_me);
  const pp = v.pending_proposal;
  const tomorrow = Date.now() + 24 * 3600_000;
  const defaultStart = toWallTime(v.scheduled_start_at ? new Date(v.scheduled_start_at) : new Date(tomorrow - (tomorrow % 1_800_000)), myTz);
  const zones = COMMON_TIME_ZONES.includes(myTz) ? COMMON_TIME_ZONES : [myTz, ...COMMON_TIME_ZONES];
  const choiceText = (c: string | null | undefined) => (c === "ahora" ? "Batallar ahora" : c === "programar" ? "Programar" : "Todavía no eligió");

  return (
    <>
      {v.status === "rival_confirmado" && (
        <section className="card accent" aria-labelledby="cuando">
          <h2 id="cuando">¿Cuándo batallan?</h2>
          <p className="small muted">La batalla arranca cuando los dos eligen lo mismo.</p>
          <ul className="list-plain">
            <li>Vos: <strong>{choiceText(mine?.choice)}</strong></li>
            <li>{rival?.alias}: <strong>{choiceText(rival?.choice)}</strong></li>
          </ul>
          <div className="grid two">
            <form action={chooseMode}>
              <input type="hidden" name="id" value={v.public_id} />
              <input type="hidden" name="choice" value="ahora" />
              <button className="btn block" type="submit" aria-pressed={mine?.choice === "ahora"}>Batallar ahora</button>
            </form>
            <form action={chooseMode}>
              <input type="hidden" name="id" value={v.public_id} />
              <input type="hidden" name="choice" value="programar" />
              <button className="btn pink block" type="submit" aria-pressed={mine?.choice === "programar"}>Programar batalla</button>
            </form>
          </div>
        </section>
      )}

      {(v.status === "programacion_pendiente" || v.status === "programada") && (
        <section className="card accent" aria-labelledby="agenda">
          <h2 id="agenda">{v.status === "programada" ? "Reprogramar" : "Acordar horario"}</h2>
          {pp && !pp.expired ? (
            <div className="notice">
              <p style={{ margin: 0 }}>
                Propuesta v{pp.version} de <strong>{pp.proposed_by_me ? "vos" : pp.proposed_by_alias}</strong>:{" "}
                <strong>{formatInZone(pp.start_at, myTz)}</strong> ({zoneLabel(pp.start_at, myTz)}), {pp.duration_minutes} min.
              </p>
              <p className="small muted" style={{ margin: "0.25rem 0 0.5rem" }}>
                Vence {formatInZone(pp.expires_at, myTz, { weekday: undefined })}.
                {v.status === "programada" && " La cita actual se mantiene hasta que ambos acepten la nueva."}
              </p>
              {pp.proposed_by_me ? (
                <div className="row">
                  <span className="pill">Esperando a {rival?.alias}</span>
                  <form action={withdrawProposal}>
                    <input type="hidden" name="id" value={v.public_id} />
                    <input type="hidden" name="version" value={pp.version} />
                    <button className="btn secondary" type="submit">Retirar propuesta</button>
                  </form>
                </div>
              ) : (
                <div className="row">
                  <form action={respond}>
                    <input type="hidden" name="id" value={v.public_id} /><input type="hidden" name="version" value={pp.version} />
                    <input type="hidden" name="accept" value="1" />
                    <button className="btn" type="submit">Aceptar v{pp.version}</button>
                  </form>
                  <form action={respond}>
                    <input type="hidden" name="id" value={v.public_id} /><input type="hidden" name="version" value={pp.version} />
                    <input type="hidden" name="accept" value="0" />
                    <button className="btn secondary" type="submit">Rechazar</button>
                  </form>
                </div>
              )}
            </div>
          ) : (
            <p className="muted">{v.status === "programada" ? "Si necesitan otro horario, proponé uno nuevo." : "Todavía no hay una propuesta vigente."}</p>
          )}

          <form action={propose} className="stack">
            <input type="hidden" name="id" value={v.public_id} />
            <h3>{pp && !pp.proposed_by_me && !pp.expired ? "O contraproponé" : "Proponer horario"}</h3>
            <div className="grid two">
              <div className="field">
                <label htmlFor="start">Fecha y hora</label>
                <input id="start" name="start" type="datetime-local" required defaultValue={defaultStart} step={900} />
              </div>
              <div className="field">
                <label htmlFor="tz">Zona horaria</label>
                <select id="tz" name="tz" defaultValue={myTz}>
                  {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="duration">Duración prevista</label>
              <select id="duration" name="duration" defaultValue="15">
                <option value="10">10 minutos</option><option value="15">15 minutos</option><option value="30">30 minutos</option>
              </select>
            </div>
            <p className="small muted">Se reservan 10 minutos antes para preparación y 10 después. La propuesta vence en 24 horas o al llegar su horario.</p>
            <button className="btn secondary" type="submit">Enviar propuesta</button>
          </form>

          {v.history.length > 0 && (
            <details>
              <summary className="small">Historial de propuestas</summary>
              <ul className="small muted">
                {v.history.map((x) => <li key={x.version}>v{x.version} · {x.by} · {formatInZone(x.start_at, myTz, { weekday: undefined })} · {x.state}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      <details className="card">
        <summary>Cancelar la batalla</summary>
        <form action={cancel} className="stack" style={{ marginTop: "0.75rem" }}>
          <input type="hidden" name="id" value={v.public_id} />
          <label htmlFor="reason">Motivo (lo ve tu rival y el público)</label>
          <input id="reason" name="reason" type="text" maxLength={280} required />
          <button className="btn danger" type="submit">Cancelar batalla</button>
        </form>
      </details>
    </>
  );
}
