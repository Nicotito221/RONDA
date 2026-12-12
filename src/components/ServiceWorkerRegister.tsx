"use client";

import { useEffect } from "react";

/** Registra el service worker de la PWA (solo cachea el shell estático; nunca medios ni API). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production" && !window.location.search.includes("sw=1")) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Sin SW la app funciona igual; solo pierde la pantalla sin conexión.
    });
  }, []);
  return null;
}
