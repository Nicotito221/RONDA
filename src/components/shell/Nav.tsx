"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

type Item = { href: string; label: string; icon: string };

const ICONS = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  rivals: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10a7 7 0 0 1 14 0M17 3a4 4 0 0 1 0 8m5 10a7 7 0 0 0-4-6.3",
  agenda: "M4 5h16v16H4zM4 10h16M9 3v4m6-4v4",
  trophy: "M7 4h10v3a5 5 0 0 1-10 0zM5 5H3v2a4 4 0 0 0 4 4M19 5h2v2a4 4 0 0 1-4 4M12 12v4m-4 4h8l-1-4H9z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0",
  chart: "M4 20V10m6 10V4m6 16v-7m4 7H2",
};

export const TOP_ITEMS: Item[] = [
  { href: "/", label: "Inicio", icon: ICONS.home },
  { href: "/rivales", label: "Rivales", icon: ICONS.rivals },
  { href: "/agenda", label: "Agenda", icon: ICONS.agenda },
  { href: "/campeonatos", label: "Torneos", icon: ICONS.trophy },
  { href: "/ranking", label: "Ranking", icon: ICONS.chart },
];

export const TAB_ITEMS: Item[] = [
  { href: "/", label: "Inicio", icon: ICONS.home },
  { href: "/rivales", label: "Rivales", icon: ICONS.rivals },
  { href: "/agenda", label: "Agenda", icon: ICONS.agenda },
  { href: "/campeonatos", label: "Torneos", icon: ICONS.trophy },
  { href: "/cuenta", label: "Cuenta", icon: ICONS.user },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Lista de navegación con un indicador que se desliza hasta el ítem activo.
 * El indicador se mueve solo con transform (translate + ancho medido), así que
 * no provoca reflujo; sin JavaScript queda el fondo del ítem activo.
 */
export function NavList({ items, variant, label }: { items: Item[]; variant: "top" | "tab"; label: string }) {
  const pathname = usePathname();
  const listRef = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number; ready: boolean }>({ x: 0, w: 0, ready: false });
  const activeIndex = items.findIndex((it) => isActive(pathname, it.href));

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const el = list.querySelectorAll<HTMLElement>("a")[activeIndex];
      if (!el) return setInd((s) => ({ ...s, w: 0 }));
      setInd((s) => ({ ...s, x: el.offsetLeft, w: el.offsetWidth }));
    };
    measure();
    // La primera ubicación se pone sin animar; desde ahí, cada cambio se desliza.
    const raf = requestAnimationFrame(() => setInd((s) => ({ ...s, ready: true })));
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [activeIndex]);

  return (
    <nav className={`nav nav-${variant}`} aria-label={label}>
      <div className="nav-list" ref={listRef} data-ready={ind.ready ? "" : undefined}>
        <span
          className="nav-indicator"
          aria-hidden="true"
          style={{ transform: `translateX(${ind.x}px)`, width: ind.w, opacity: ind.w ? 1 : 0 }}
        />
        {items.map((it, i) => (
          <Link key={it.href} href={it.href} aria-current={i === activeIndex ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={it.icon} />
            </svg>
            <span>{it.label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
