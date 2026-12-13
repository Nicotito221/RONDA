"use client";

import { useEffect, useState } from "react";

/**
 * Indicador de «buscando rival»: cinco puntos que laten en cadena con los colores de la marca.
 * A partir de Uiverse.io, loader de adamgiebl «thin-lionfish-5» (MIT, github.com/uiverse-io/galaxy):
 * mismos puntos y pulso, con la paleta de RONDA y quieto con movimiento reducido.
 */
export function SearchPulse() {
  const tones = ["pink", "blue", "lime", "blue", "pink"];
  return (
    <div className="search-pulse" role="img" aria-label="Buscando rival">
      <div className="dots-pulse" aria-hidden="true">
        {tones.map((t, i) => <span key={i} className={t} />)}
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
