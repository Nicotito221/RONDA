import { describe, expect, it } from "vitest";
import { toWallTime, zonedWallTimeToUtc } from "@/lib/time";
import { buildIcs, escapeIcsText } from "@/lib/ics";

describe("horas de reloj en zonas IANA", () => {
  it("Buenos Aires (sin horario de verano)", () => {
    expect(zonedWallTimeToUtc("2026-12-20T20:00", "America/Argentina/Buenos_Aires").toISOString()).toBe("2026-12-20T23:00:00.000Z");
  });
  it("Madrid en invierno y en verano", () => {
    expect(zonedWallTimeToUtc("2026-12-20T20:00", "Europe/Madrid").toISOString()).toBe("2026-12-20T19:00:00.000Z");
    expect(zonedWallTimeToUtc("2027-07-20T20:00", "Europe/Madrid").toISOString()).toBe("2027-07-20T18:00:00.000Z");
  });
  it("ida y vuelta", () => {
    const d = new Date("2027-03-28T10:30:00Z");
    for (const tz of ["Europe/Madrid", "America/Santiago", "America/Mexico_City"]) {
      expect(zonedWallTimeToUtc(toWallTime(d, tz), tz).toISOString()).toBe(d.toISOString());
    }
  });
  it("rechaza formatos inválidos", () => {
    expect(() => zonedWallTimeToUtc("20/12/2026 20:00", "Europe/Madrid")).toThrow();
  });
});

describe("archivo de calendario", () => {
  const ics = buildIcs({
    uid: "abc@ronda", start: new Date("2026-12-20T23:00:00Z"), durationMinutes: 15,
    title: "MC_Luna vs Tano_Flow", description: "Batalla, casual; pública", url: "http://localhost:3000/b/abc",
    sequence: 3, now: new Date("2026-12-12T00:00:00Z"),
  });
  it("usa UTC, duración y secuencia", () => {
    expect(ics).toContain("DTSTART:20261220T230000Z");
    expect(ics).toContain("DTEND:20261220T231500Z");
    expect(ics).toContain("SEQUENCE:3");
    expect(ics).toContain("\r\n");
  });
  it("escapa texto", () => {
    expect(escapeIcsText("a,b;c\nd")).toBe("a\\,b\\;c\\nd");
    expect(ics).toContain("DESCRIPTION:Batalla\\, casual\\; pública");
  });
  it("una cancelación se publica como tal", () => {
    expect(buildIcs({ uid: "x", start: new Date(), durationMinutes: 10, title: "t", description: "", url: "u", sequence: 1, cancelled: true }))
      .toContain("STATUS:CANCELLED");
  });
});
