"use client";

import { useEffect, useRef } from "react";

/**
 * Número que sube hasta su valor cuando entra en pantalla, una sola vez.
 * Adaptado de Magic UI «Number Ticker» (MIT, github.com/magicuidesign/magicui):
 * sin la dependencia `motion`, con una curva de salida en vez del resorte, y quieto
 * con movimiento reducido. El valor real está en el HTML desde el servidor.
 */
export function NumberTicker({ value, duration = 900 }: { value: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || value === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = String(Math.round(value * eased));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      el.textContent = "0";
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [value, duration]);
  return <span ref={ref} className="tabular">{value}</span>;
}
