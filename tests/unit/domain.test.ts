import { describe, expect, it } from "vitest";
import { battleMachine, turnClock, DEFAULT_FORMAT } from "@/lib/domain/battle";
import {
  acceptProposal,
  effectiveAppointment,
  isValidIanaTimeZone,
  overlaps,
  proposalExpiresAt,
  reservedInterval,
  formatLocal,
  type ProposalSnapshot,
} from "@/lib/domain/schedule";
import { pickOpponent, type Seeker } from "@/lib/domain/matchmaking";
import { advanceWinner, drawBracket, tournamentMachine } from "@/lib/domain/tournament";
import {
  canConfirmRegistration,
  coveragePeriodForNewPayment,
  coverageUntil,
  shouldApplyPaymentUpdate,
  subscriptionMachine,
  type CoveredPayment,
} from "@/lib/domain/billing";

const H = 60 * 60 * 1000;
const D = 24 * H;

describe("batalla", () => {
  it("permite 'Batallar ahora' y 'Programar' desde rival confirmado", () => {
    expect(battleMachine.transition("rival_confirmado", "elegir_ahora")).toMatchObject({ ok: true, to: "preparacion_inmediata" });
    expect(battleMachine.transition("rival_confirmado", "elegir_programar")).toMatchObject({ ok: true, to: "programacion_pendiente" });
  });
  it("no permite saltar de programada a en curso ni revivir una finalizada", () => {
    expect(battleMachine.can("programada", "cuenta_regresiva_terminada")).toBe(false);
    expect(battleMachine.isTerminal("finalizada")).toBe(true);
    expect(battleMachine.transition("finalizada", "reanudar").ok).toBe(false);
  });
  it("una ausencia termina sin resultado, nunca en una evaluación inventada", () => {
    expect(battleMachine.transition("check_in", "ausencia_un_participante")).toMatchObject({ ok: true, to: "sin_resultado" });
    expect(battleMachine.can("check_in", "resultado_definitivo")).toBe(false);
  });
});

describe("reloj de turnos autoritativo", () => {
  const start = 1_000_000;
  it("cuatro turnos de 30 s alternados", () => {
    expect(turnClock(start, start + 1_000)).toMatchObject({ phase: "turno", turnIndex: 0, round: 1, activeSlot: 1 });
    expect(turnClock(start, start + 31_000)).toMatchObject({ phase: "turno", turnIndex: 1, round: 1, activeSlot: 2 });
    expect(turnClock(start, start + 61_000)).toMatchObject({ phase: "turno", turnIndex: 2, round: 2, activeSlot: 1 });
    expect(turnClock(start, start + 120_000)).toEqual({ phase: "terminado" });
  });
  it("recargar no reinicia el reloj: mismo inicio + misma hora = mismo estado", () => {
    const a = turnClock(start, start + 45_500);
    const b = turnClock(start, start + 45_500);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ turnIndex: 1, remainingMs: 14_500 });
  });
  it("respeta quién empieza según el sorteo publicado", () => {
    expect(turnClock(start, start, DEFAULT_FORMAT, 2)).toMatchObject({ activeSlot: 2 });
  });
});

describe("agenda", () => {
  const now = Date.UTC(2026, 11, 12, 15);
  const participants = ["a", "b"] as const;
  const proposal = (over: Partial<ProposalSnapshot> = {}): ProposalSnapshot => ({
    version: 1,
    state: "pendiente",
    startAtMs: now + 2 * D,
    expiresAtMs: proposalExpiresAt(now, now + 2 * D),
    acceptedBy: new Set(["a"]), // quien propone acepta su propia versión
    ...over,
  });

  it("una sola aceptación no confirma la cita; la segunda sobre la misma versión sí", () => {
    const p0 = proposal({ acceptedBy: new Set() });
    const first = acceptProposal(p0, participants, "a", 1, now);
    expect(first).toMatchObject({ ok: true, confirmed: false });
    const second = acceptProposal(proposal(), participants, "b", 1, now);
    expect(second).toMatchObject({ ok: true, confirmed: true });
  });
  it("aceptar una versión vieja falla", () => {
    expect(acceptProposal(proposal({ version: 2 }), participants, "b", 1, now)).toEqual({ ok: false, error: "version_desactualizada" });
  });
  it("una propuesta nunca queda válida después de su horario de inicio", () => {
    const start = now + 3 * H;
    expect(proposalExpiresAt(now, start)).toBe(start);
    const p = proposal({ startAtMs: start, expiresAtMs: proposalExpiresAt(now, start) });
    expect(acceptProposal(p, participants, "b", 1, start + 1)).toEqual({ ok: false, error: "propuesta_vencida" });
  });
  it("un tercero no puede aceptar", () => {
    expect(acceptProposal(proposal(), participants, "c", 1, now)).toEqual({ ok: false, error: "no_participa" });
  });
  it("detecta solapes incluyendo preparación y margen posterior", () => {
    const a = reservedInterval(now, 15 * 60_000);
    const b = reservedInterval(now + 30 * 60_000, 15 * 60_000); // empieza 30 min después: su preparación pisa el margen de a
    expect(overlaps(a, b)).toBe(true);
    const c = reservedInterval(now + 60 * 60_000, 15 * 60_000);
    expect(overlaps(a, c)).toBe(false);
  });
  it("la cita vigente se conserva durante una contrapropuesta", () => {
    const current = { version: 1, at: "x" };
    expect(effectiveAppointment(current, null)).toBe(current);
    const next = { version: 2, at: "y" };
    expect(effectiveAppointment(current, next)).toBe(next);
  });
  it("acepta zonas IANA y rechaza desplazamientos fijos", () => {
    expect(isValidIanaTimeZone("America/Argentina/Buenos_Aires")).toBe(true);
    expect(isValidIanaTimeZone("-03:00")).toBe(false);
    expect(isValidIanaTimeZone("UTC-3")).toBe(false);
    expect(isValidIanaTimeZone("Marte/Olympus")).toBe(false);
  });
  it("muestra la misma cita en la hora local de cada participante", () => {
    const instant = Date.UTC(2026, 11, 20, 23, 0); // 20:00 en Buenos Aires
    expect(formatLocal(instant, "America/Argentina/Buenos_Aires")).toContain("20:00");
    expect(formatLocal(instant, "Europe/Madrid")).toContain("00:00");
  });
});

describe("emparejamiento", () => {
  const seeker = (id: string, over: Partial<Seeker> = {}): Seeker => ({
    userId: id,
    level: 3,
    provisional: false,
    languages: ["es"],
    mode: "casual",
    availability: "ahora",
    blocked: new Set(),
    lastOpponentId: null,
    acceptsWiderLevel: false,
    ...over,
  });

  it("solo empareja niveles compatibles, idioma común, misma disponibilidad y sin bloqueos", () => {
    const me = seeker("me", { blocked: new Set(["bloqueado"]) });
    const pool = [
      seeker("otro_nivel", { level: 5 }),
      seeker("otro_idioma", { languages: ["pt"] }),
      seeker("despues", { availability: "acordar_horario" }),
      seeker("bloqueado"),
      seeker("me"),
    ];
    expect(pickOpponent(me, pool)).toBeNull();
    expect(pickOpponent(me, [...pool, seeker("ok")])?.userId).toBe("ok");
  });
  it("ampliar a un nivel vecino requiere aceptación explícita de ambos", () => {
    const me = seeker("me", { acceptsWiderLevel: true });
    expect(pickOpponent(me, [seeker("n4", { level: 4 })])).toBeNull();
    expect(pickOpponent(me, [seeker("n4", { level: 4, acceptsWiderLevel: true })])?.userId).toBe("n4");
  });
  it("evita repetir el último rival si hay alternativas", () => {
    const me = seeker("me", { lastOpponentId: "rep" });
    for (let i = 0; i < 20; i++) {
      expect(pickOpponent(me, [seeker("rep"), seeker("nuevo")], () => i / 20)?.userId).toBe("nuevo");
    }
    expect(pickOpponent(me, [seeker("rep")])?.userId).toBe("rep");
  });
  it("la elección es aleatoria entre compatibles", () => {
    const me = seeker("me");
    const pool = [seeker("a"), seeker("b"), seeker("c")];
    const seen = new Set([0, 0.4, 0.8].map((r) => pickOpponent(me, pool, () => r)?.userId));
    expect(seen.size).toBe(3);
  });
});

describe("campeonatos", () => {
  const ids = Array.from({ length: 8 }, (_, i) => `mc${i}`);
  it("no se puede iniciar sin cerrar la inscripción", () => {
    expect(tournamentMachine.can("inscripcion_abierta", "iniciar")).toBe(false);
  });
  it("el sorteo es reproducible con la semilla publicada", () => {
    expect(drawBracket(ids, 8, 42)).toEqual(drawBracket([...ids].reverse(), 8, 42));
    expect(drawBracket(ids, 8, 42)).not.toEqual(drawBracket(ids, 8, 43));
    const first = drawBracket(ids, 8, 42).filter((m) => m.round === 1);
    const placed = first.flatMap((m) => [m.slotA, m.slotB]);
    expect(new Set(placed).size).toBe(8);
  });
  it("cada resultado avanza al ganador exactamente una vez", () => {
    const b = drawBracket(ids, 8, 7);
    const m = b.find((x) => x.round === 1 && x.position === 0)!;
    const r1 = advanceWinner(b, 1, 0, m.slotA!);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.bracket.find((x) => x.round === 2 && x.position === 0)!.slotA).toBe(m.slotA);
    expect(advanceWinner(r1.bracket, 1, 0, m.slotA!)).toEqual({ ok: false, error: "resultado_ya_aplicado" });
    expect(advanceWinner(r1.bracket, 1, 0, m.slotB!)).toEqual({ ok: false, error: "resultado_ya_aplicado" });
  });
  it("rechaza un ganador que no está en el cruce y cruces incompletos", () => {
    const b = drawBracket(ids, 8, 7);
    expect(advanceWinner(b, 1, 1, "intruso")).toEqual({ ok: false, error: "ganador_no_participa" });
    expect(advanceWinner(b, 2, 0, "mc0")).toEqual({ ok: false, error: "cruce_incompleto" });
  });
  it("una llave de 16 completa produce un campeón", () => {
    const sixteen = Array.from({ length: 16 }, (_, i) => `p${i}`);
    let b = drawBracket(sixteen, 16, 1);
    let champion: string | null = null;
    for (let round = 1; round <= 4; round++) {
      for (const m of b.filter((x) => x.round === round)) {
        const r = advanceWinner(b, round, m.position, m.slotA!);
        if (!r.ok) throw new Error(r.error);
        b = r.bracket;
        champion = r.champion ?? champion;
      }
    }
    expect(champion).not.toBeNull();
  });
});

describe("facturación y derechos", () => {
  const now = Date.UTC(2026, 11, 12);
  const paid = (from: number, months = 1, state: CoveredPayment["state"] = "aprobado"): CoveredPayment => {
    const p = coveragePeriodForNewPayment([], from, months);
    return { state, ...p };
  };

  it("solo pagos aprobados dan cobertura", () => {
    expect(coverageUntil([paid(now, 1, "pendiente")], now)).toBeNull();
    expect(coverageUntil([paid(now, 1, "reembolsado")], now)).toBeNull();
    expect(coverageUntil([paid(now)], now + D)).not.toBeNull();
  });
  it("una renovación se encadena sin huecos", () => {
    const first = paid(now);
    const second = { state: "aprobado" as const, ...coveragePeriodForNewPayment([first], now + 20 * D, 1) };
    expect(second.coversFromMs).toBe(first.coversUntilMs);
    expect(coverageUntil([first, second], now + D)).toBe(second.coversUntilMs);
  });
  it("estados de pago desordenados no retroceden", () => {
    expect(shouldApplyPaymentUpdate("aprobado", "pendiente")).toBe(false);
    expect(shouldApplyPaymentUpdate("reembolsado", "aprobado")).toBe(false);
    expect(shouldApplyPaymentUpdate("aprobado", "reembolsado")).toBe(true);
    expect(shouldApplyPaymentUpdate(null, "pendiente")).toBe(true);
  });
  it("cancelar la renovación no corta el período pagado", () => {
    expect(subscriptionMachine.transition("autorizada", "cancelar_renovacion")).toMatchObject({ ok: true, to: "cancelacion_programada" });
    expect(coverageUntil([paid(now)], now + 10 * D)).not.toBeNull();
  });

  const base = {
    nowMs: now,
    seatsTaken: 3,
    maxSeats: 8,
    eligible: true,
    activeRegistrations: 0,
    maxActiveRegistrations: 2,
    alreadyRegistered: false,
  };
  it("la inscripción exige cobertura vigente al inicio del campeonato", () => {
    expect(canConfirmRegistration({ ...base, payments: [paid(now)], tournamentStartMs: now + 10 * D })).toEqual({ ok: true });
    expect(canConfirmRegistration({ ...base, payments: [paid(now)], tournamentStartMs: now + 40 * D })).toEqual({ ok: false, error: "sin_cobertura_para_el_inicio" });
    expect(canConfirmRegistration({ ...base, payments: [], tournamentStartMs: now + D })).toEqual({ ok: false, error: "sin_cobertura_para_el_inicio" });
  });
  it("respeta cupo, límite de torneos, elegibilidad e inscripción única", () => {
    const ok = { ...base, payments: [paid(now)], tournamentStartMs: now + D };
    expect(canConfirmRegistration({ ...ok, seatsTaken: 8 })).toEqual({ ok: false, error: "sin_cupo" });
    expect(canConfirmRegistration({ ...ok, activeRegistrations: 2 })).toEqual({ ok: false, error: "limite_de_torneos" });
    expect(canConfirmRegistration({ ...ok, eligible: false })).toEqual({ ok: false, error: "no_elegible" });
    expect(canConfirmRegistration({ ...ok, alreadyRegistered: true })).toEqual({ ok: false, error: "ya_inscripto" });
  });
});
