"use client";

import { useEffect } from "react";

/**
 * Luz que sigue al puntero sobre las tarjetas con enlace (borde e interior).
 * Adaptado de Magic UI «Magic Card», modo gradient (MIT, github.com/magicuidesign/magicui):
 * en vez de envolver cada tarjeta, un solo oyente escribe --mx/--my en la tarjeta bajo el
 * puntero y el CSS (.spot) pinta el degradé. Solo con mouse; nada en táctiles ni con
 * movimiento reducido.
 */
const SEL = ".t-card, .battle-card, .feature-battle, .user-btn, .choice, a.card";

export function Spotlight() {
  useEffect(() => {
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const paint = () => {
      raf = 0;
      if (!last) return;
      const card = (last.target as Element | null)?.closest?.(SEL) as HTMLElement | null;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${last.clientX - r.left}px`);
      card.style.setProperty("--my", `${last.clientY - r.top}px`);
    };
    const move = (e: PointerEvent) => { last = e; if (!raf) raf = requestAnimationFrame(paint); };
    document.addEventListener("pointermove", move, { passive: true });
    document.documentElement.classList.add("has-spot");
    return () => { document.removeEventListener("pointermove", move); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
