import { ImageResponse } from "next/og";
import { formatInZone, zoneLabel } from "@/lib/time";

export interface PosterData {
  a: string;
  b: string;
  levelA?: number;
  levelB?: number;
  status: string;
  startAt: string | null;
  timeZone: string;
  isTest: boolean;
}

const STATUS_TEXT: Record<string, string> = {
  rival_confirmado: "Rival confirmado",
  programacion_pendiente: "Acordando horario",
  preparacion_inmediata: "¡Batalla ahora!",
  programada: "Batalla programada",
  check_in: "Check-in abierto",
  en_curso: "En vivo",
  finalizada: "Finalizada",
  cancelada: "Cancelada",
  sin_resultado: "Sin resultado",
};

/** Cartel del encuentro como imagen: vista previa social (1200×630) o historia (1080×1920). */
export function posterImage(d: PosterData, size: { width: number; height: number }): ImageResponse {
  const vertical = size.height > size.width;
  const when = d.startAt ? `${formatInZone(d.startAt, d.timeZone)} (${zoneLabel(d.startAt, d.timeZone)})` : STATUS_TEXT[d.status] ?? d.status;
  const big = vertical ? 96 : 72;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
          background: "linear-gradient(135deg, #0d0d0f 0%, #17171b 55%, #2a0f1f 100%)", color: "#f6f1e7",
          padding: vertical ? 90 : 60, fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", fontSize: vertical ? 64 : 44, fontWeight: 900, letterSpacing: 2 }}>
            RON<span style={{ color: "#c6f432" }}>DA</span>
          </div>
          {d.isTest && (
            <div style={{ display: "flex", background: "#ffc24b", color: "#0d0d0f", padding: "8px 20px", borderRadius: 999, fontSize: vertical ? 32 : 24, fontWeight: 800 }}>
              PRUEBA
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", alignItems: "center", justifyContent: "center", gap: vertical ? 30 : 40 }}>
          <Mc name={d.a} level={d.levelA} size={big} />
          <div style={{ display: "flex", fontSize: big, fontWeight: 900, color: "#c6f432" }}>VS</div>
          <Mc name={d.b} level={d.levelB} size={big} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", fontSize: vertical ? 40 : 30, color: "#ff4fa3", fontWeight: 800, textTransform: "uppercase" }}>
            {STATUS_TEXT[d.status] ?? d.status}
          </div>
          <div style={{ display: "flex", fontSize: vertical ? 44 : 34, fontWeight: 700 }}>{when}</div>
        </div>
      </div>
    ),
    size,
  );
}

function Mc({ name, level, size }: { name: string; level?: number; size: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
      <div style={{ display: "flex", fontSize: size, fontWeight: 900, textTransform: "uppercase", maxWidth: 900 }}>{name}</div>
      {level !== undefined && <div style={{ display: "flex", fontSize: size * 0.4, color: "#a9a4ac" }}>Nivel {level}</div>}
    </div>
  );
}
