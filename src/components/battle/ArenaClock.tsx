"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { turnClock } from "@/lib/domain/battle";
import { ERROR_MESSAGES } from "@/lib/errors";

export interface LiveView {
  status: string;
  server_now: string;
  countdown_ends_at: string | null;
  started_at: string | null;
  first_slot: 1 | 2 | null;
  theme: string | null;
  total_seconds: number;
  vote_closes_at: string | null;
  vote_min_watch_seconds: number;
  readiness: { slot: number; checked_in: boolean; ready: boolean }[];
  my_watch: [number, number];
  my_vote: 1 | 2 | null;
  can_vote_account: boolean;
  result: { outcome: string; winner_slot: 1 | 2 | null; official: boolean; method: string; public_votes: Record<string, number>; detail: string | null } | null;
}

interface Props {
  kind?: string;
  publicId: string;
  mySlot: 1 | 2 | null;
  aliases: [string, string];
  loggedIn: boolean;
  format: { rounds: number; seconds_per_turn: number };
  initial: LiveView;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Reloj de la arena. El orden de turnos sale del inicio persistido por el
 * servidor y de la hora del servidor (corregida por desfase); recargar
 * recalcula lo mismo. Este componente no decide nada: solo muestra y vota.
 */
export function ArenaClock({ kind = "casual", publicId, mySlot, aliases, loggedIn, format, initial }: Props) {
  const router = useRouter();
  const [v, setV] = useState<LiveView>(initial);
  const [skew, setSkew] = useState(() => new Date(initial.server_now).getTime() - Date.now());
  const [now, setNow] = useState<number>(() => new Date(initial.server_now).getTime());
  const [voteError, setVoteError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const lastStatus = useRef(initial.status);

  const poll = useCallback(async () => {
    const r = await fetch(`/api/batalla/${publicId}/estado`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ watching: mySlot === null && loggedIn }),
    }).catch(() => null);
    if (!r?.ok) return;
    const next = (await r.json()) as LiveView;
    setSkew(new Date(next.server_now).getTime() - Date.now());
    setV(next);
    if (next.status !== lastStatus.current) {
      lastStatus.current = next.status;
      router.refresh();
    }
  }, [publicId, mySlot, loggedIn, router]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 250);
    const p = setInterval(poll, 2000);
    void poll();
    return () => { clearInterval(tick); clearInterval(p); };
  }, [poll]);

  const serverNow = now + skew;
  const voteClosedSeen = useRef(false);
  const voteClosed = v.status === "evaluacion" && !!v.vote_closes_at && new Date(v.vote_closes_at).getTime() <= serverNow;
  useEffect(() => {
    // Al cerrar la votación, el resto de la página (estado del jurado) se vuelve a pedir al servidor.
    if (voteClosed && !voteClosedSeen.current) {
      voteClosedSeen.current = true;
      router.refresh();
    }
  }, [voteClosed, router]);
  const name = (slot: 1 | 2) => aliases[slot - 1];

  async function vote(slot: 1 | 2) {
    setSending(true);
    setVoteError(null);
    const r = await fetch(`/api/batalla/${publicId}/voto`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot }),
    }).catch(() => null);
    setSending(false);
    if (!r) return setVoteError("Sin conexión. Probá de nuevo.");
    const body = (await r.json()) as { error?: string };
    if (!r.ok) return setVoteError(ERROR_MESSAGES[body.error ?? ""] ?? "No pudimos registrar el voto.");
    await poll();
  }

  if (v.status === "cuenta_regresiva" && v.countdown_ends_at) {
    const left = new Date(v.countdown_ends_at).getTime() - serverNow;
    return (
      <section className="arena-clock" aria-live="polite">
        <span className="small muted">Arranca en</span>
        <span className="big" key={Math.ceil(left / 1000)}>{Math.max(0, Math.ceil(left / 1000))}</span>
        {v.theme && <><span className="small muted">Temática para los dos</span><span className="theme-word">{v.theme}</span></>}
        {v.first_slot && <span>Empieza <strong>{name(v.first_slot)}</strong>{mySlot === v.first_slot ? " (vos)" : ""}</span>}
      </section>
    );
  }

  if (v.status === "en_curso" && v.started_at) {
    const c = turnClock(new Date(v.started_at).getTime(), serverNow, { rounds: format.rounds, secondsPerTurn: format.seconds_per_turn, competitors: 2 }, v.first_slot ?? 1);
    if (c.phase !== "turno") {
      return <section className="arena-clock" aria-live="polite"><span className="who">Último turno terminado</span><span className="small muted">Abriendo la votación…</span></section>;
    }
    const total = format.rounds * 2;
    const pct = 1 - c.remainingMs / (format.seconds_per_turn * 1000);
    const mine = mySlot === c.activeSlot;
    return (
      <section className={`arena-clock slot${c.activeSlot}`} aria-live="polite">
        <span className="small muted">Ronda {c.round} de {format.rounds}{v.theme ? ` · Temática: ${v.theme}` : ""}</span>
        <span className="who">{mine ? "¡Tu turno!" : `Turno de ${name(c.activeSlot)}`}</span>
        <span className="big" aria-label={`${Math.ceil(c.remainingMs / 1000)} segundos`}>{mmss(c.remainingMs)}</span>
        <div className="turn-bar" aria-hidden="true"><span style={{ transform: `scaleX(${pct})` }} /></div>
        <div className="turns" aria-label={`Turno ${c.turnIndex + 1} de ${total}`}>
          {Array.from({ length: total }, (_, i) => <span key={i} className={i < c.turnIndex ? "done" : i === c.turnIndex ? "now" : ""} />)}
        </div>
        {mySlot !== null && !mine && <span className="small muted">Escuchá y prepará tu respuesta. Tu micrófono puede quedar abierto: el beat lo tira quien está en turno.</span>}
        {mySlot === null && loggedIn && (
          <span className="small muted">Para votar, mirá al menos {v.vote_min_watch_seconds} s de cada MC · llevás {v.my_watch[0]} s / {v.my_watch[1]} s</span>
        )}
      </section>
    );
  }

  if (v.status === "evaluacion") {
    const left = v.vote_closes_at ? new Date(v.vote_closes_at).getTime() - serverNow : 0;
    const enough = v.my_watch[0] >= v.vote_min_watch_seconds && v.my_watch[1] >= v.vote_min_watch_seconds;
    return (
      <section className="arena-clock stack" aria-live="polite">
        <span className="who">{kind === "campeonato" ? "Votación del público (distinción)" : "Votación del público"}</span>
        {kind === "campeonato" && <span className="small muted">Los jurados están evaluando. Su decisión define el cruce; el público entrega una distinción aparte.</span>}
        {left > 0
          ? <span className="small muted">Cierra en {mmss(left)}. El resultado se publica al cierre: no mostramos votos parciales.</span>
          : <span className="small muted">Votación cerrada. {kind === "campeonato" ? "Resultado pendiente hasta que estén todas las evaluaciones de jurado." : "Publicando el resultado…"}</span>}
        {left <= 0 ? null : mySlot !== null ? (
          <p style={{ margin: 0 }}>Los competidores no votan. Esperá el resultado.</p>
        ) : !loggedIn ? (
          <p style={{ margin: 0 }}><a href={`/ingresar?next=/b/${publicId}/sala`}>Ingresá</a> para votar. Mirar es gratis.</p>
        ) : v.my_vote ? (
          <p style={{ margin: 0 }}>Votaste por <strong>{name(v.my_vote)}</strong>.</p>
        ) : !v.can_vote_account ? (
          <p style={{ margin: 0 }}>{kind === "campeonato" ? "Los jurados del cruce y las cuentas sin perfil completo no votan la distinción." : "Completá tu perfil para votar."}</p>
        ) : !enough ? (
          <p style={{ margin: 0 }}>No podés votar: necesitás haber mirado al menos {v.vote_min_watch_seconds} s de cada MC (llevás {v.my_watch[0]} s y {v.my_watch[1]} s).</p>
        ) : (
          <div className="vote-grid">
            <button className="btn slot1" disabled={sending} onClick={() => vote(1)}>{name(1)}</button>
            <button className="btn slot2" disabled={sending} onClick={() => vote(2)}>{name(2)}</button>
          </div>
        )}
        {voteError && <p className="notice error" role="alert" style={{ margin: 0 }}>{voteError}</p>}
      </section>
    );
  }

  if (v.result) return <ResultBanner result={v.result} aliases={aliases} />;

  const ready = v.readiness.filter((r) => r.ready).length;
  return (
    <section className="arena-clock" aria-live="polite">
      <span className="who">Preparación</span>
      <span className="small muted">{ready} de 2 competidores listos. La cuenta regresiva arranca cuando estén los dos.</span>
    </section>
  );
}

export function ResultBanner({ result, aliases }: { result: NonNullable<LiveView["result"]>; aliases: [string, string] }) {
  const v1 = result.public_votes["1"] ?? 0;
  const v2 = result.public_votes["2"] ?? 0;
  const max = Math.max(1, v1 + v2);
  const title =
    result.outcome === "ganador" && result.winner_slot ? aliases[result.winner_slot - 1]
    : result.outcome === "empate" ? "Empate"
    : result.outcome === "sin_votos" ? "Sin votos"
    : "Sin resultado";
  return (
    <section className="card result-banner" aria-labelledby="resultado">
      <span className="eyebrow" id="resultado">
        {result.method === "voto_del_publico" ? "Favorito del público" : result.method === "jurado" ? "Ganador por jurado" : "Resultado"}
      </span>
      <span className={`winner ${result.winner_slot === 1 ? "pink" : result.winner_slot === 2 ? "blue" : ""}`}>{title}</span>
      {(result.method === "voto_del_publico" || result.method === "jurado") && (
        <div className="score-bars" aria-label={result.method === "jurado" ? "Distinción del público" : "Votos del público"}>
          {result.method === "jurado" && <span className="small muted">Distinción del público (no decide el cruce)</span>}
          {[1, 2].map((s) => {
            const n = s === 1 ? v1 : v2;
            return (
              <div className="bar" key={s}>
                <span>{aliases[s - 1]}</span>
                <span className="track"><span style={{ width: `${(n / max) * 100}%`, background: s === 1 ? "var(--pink)" : "var(--blue)" }} /></span>
                <strong className="tabular">{n}</strong>
              </div>
            );
          })}
        </div>
      )}
      {result.detail && <p className="small muted" style={{ margin: 0 }}>{result.detail}</p>}
      <p className="small muted" style={{ margin: 0 }}>
        {result.official ? "Resultado oficial del campeonato." : "Batalla casual: no cambia la clasificación oficial."}
      </p>
    </section>
  );
}
