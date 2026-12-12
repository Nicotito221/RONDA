"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioPresets,
  ConnectionQuality,
  DisconnectReason,
  LocalVideoTrack,
  ParticipantEvent,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  createLocalVideoTrack,
  type LocalTrackPublication,
  type RemoteParticipant,
  type RemoteTrack,
} from "livekit-client";
import { createAudioMix, type AudioMix } from "./audio-mix";

type Phase = "inactivo" | "conectando" | "conectado" | "reconectando" | "desconectado" | "error";

interface Credential {
  token: string;
  url: string;
  role: "competidor" | "espectador";
  identity: string;
}

interface Stats {
  rttMs: number | null;
  jitterMs: number | null;
  lossPct: number | null;
  quality: string;
}

const PHASE_LABEL: Record<Phase, string> = {
  inactivo: "Sin conectar",
  conectando: "Conectando…",
  conectado: "Conectado",
  reconectando: "Reconectando…",
  desconectado: "Desconectado",
  error: "Error",
};

const QUALITY_LABEL: Record<string, string> = {
  [ConnectionQuality.Excellent]: "excelente",
  [ConnectionQuality.Good]: "buena",
  [ConnectionQuality.Poor]: "mala",
  [ConnectionQuality.Lost]: "perdida",
  [ConnectionQuality.Unknown]: "desconocida",
};

const ERROR_TEXT: Record<string, string> = {
  privada: "Esta sala es privada.",
  sala_cerrada: "La sala está cerrada.",
  no_encontrada: "La sala no existe.",
  demasiados_pedidos: "Demasiados intentos. Esperá un minuto.",
  sala_no_abierta: "La sala todavía no está abierta.",
};

export function MediaRoom({ publicId, isCompetitor }: { publicId: string; isCompetitor: boolean }) {
  const roomRef = useRef<Room | null>(null);
  const mixRef = useRef<AudioMix | null>(null);
  const camRef = useRef<LocalVideoTrack | null>(null);
  const audioPubRef = useRef<LocalTrackPublication | null>(null);
  const localVideoEl = useRef<HTMLVideoElement | null>(null);
  const leavingRef = useRef(false);

  const [phase, setPhase] = useState<Phase>("inactivo");
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [remotes, setRemotes] = useState<RemoteParticipant[]>([]);
  const [devices, setDevices] = useState<{ mics: MediaDeviceInfo[]; cams: MediaDeviceInfo[] }>({ mics: [], cams: [] });
  const [micId, setMicId] = useState<string>("");
  const [camId, setCamId] = useState<string>("");
  const [voiceOn, setVoiceOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [beatOn, setBeatOn] = useState(false);
  const [beatVol, setBeatVol] = useState(0.5);
  const [level, setLevel] = useState(0);
  const [stats, setStats] = useState<Stats>({ rttMs: null, jitterMs: null, lossPct: null, quality: "desconocida" });
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());

  const addLog = useCallback((msg: string) => {
    const t = new Date().toLocaleTimeString("es-AR", { hour12: false });
    setLog((l) => [`${t} ${msg}`, ...l].slice(0, 80));
  }, []);

  const refreshRemotes = useCallback(() => {
    const r = roomRef.current;
    if (!r) return setRemotes([]);
    // Solo se muestran competidores: el público no tiene medios ni tile.
    setRemotes([...r.remoteParticipants.values()].filter((p) => roleOf(p.metadata) === "competidor"));
  }, []);

  const releaseLocal = useCallback(async () => {
    camRef.current?.stop();
    camRef.current = null;
    if (mixRef.current) await mixRef.current.close().catch(() => undefined);
    mixRef.current = null;
    audioPubRef.current = null;
    setBeatOn(false);
    setLevel(0);
  }, []);

  const fetchCredential = useCallback(async (): Promise<Credential> => {
    const res = await fetch("/api/medios/credencial", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ publicId }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(ERROR_TEXT[data.error as string] ?? "No pudimos obtener acceso a la sala.");
    return data as Credential;
  }, [publicId]);

  const connect = useCallback(async () => {
    setError(null);
    leavingRef.current = false;
    setPhase("conectando");
    try {
      const cred = await fetchCredential();
      addLog(`Credencial emitida: ${cred.role}`);
      const room = new Room({ adaptiveStream: true, dynacast: true, disconnectOnPageLeave: true });
      roomRef.current = room;

      room
        .on(RoomEvent.Reconnecting, () => { setPhase("reconectando"); addLog("Conexión perdida: reconectando a la misma sala…"); })
        .on(RoomEvent.Reconnected, () => { setPhase("conectado"); addLog("Reconectado a la misma sala"); })
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          setPhase("desconectado");
          addLog(`Desconectado (${reason !== undefined ? DisconnectReason[reason] : "sin motivo"})`);
          setRemotes([]);
          if (!leavingRef.current) void releaseLocal();
        })
        .on(RoomEvent.ParticipantConnected, (p) => { addLog(`Entró ${p.name || "alguien"} (${roleOf(p.metadata)})`); refreshRemotes(); })
        .on(RoomEvent.ParticipantDisconnected, (p) => { addLog(`Salió ${p.name || "alguien"}`); refreshRemotes(); })
        .on(RoomEvent.TrackSubscribed, (_t: RemoteTrack, _pub, p) => { addLog(`Recibiendo ${_t.kind === Track.Kind.Audio ? "audio" : "video"} de ${p.name}`); refreshRemotes(); })
        .on(RoomEvent.ActiveSpeakersChanged, (ps) => setSpeaking(new Set(ps.map((p) => p.identity))))
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedsAudioUnlock(!room.canPlaybackAudio))
        .on(RoomEvent.ConnectionQualityChanged, (q, p) => {
          if (p.isLocal) setStats((s) => ({ ...s, quality: QUALITY_LABEL[q] ?? String(q) }));
        })
        .on(RoomEvent.MediaDevicesError, (e: Error) => { addLog(`Error de dispositivo: ${e.message}`); setError("No pudimos usar la cámara o el micrófono. Revisá los permisos del navegador."); });

      await room.connect(cred.url, cred.token, { autoSubscribe: true });
      setPhase("conectado");
      addLog(`Conectado a ${cred.url}`);
      refreshRemotes();
      setNeedsAudioUnlock(!room.canPlaybackAudio);
      setStats((s) => ({ ...s, quality: QUALITY_LABEL[room.localParticipant.connectionQuality] ?? s.quality }));

      if (cred.role === "competidor") await publishLocal(room);
    } catch (e) {
      setPhase("error");
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        /could not establish|websocket|Failed to fetch|NetworkError|signal connection/i.test(msg)
          ? "No pudimos conectar con el servidor de medios. ¿Está corriendo `npm run medios`?"
          : msg,
      );
      addLog(`Error: ${msg}`);
      roomRef.current?.disconnect();
      await releaseLocal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchCredential, addLog, refreshRemotes, releaseLocal, micId, camId]);

  async function publishLocal(room: Room) {
    const mix = await createAudioMix(micId || undefined);
    mixRef.current = mix;
    mix.setBeatVolume(beatVol);
    audioPubRef.current = await room.localParticipant.publishTrack(mix.outputTrack, {
      source: Track.Source.Microphone,
      name: "mezcla-voz-beat",
      // Música + voz: sin DTX (cortaría el beat en silencios) y con redundancia.
      dtx: false,
      red: true,
      audioPreset: AudioPresets.music,
    });
    addLog("Publicando mezcla de voz y beat");
    try {
      const cam = await createLocalVideoTrack({ deviceId: camId || undefined, resolution: VideoPresets.h540.resolution });
      camRef.current = cam;
      await room.localParticipant.publishTrack(cam, { source: Track.Source.Camera, simulcast: true });
      if (localVideoEl.current) cam.attach(localVideoEl.current);
      addLog("Publicando cámara");
    } catch (e) {
      setCamOn(false);
      addLog(`Sin cámara: ${e instanceof Error ? e.message : e}`);
    }
    await loadDevices();
  }

  async function loadDevices() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices({ mics: all.filter((d) => d.kind === "audioinput"), cams: all.filter((d) => d.kind === "videoinput") });
    } catch {
      // sin permisos todavía
    }
  }

  async function leave() {
    leavingRef.current = true;
    await roomRef.current?.disconnect();
    roomRef.current = null;
    await releaseLocal();
    setPhase("inactivo");
    addLog("Saliste de la sala: cámara y micrófono liberados");
  }

  // Al desmontar (cambiar de página): salir y liberar dispositivos.
  useEffect(() => {
    return () => {
      leavingRef.current = true;
      roomRef.current?.disconnect();
      camRef.current?.stop();
      void mixRef.current?.close();
    };
  }, []);

  // Vúmetro de la voz propia.
  useEffect(() => {
    if (phase !== "conectado" || !isCompetitor) return;
    let raf = 0;
    const tick = () => {
      setLevel(mixRef.current?.voiceLevel() ?? 0);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isCompetitor]);

  // Métricas de red cada 2 s (RTT, jitter, pérdida) para documentar límites reales.
  useEffect(() => {
    if (phase !== "conectado") return;
    const t = setInterval(async () => {
      const room = roomRef.current;
      if (!room) return;
      const track = audioPubRef.current?.track ?? firstRemoteAudio(room);
      const report = await track?.getRTCStatsReport().catch(() => undefined);
      if (report) setStats((s) => ({ ...s, ...summarize(report) }));
    }, 2000);
    return () => clearInterval(t);
  }, [phase]);

  function toggleVoice() {
    const on = !voiceOn;
    mixRef.current?.setVoiceEnabled(on);
    setVoiceOn(on);
    addLog(on ? "Micrófono activado" : "Micrófono silenciado (el beat sigue)");
  }
  function toggleBeat() {
    const on = !beatOn;
    mixRef.current?.setBeatEnabled(on);
    setBeatOn(on);
    addLog(on ? "Beat sonando (lo escuchás local y va en tu mezcla)" : "Beat detenido");
  }
  async function toggleCam() {
    const cam = camRef.current;
    if (!cam) return;
    if (camOn) await cam.mute();
    else await cam.unmute();
    setCamOn(!camOn);
  }
  async function switchMic(id: string) {
    setMicId(id);
    const room = roomRef.current;
    if (!room || !mixRef.current) return;
    // Reemplaza la mezcla completa con el nuevo micrófono, en la misma sala.
    if (audioPubRef.current?.track) await room.localParticipant.unpublishTrack(audioPubRef.current.track);
    await mixRef.current.close();
    const mix = await createAudioMix(id || undefined);
    mixRef.current = mix;
    mix.setBeatVolume(beatVol);
    mix.setBeatEnabled(beatOn);
    mix.setVoiceEnabled(voiceOn);
    audioPubRef.current = await room.localParticipant.publishTrack(mix.outputTrack, {
      source: Track.Source.Microphone, name: "mezcla-voz-beat", dtx: false, red: true, audioPreset: AudioPresets.music,
    });
    addLog("Micrófono cambiado");
  }
  async function switchCam(id: string) {
    setCamId(id);
    await camRef.current?.restartTrack({ deviceId: id });
    addLog("Cámara cambiada");
  }

  const connected = phase === "conectado" || phase === "reconectando";

  return (
    <section aria-labelledby="sala-medios" className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 id="sala-medios" style={{ margin: 0 }}>{isCompetitor ? "Tu sala" : "Modo público"}</h2>
        <span className={`pill ${phase === "conectado" ? "lime" : phase === "reconectando" ? "warn" : ""}`} role="status" aria-live="polite">
          {PHASE_LABEL[phase]}
        </span>
      </div>

      {!isCompetitor && (
        <p className="small muted">Mirás gratis. El público solo recibe audio y video: no puede publicar ni cambiar turnos.</p>
      )}
      {error && <div className="notice error" role="alert">{error}</div>}
      {needsAudioUnlock && (
        <div className="notice warn">
          El navegador bloqueó el sonido.{" "}
          <button className="btn secondary" type="button" onClick={() => roomRef.current?.startAudio()}>Activar sonido</button>
        </div>
      )}

      {!connected ? (
        <div className="row">
          <button className="btn" type="button" onClick={connect} disabled={phase === "conectando"}>
            {phase === "desconectado" || phase === "error" ? "Reconectar a la sala" : isCompetitor ? "Entrar con cámara y micrófono" : "Mirar"}
          </button>
          {isCompetitor && <span className="small muted">El navegador te va a pedir permiso de cámara y micrófono.</span>}
        </div>
      ) : (
        <div className="row">
          <button className="btn danger" type="button" onClick={leave}>Salir de la sala</button>
        </div>
      )}

      <div className="stage">
        {isCompetitor && (
          <div className={`tile ${connected && speaking.has(roomRef.current?.localParticipant.identity ?? "") ? "active" : ""}`}>
            <video ref={localVideoEl} muted playsInline autoPlay aria-label="Tu cámara" />
            {!connected && <div className="empty">Tu cámara aparece acá</div>}
            <span className="label">Vos</span>
          </div>
        )}
        {remotes.map((p) => (
          <RemoteTile key={p.identity} participant={p} active={speaking.has(p.identity)} />
        ))}
        {connected && remotes.length === 0 && (
          <div className="tile"><div className="empty">{isCompetitor ? "Esperando a tu rival…" : "Todavía no hay competidores conectados."}</div></div>
        )}
      </div>

      {isCompetitor && connected && (
        <div className="card stack">
          <h3>Controles</h3>
          <div className="row">
            <button className="btn secondary" type="button" onClick={toggleVoice} aria-pressed={!voiceOn}>
              {voiceOn ? "Silenciar micrófono" : "Activar micrófono"}
            </button>
            <button className="btn secondary" type="button" onClick={toggleCam} aria-pressed={!camOn} disabled={!camRef.current}>
              {camOn ? "Apagar cámara" : "Encender cámara"}
            </button>
            <button className={`btn ${beatOn ? "pink" : "secondary"}`} type="button" onClick={toggleBeat} aria-pressed={beatOn}>
              {beatOn ? "Detener beat" : "Tirar beat"}
            </button>
          </div>
          <div>
            <label htmlFor="voz-nivel">Nivel de tu voz</label>
            <div className="meter" id="voz-nivel" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} aria-label="Nivel de tu voz">
              <span style={{ width: `${Math.round(level * 100)}%` }} />
            </div>
          </div>
          <div>
            <label htmlFor="beat-vol">Volumen del beat en la mezcla</label>
            <input id="beat-vol" type="range" min={0} max={1} step={0.05} value={beatVol}
              onChange={(e) => { const v = Number(e.target.value); setBeatVol(v); mixRef.current?.setBeatVolume(v); }} />
          </div>
          <div className="grid two">
            <div className="field">
              <label htmlFor="mic">Micrófono</label>
              <select id="mic" value={micId} onChange={(e) => void switchMic(e.target.value)}>
                <option value="">Predeterminado</option>
                {devices.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Micrófono"}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cam">Cámara</label>
              <select id="cam" value={camId} onChange={(e) => void switchCam(e.target.value)}>
                <option value="">Predeterminada</option>
                {devices.cams.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Cámara"}</option>)}
              </select>
            </div>
          </div>
          <p className="small muted">Usá auriculares. Escuchás el beat en tu dispositivo, pero no tu propia voz.</p>
        </div>
      )}

      {connected && (
        <div className="card">
          <h3>Conexión medida</h3>
          <table>
            <tbody>
              <tr><th scope="row">Calidad</th><td>{stats.quality}</td></tr>
              <tr><th scope="row">Ida y vuelta (RTT)</th><td>{stats.rttMs !== null ? `${stats.rttMs} ms` : "—"}</td></tr>
              <tr><th scope="row">Jitter</th><td>{stats.jitterMs !== null ? `${stats.jitterMs} ms` : "—"}</td></tr>
              <tr><th scope="row">Pérdida de paquetes</th><td>{stats.lossPct !== null ? `${stats.lossPct}%` : "—"}</td></tr>
            </tbody>
          </table>
          <p className="small muted" style={{ marginTop: "0.5rem" }}>
            Valores aproximados del navegador. No prometemos latencia cero: estos números sirven para documentar límites reales.
          </p>
        </div>
      )}

      <details className="card">
        <summary>Registro de la sesión</summary>
        <div className="log" aria-live="off"><ul>{log.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
      </details>
    </section>
  );
}

function RemoteTile({ participant, active }: { participant: RemoteParticipant; active: boolean }) {
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const [hasVideo, setHasVideo] = useState(false);

  useEffect(() => {
    const attachAll = () => {
      let video = false;
      for (const pub of participant.trackPublications.values()) {
        const t = pub.track;
        if (!t || !pub.isSubscribed) continue;
        if (t.kind === Track.Kind.Video && videoEl.current) { t.attach(videoEl.current); video = !pub.isMuted; }
        if (t.kind === Track.Kind.Audio && audioEl.current) t.attach(audioEl.current);
      }
      setHasVideo(video);
    };
    attachAll();
    participant.on(ParticipantEvent.TrackSubscribed, attachAll);
    participant.on(ParticipantEvent.TrackUnsubscribed, attachAll);
    participant.on(ParticipantEvent.TrackMuted, attachAll);
    participant.on(ParticipantEvent.TrackUnmuted, attachAll);
    return () => {
      participant.off(ParticipantEvent.TrackSubscribed, attachAll);
      participant.off(ParticipantEvent.TrackUnsubscribed, attachAll);
      participant.off(ParticipantEvent.TrackMuted, attachAll);
      participant.off(ParticipantEvent.TrackUnmuted, attachAll);
      for (const pub of participant.trackPublications.values()) pub.track?.detach();
    };
  }, [participant]);

  return (
    <div className={`tile ${active ? "active" : ""}`}>
      <video ref={videoEl} playsInline autoPlay aria-label={`Cámara de ${participant.name}`} />
      <audio ref={audioEl} autoPlay />
      {!hasVideo && <div className="empty">{participant.name} sin video</div>}
      <span className="label">{participant.name}</span>
    </div>
  );
}

function roleOf(metadata: string | undefined): string {
  try {
    return (JSON.parse(metadata ?? "{}") as { role?: string }).role ?? "desconocido";
  } catch {
    return "desconocido";
  }
}

function firstRemoteAudio(room: Room) {
  for (const p of room.remoteParticipants.values()) {
    for (const pub of p.audioTrackPublications.values()) if (pub.track) return pub.track;
  }
  return undefined;
}

function summarize(report: RTCStatsReport): Partial<Stats> {
  let rttMs: number | null = null;
  let jitterMs: number | null = null;
  let lossPct: number | null = null;
  report.forEach((s: Record<string, unknown>) => {
    if (s.type === "candidate-pair" && (s.nominated || s.state === "succeeded") && typeof s.currentRoundTripTime === "number") {
      rttMs = Math.round(s.currentRoundTripTime * 1000);
    }
    if ((s.type === "remote-inbound-rtp" || s.type === "inbound-rtp") && s.kind === "audio") {
      if (typeof s.jitter === "number") jitterMs = Math.round(s.jitter * 1000);
      if (typeof s.fractionLost === "number") lossPct = Math.round(s.fractionLost * 1000) / 10;
      else if (typeof s.packetsLost === "number" && typeof s.packetsReceived === "number" && s.packetsReceived > 0) {
        lossPct = Math.round((s.packetsLost / (s.packetsLost + s.packetsReceived)) * 1000) / 10;
      }
    }
  });
  return { rttMs, jitterMs, lossPct };
}
