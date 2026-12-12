import { ImageResponse } from "next/og";
import { readFileSync } from "node:fs";
import path from "node:path";
import { formatInZone, zoneLabel } from "@/lib/time";

// Fuentes del sistema visual (licencia OFL), leídas una vez por proceso.
let fonts: { name: string; data: Buffer; weight: 600 | 800 }[] | null = null;
function loadFonts() {
  const dir = path.join(process.cwd(), "src/lib/fonts");
  fonts ??= [
    { name: "Display", data: readFileSync(path.join(dir, "BigShoulders-ExtraBold.ttf")), weight: 800 },
    { name: "Body", data: readFileSync(path.join(dir, "InstrumentSans-SemiBold.ttf")), weight: 600 },
  ];
  return fonts;
}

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
          background: vertical ? "linear-gradient(180deg, #3a0f27 0%, #0d0d0f 40%, #0d0d0f 62%, #0f2440 100%)" : "linear-gradient(90deg, #3a0f27 0%, #0d0d0f 40%, #0d0d0f 60%, #0f2440 100%)", color: "#f6f1e7",
          padding: vertical ? 90 : 60, fontFamily: "Body",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", fontFamily: "Display", fontSize: vertical ? 72 : 52, letterSpacing: 1 }}>
            RON<span style={{ color: "#c6f432" }}>DA</span>
          </div>
          {d.isTest && (
            <div style={{ display: "flex", background: "#ffc24b", color: "#0d0d0f", padding: "8px 20px", borderRadius: 999, fontSize: vertical ? 32 : 24, fontWeight: 800 }}>
              PRUEBA
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", alignItems: "center", justifyContent: "center", gap: vertical ? 30 : 40 }}>
          <Mc name={d.a} level={d.levelA} size={big} color="#ff4fa3" />
          <div style={{ display: "flex", fontFamily: "Display", fontSize: big * 0.8, color: "#c6f432" }}>vs</div>
          <Mc name={d.b} level={d.levelB} size={big} color="#4fa8ff" />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", fontSize: vertical ? 40 : 30, color: "#ff4fa3", fontWeight: 600 }}>
            {STATUS_TEXT[d.status] ?? d.status}
          </div>
          <div style={{ display: "flex", fontSize: vertical ? 44 : 34, fontWeight: 700 }}>{when}</div>
        </div>
      </div>
    ),
    { ...size, fonts: loadFonts().map((f) => ({ name: f.name, data: f.data, weight: f.weight, style: "normal" as const })) },
  );
}

function Mc({ name, level, size, color }: { name: string; level?: number; size: number; color: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
      <div style={{ display: "flex", width: size * 0.6, height: 8, borderRadius: 4, background: color }} />
      <div style={{ display: "flex", fontFamily: "Display", fontSize: size * 1.35, lineHeight: 1, maxWidth: 900 }}>{name}</div>
      {level !== undefined && <div style={{ display: "flex", fontSize: size * 0.4, color: "#a9a4ac" }}>Nivel {level}</div>}
    </div>
  );
}
