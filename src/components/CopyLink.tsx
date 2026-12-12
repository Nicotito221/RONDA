"use client";

import { useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Enlace copiado");
    } catch {
      setStatus("No se pudo copiar: seleccioná el enlace manualmente");
    }
  }
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Sala de prueba · RONDA", url });
      } catch {
        // cancelado por la persona
      }
    } else {
      await copy();
    }
  }
  return (
    <div className="stack">
      <label htmlFor="share-url" className="sr-only">Enlace de la sala</label>
      <input id="share-url" type="text" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      <div className="row">
        <button className="btn secondary" type="button" onClick={copy}>Copiar enlace</button>
        <button className="btn secondary" type="button" onClick={share}>Compartir</button>
        <a className="btn secondary" href={`https://wa.me/?text=${encodeURIComponent(`Sumate a la sala de RONDA: ${url}`)}`} target="_blank" rel="noopener noreferrer">
          WhatsApp
        </a>
      </div>
      <p role="status" className="small muted">{status}</p>
    </div>
  );
}
