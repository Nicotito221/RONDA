"use client";

import { useEffect, useRef } from "react";

/**
 * Momento «liquid-type» de taste-skill (assets/moments/liquid-type, MIT, leonxlnx/taste-skill),
 * repartido para esta página con `moments.mjs pick --page gaming`.
 * Un titular grande que ondula como visto a través del agua donde pasa el puntero y vuelve a quedar
 * nítido en un segundo. Es un solo filtro SVG que se pone solo mientras hay onda: en reposo es texto
 * normal. En pantallas táctiles, celulares o con movimiento reducido queda quieto.
 */
let uid = 0;

export function LiquidType({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const type = ref.current;
    if (!type) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = matchMedia("(pointer: coarse)").matches;
    const phone = matchMedia("(max-width: 639px)").matches;
    if (reduced || coarse || phone || typeof SVGFEDisplacementMapElement === "undefined") return;

    const ns = "http://www.w3.org/2000/svg";
    const id = `liquid-${++uid}`;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute;pointer-events:none";
    svg.innerHTML = `<filter id="${id}" x="-5%" y="-20%" width="110%" height="140%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.013" numOctaves="1" seed="7"/><feDisplacementMap in="SourceGraphic" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter>`;
    document.body.append(svg);
    const turb = svg.querySelector("feTurbulence")!;
    const disp = svg.querySelector("feDisplacementMap")!;
    const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

    let energy = 0, raf = 0, on = false, lastX = 0, lastY = 0, hasLast = false, t0 = 0, px = 0.5;
    const reach = 0.3;
    const apply = () => {
      const sc = Math.min(44, energy);
      if (sc < 0.6) { if (on) { type.style.filter = ""; on = false; } return false; }
      disp.setAttribute("scale", sc.toFixed(1));
      const dx = 0.006 + (px - 0.5) * 0.002, dy = 0.013 + Math.sin(t0 / 700) * 0.003;
      turb.setAttribute("baseFrequency", `${dx.toFixed(4)} ${dy.toFixed(4)}`);
      if (!on) { type.style.filter = `url(#${id})`; on = true; }
      return true;
    };
    const tick = (now: number) => {
      raf = 0;
      t0 = now;
      energy *= 0.93;
      if (apply()) raf = requestAnimationFrame(tick);
      else energy = 0;
    };
    const move = (e: PointerEvent) => {
      const r = type.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const inside = x > -r.width * 0.04 && x < r.width * 1.04 && y > -r.height * 0.2 && y < r.height * 1.2;
      if (!inside) { hasLast = false; return; }
      px = clamp(x / r.width);
      if (hasLast) {
        const v = Math.hypot(e.clientX - lastX, e.clientY - lastY);
        energy = Math.min(44, energy + Math.min(9, v * 0.3) * (0.5 + reach));
      }
      lastX = e.clientX; lastY = e.clientY; hasLast = true;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const leave = () => { hasLast = false; };
    const host = type.parentElement ?? type;
    host.addEventListener("pointermove", move, { passive: true });
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      if (raf) cancelAnimationFrame(raf);
      type.style.filter = "";
      svg.remove();
    };
  }, []);

  return <h2 ref={ref} className={className}>{children}</h2>;
}
