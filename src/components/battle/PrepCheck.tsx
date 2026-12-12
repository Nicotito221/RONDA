"use client";

import { useEffect, useRef, useState } from "react";

type State = "wait" | "ok" | "bad";

/**
 * Comprobación técnica antes de «Estoy listo»: cámara y micrófono reales
 * (con vista previa y nivel de voz), auriculares, conexión y beat. Libera la
 * cámara al salir. El servidor exige cámara, micrófono y auriculares.
 */
export function PrepCheck({ publicId, action, iAmReady }: { publicId: string; action: (fd: FormData) => void; iAmReady: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<State>("wait");
  const [mic, setMic] = useState<State>("wait");
  const [level, setLevel] = useState(0);
  const [net, setNet] = useState<{ state: State; ms?: number }>({ state: "wait" });
  const [headphones, setHeadphones] = useState(false);
  const [beat, setBeat] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioCtx = useRef<AudioContext | null>(null);
  useEffect(() => {
    (async () => {
      const t0 = performance.now();
      const r = await fetch("/api/salud", { cache: "no-store" }).catch(() => null);
      setNet(r?.ok ? { state: "ok", ms: Math.round(performance.now() - t0) } : { state: "bad" });
    })();
    return () => {
      void audioCtx.current?.close();
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, []);

  async function testDevices() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: { echoCancellation: true, noiseSuppression: false } });
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = s;
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      setCam(s.getVideoTracks().length > 0 ? "ok" : "bad");
      setMic(s.getAudioTracks().length > 0 ? "ok" : "bad");
      void audioCtx.current?.close();
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const an = ctx.createAnalyser();
      ctx.createMediaStreamSource(s).connect(an);
      const data = new Uint8Array(an.frequencyBinCount);
      const loop = () => {
        an.getByteTimeDomainData(data);
        let peak = 0;
        for (const x of data) peak = Math.max(peak, Math.abs(x - 128));
        setLevel(peak / 128);
        if (stream.current === s) requestAnimationFrame(loop);
      };
      loop();
    } catch {
      setCam("bad");
      setMic("bad");
      setError("No pudimos usar la cámara o el micrófono. Revisá los permisos del navegador y probá de nuevo.");
    }
  }

  const checks = { camara: cam === "ok", microfono: mic === "ok", auriculares: headphones, conexion: net.state === "ok", beat };
  const canReady = checks.camara && checks.microfono && checks.auriculares;
  const label = (s: State, ok: string) => (s === "ok" ? ok : s === "bad" ? "Falla" : "Sin probar");

  return (
    <section className="card accent stack" aria-labelledby="prep">
      <h2 id="prep" style={{ margin: 0 }}>Preparación</h2>
      <video ref={video} className="preview" muted playsInline aria-label="Vista previa de tu cámara" hidden={cam !== "ok"} />
      <ul className="checklist">
        <li><span>Cámara</span><span className={`state ${cam}`}>{label(cam, "Funciona")}</span></li>
        <li>
          <span>Micrófono</span>
          <span className={`state ${mic}`}>{mic === "ok" ? <meter min={0} max={1} value={level} aria-label="Nivel de tu voz" /> : label(mic, "")}</span>
        </li>
        <li><span>Conexión</span><span className={`state ${net.state}`}>{net.state === "ok" ? `${net.ms} ms al servidor` : label(net.state, "")}</span></li>
      </ul>
      {cam !== "ok" && <button type="button" className="btn secondary block" onClick={testDevices}>Probar cámara y micrófono</button>}
      {error && <p className="notice error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <label className="check"><input type="checkbox" checked={headphones} onChange={(e) => setHeadphones(e.target.checked)} /> Tengo auriculares puestos (evitan que el beat vuelva por tu micrófono)</label>
      <label className="check"><input type="checkbox" checked={beat} onChange={(e) => setBeat(e.target.checked)} /> Escuché el beat de prueba en la sala de medios</label>
      <form action={action}>
        <input type="hidden" name="id" value={publicId} />
        <input type="hidden" name="checks" value={JSON.stringify(checks)} />
        <input type="hidden" name="ready" value={iAmReady ? "0" : "1"} />
        <button className={`btn block ${iAmReady ? "secondary" : ""}`} type="submit" disabled={!iAmReady && !canReady}>
          {iAmReady ? "Ya no estoy listo" : "Estoy listo"}
        </button>
      </form>
      {!iAmReady && !canReady && <p className="small muted" style={{ margin: 0 }}>Para confirmar, probá cámara y micrófono y marcá los auriculares.</p>}
    </section>
  );
}
