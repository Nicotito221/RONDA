"use client";

import { useEffect, useState } from "react";

/**
 * Retratos que pasan mientras el servidor busca de verdad. Son siluetas
 * genéricas: no representan personas conectadas ni anticipan el resultado.
 */
export function SearchPulse() {
  const tones = ["pink", "blue", "lime", "pink", "blue", "lime"];
  return (
    <div className="search-pulse" role="img" aria-label="Buscando rival">
      <div className="search-track" aria-hidden="true">
        {[...tones, ...tones].map((t, i) => (
          <span key={i} className={`silhouette ${t}`}>
            <svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="15" r="7" /><path d="M6 38c1-9 7-13 14-13s13 4 14 13z" /></svg>
          </span>
        ))}
      </div>
    </div>
  );
}

function fmt(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Tiempo que falta según el reloj del servidor (corrige el desfase del dispositivo). */
export function SecondsLeft({ until, serverNow }: { until: string; serverNow: string }) {
  const [skew] = useState(() => new Date(serverNow).getTime() - Date.now());
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = new Date(until).getTime() - ((now ?? new Date(serverNow).getTime() - skew) + skew);
  return <span className="tabular">{fmt(left)}</span>;
}
