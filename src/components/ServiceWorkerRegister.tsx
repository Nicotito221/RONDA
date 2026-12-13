"use client";

import { useEffect } from "react";

/** Registra el service worker de la PWA (solo cachea el shell estático; nunca medios ni API). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production" && !window.location.search.includes("sw=1")) {
      // En desarrollo los archivos de /_next/static no cambian de nombre al editarlos:
      // un service worker viejo serviría estilos viejos. Lo quitamos junto con su caché.
      navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
      if ("caches" in window) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {});
      return;
    }
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Sin SW la app funciona igual; solo pierde la pantalla sin conexión.
    });
  }, []);
  return null;
}
