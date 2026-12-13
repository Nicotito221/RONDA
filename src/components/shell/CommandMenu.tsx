"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Menú de comandos (Ctrl/⌘ + K) para saltar a cualquier pantalla o buscar un rival por nombre.
 * Estructura y comportamiento tomados de shadcn/ui «Command» (MIT, github.com/shadcn-ui/ui):
 * diálogo con campo de búsqueda arriba, grupos con título tenue, ítem activo resaltado,
 * atajo a la derecha y «sin resultados». Sin dependencias: <dialog> nativo (atrapa el foco
 * y cierra con Esc), flechas para moverse y Enter para ir.
 */
type Item = { label: string; href: string; group: string; hint?: string };

const ITEMS: Item[] = [
  { group: "Ir a", label: "Inicio", href: "/" },
  { group: "Ir a", label: "Rivales", href: "/rivales" },
  { group: "Ir a", label: "Agenda", href: "/agenda" },
  { group: "Ir a", label: "Campeonatos", href: "/campeonatos" },
  { group: "Ir a", label: "Ranking", href: "/ranking" },
  { group: "Ir a", label: "Tu cuenta", href: "/cuenta" },
  { group: "Ir a", label: "Propuestas", href: "/propuestas" },
  { group: "Acciones", label: "Buscar rival por nivel", href: "/buscar", hint: "Batallar ahora o programar" },
  { group: "Acciones", label: "Probar audio y video", href: "/medios", hint: "Sala de prueba" },
  { group: "Acciones", label: "Ver campeonatos abiertos", href: "/campeonatos?estado=inscripcion_abierta" },
  { group: "Ayuda", label: "Reglas y políticas", href: "/legal" },
];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function CommandMenu() {
  const router = useRouter();
  const dlg = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [mac, setMac] = useState(false);

  const results = useMemo(() => {
    const n = norm(q.trim());
    const list = n ? ITEMS.filter((i) => norm(`${i.label} ${i.hint ?? ""}`).includes(n)) : ITEMS;
    return q.trim()
      ? [...list, { group: "Rivales", label: `Buscar «${q.trim()}» entre los artistas`, href: `/rivales?q=${encodeURIComponent(q.trim())}` }]
      : list;
  }, [q]);

  const open = () => { setQ(""); setActive(0); dlg.current?.showModal(); requestAnimationFrame(() => input.current?.focus()); };
  const close = () => dlg.current?.close();
  const go = (href: string) => { close(); router.push(href); };

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dlg.current?.open) close(); else open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && results[active]) { e.preventDefault(); go(results[active].href); }
  };

  let lastGroup = "";
  return (
    <>
      <button type="button" className="cmdk-trigger only-wide" onClick={open} aria-keyshortcuts="Control+K Meta+K">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3-4.35-4.35" /></svg>
        <span>Buscar…</span>
        <kbd>{mac ? "⌘" : "Ctrl"} K</kbd>
      </button>
      <dialog ref={dlg} className="cmdk" aria-label="Menú de comandos" onClick={(e) => { if (e.target === dlg.current) close(); }}>
        <div className="cmdk-input">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3-4.35-4.35" /></svg>
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={onListKey}
            placeholder="Buscá una pantalla o un artista…"
            aria-label="Buscar"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={results[active] ? `cmdk-${active}` : undefined}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="cmdk-list" className="cmdk-list" role="listbox" aria-label="Resultados">
          {results.length === 0 && <li className="cmdk-empty">Sin resultados.</li>}
          {results.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <li key={it.href + it.label} role="presentation">
                {head && <p className="cmdk-group" aria-hidden="true">{head}</p>}
                <div
                  id={`cmdk-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="cmdk-item"
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(it.href)}
                >
                  <span>{it.label}</span>
                  {it.hint && <span className="cmdk-hint">{it.hint}</span>}
                  {i === active && <kbd aria-hidden="true">↵</kbd>}
                </div>
              </li>
            );
          })}
        </ul>
      </dialog>
    </>
  );
}
