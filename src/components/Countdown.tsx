"use client";

import { useEffect, useState } from "react";

/**
 * Cuenta regresiva corregida con la hora del servidor (no confía en el reloj
 * del dispositivo). Se actualiza cada segundo; anuncia por lector de pantalla
 * solo cada minuto para no saturar.
 */
export function Countdown({ targetIso, serverNowIso }: { targetIso: string; serverNowIso: string }) {
  const [skew] = useState(() => new Date(serverNowIso).getTime() - Date.now());
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now() + skew);
    const t = setInterval(() => setNow(Date.now() + skew), 1000);
    return () => clearInterval(t);
  }, [skew]);
  const target = new Date(targetIso).getTime();
  const left = Math.max(0, target - (now ?? new Date(serverNowIso).getTime()));
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  if (left === 0) return <p className="pill lime" role="status">¡Es la hora!</p>;
  return (
    <div>
      <div className="countdown" aria-hidden="true">
        {d > 0 && <div><span key={`d${d}`}>{d}</span><small>días</small></div>}
        <div><span key={`h${h}`}>{String(h).padStart(2, "0")}</span><small>horas</small></div>
        <div><span key={`m${m}`}>{String(m).padStart(2, "0")}</span><small>min</small></div>
        <div><span key={`s${s}`}>{String(s).padStart(2, "0")}</span><small>seg</small></div>
      </div>
      <p className="sr-only" aria-live="polite">Faltan {d > 0 ? `${d} días, ` : ""}{h} horas y {m} minutos</p>
    </div>
  );
}

/** Hora en la zona del dispositivo de quien mira (se calcula en el navegador). */
/** Muestra la hora en el reloj del dispositivo solo si difiere de la que ya se muestra. */
export function LocalTime({ iso, shownZone }: { iso: string; shownZone: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
    const local = new Intl.DateTimeFormat("es-AR", opts).format(new Date(iso));
    const shown = new Intl.DateTimeFormat("es-AR", { ...opts, timeZone: shownZone }).format(new Date(iso));
    setText(local === shown ? null : `En el reloj de este dispositivo: ${local}`);
  }, [iso, shownZone]);
  return text ? <p className="small muted" style={{ margin: 0 }}>{text}</p> : null;
}
