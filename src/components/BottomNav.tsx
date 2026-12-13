"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Inicio", icon: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" },
  { href: "/rivales", label: "Rivales", icon: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10a7 7 0 0 1 14 0M17 3a4 4 0 0 1 0 8m5 10a7 7 0 0 0-4-6.3" },
  { href: "/agenda", label: "Agenda", icon: "M4 5h16v16H4zM4 10h16M9 3v4m6-4v4" },
  { href: "/campeonatos", label: "Torneos", icon: "M7 4h10v3a5 5 0 0 1-10 0zM5 5H3v2a4 4 0 0 0 4 4M19 5h2v2a4 4 0 0 1-4 4M12 12v4m-4 4h8l-1-4H9z" },
  { href: "/cuenta", label: "Cuenta", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0" },
];

const more = [
  { href: "/ranking", label: "Ranking" },
  { href: "/medios", label: "Sala de prueba" },
  { href: "/legal", label: "Reglas y políticas" },
];

/**
 * Navegación principal. En celular es la barra flotante de abajo; desde 768 px
 * pasa a ser un riel lateral y desde 1100 px un panel lateral completo con la
 * marca, la acción principal y enlaces secundarios.
 */
export function BottomNav({ envLabel }: { envLabel?: string | null }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      <Link className="brand side-only" href="/" aria-label="RONDA, inicio">RONDA</Link>
      <div className="nav-items">
        {items.map((it) => {
          const active = isActive(it.href);
          return (
            <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={it.icon} />
              </svg>
              <span>{it.label}</span>
            </Link>
          );
        })}
      </div>
      <div className="side-more side-only">
        <p className="side-label">Más</p>
        {more.map((it) => (
          <Link key={it.href} href={it.href} aria-current={isActive(it.href) ? "page" : undefined}>{it.label}</Link>
        ))}
      </div>
      <div className="side-foot side-only">
        <Link className="btn block" href="/buscar">Buscar rival</Link>
        {envLabel && <span className="env-badge" title="Todo el contenido es de prueba">{envLabel}</span>}
      </div>
    </nav>
  );
}
