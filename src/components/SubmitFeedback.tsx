"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Respuesta inmediata al enviar cualquier formulario: el botón que lo envió
 * queda «ocupado» (aria-busy) con un indicador hasta que la pantalla cambia.
 * No deshabilita el botón ni frena el envío. Se limpia apenas la pantalla
 * cambia (nueva ruta o contenido actualizado por la acción) o a los 6 s.
 */
export function SubmitFeedback() {
  const pathname = usePathname();
  useEffect(() => {
    const timers = new Map<HTMLElement, number>();
    const clear = (el: HTMLElement) => { el.removeAttribute("aria-busy"); timers.delete(el); };
    const onSubmit = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      const btn = (e.submitter as HTMLElement | null) ?? (e.target as HTMLFormElement).querySelector<HTMLElement>("button[type=submit], button:not([type])");
      if (!btn || !btn.classList.contains("btn")) return;
      btn.setAttribute("aria-busy", "true");
      window.clearTimeout(timers.get(btn));
      timers.set(btn, window.setTimeout(() => clear(btn), 6000));
      observer.disconnect();
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    };
    const observer = new MutationObserver(() => {
      observer.disconnect();
      timers.forEach((t, el) => { window.clearTimeout(t); clear(el); });
    });
    document.addEventListener("submit", onSubmit);
    return () => { document.removeEventListener("submit", onSubmit); observer.disconnect(); };
  }, []);
  useEffect(() => {
    document.querySelectorAll<HTMLElement>(".btn[aria-busy='true']").forEach((el) => el.removeAttribute("aria-busy"));
  }, [pathname]);
  return null;
}
