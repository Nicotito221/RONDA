import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, freshDb, sqlAs, U1, U2, U3 } from "./helpers";

describe("identidad y permisos (RLS)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
  });

  it("cada persona edita solo su perfil y solo columnas permitidas", async () => {
    await sqlAs(db, { role: "authenticated", userId: U1 }, "update public.profiles set bio = 'Rimas de barrio' where id = $1", [U1]);
    // Intentar editar el perfil ajeno no afecta filas (RLS).
    const r = await sqlAs<{ id: string }>(db, { role: "authenticated", userId: U1 }, "update public.profiles set bio = 'hackeado' where id = $1 returning id", [U2]);
    expect(r).toHaveLength(0);
    // Columnas no editables: marca de prueba.
    await expect(
      sqlAs(db, { role: "authenticated", userId: U1 }, "update public.profiles set is_test_data = false where id = $1", [U1]),
    ).rejects.toThrow(/permission denied/);
  });

  it("nadie puede modificar su puntuación, nivel ni roles desde el cliente", async () => {
    await expect(
      sqlAs(db, { role: "authenticated", userId: U1 }, "update public.competitive_ratings set rating = 3000 where user_id = $1", [U1]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      sqlAs(db, { role: "authenticated", userId: U1 }, "insert into public.user_roles (user_id, role) values ($1, 'administrador')", [U1]),
    ).rejects.toThrow(/permission denied/);
  });

  it("los datos privados solo los ve su dueño", async () => {
    const own = await sqlAs<{ contact_email: string }>(db, { role: "authenticated", userId: U1 }, "select contact_email from public.profile_private");
    expect(own).toHaveLength(1);
    expect(own[0]!.contact_email).toBe("luna@demo.ronda.test");
    await expect(sqlAs(db, { role: "anon" }, "select * from public.profile_private")).rejects.toThrow(/permission denied/);
  });

  it("rechaza zonas horarias que no son IANA", async () => {
    await expect(
      sqlAs(db, { role: "authenticated", userId: U1 }, "update public.profiles set time_zone = '-03:00' where id = $1", [U1]),
    ).rejects.toThrow(/profiles_time_zone_iana/);
    await sqlAs(db, { role: "authenticated", userId: U1 }, "update public.profiles set time_zone = 'America/Montevideo' where id = $1", [U1]);
  });

  it("anónimos no pueden crear salas", async () => {
    await expect(as.anon(db).rpc("lab_create_media_test", {})).rejects.toThrow(/permission denied/);
  });
});

describe("sala de prueba de medios: lugares y funciones", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
  });

  it("el lugar 2 se asigna a una sola persona aunque lleguen dos pedidos a la vez", async () => {
    const { public_id } = await as.user(db, U1).rpc<{ public_id: string }>("lab_create_media_test", {});
    const results = await Promise.allSettled([
      as.user(db, U2).rpc("lab_join_media_test", { p_public_id: public_id }),
      as.user(db, U3).rpc("lab_join_media_test", { p_public_id: public_id }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]!.reason)).toMatch(/sala_completa/);
    const view = await as.anon(db).rpc<{ participants: unknown[] }>("battle_room_view", { p_public_id: public_id });
    expect(view.participants).toHaveLength(2);
  });

  it("unirse dos veces es idempotente", async () => {
    const { public_id } = await as.user(db, U1).rpc<{ public_id: string }>("lab_create_media_test", {});
    await as.user(db, U2).rpc("lab_join_media_test", { p_public_id: public_id });
    const again = await as.user(db, U2).rpc<{ slot: number; ya_estaba: boolean }>("lab_join_media_test", { p_public_id: public_id });
    expect(again).toMatchObject({ slot: 2, ya_estaba: true });
  });

  it("competidor solo si participa; espectador (gratis, sin cuenta) solo si es pública", async () => {
    const { public_id } = await as.user(db, U1).rpc<{ public_id: string }>("lab_create_media_test", {});
    const comp = await as.user(db, U1).rpc<{ allowed: boolean; role: string; identity: string; room: string }>("media_request_access", { p_public_id: public_id });
    expect(comp).toMatchObject({ allowed: true, role: "competidor", identity: U1 });
    const viewer = await as.user(db, U3).rpc<{ role: string }>("media_request_access", { p_public_id: public_id });
    expect(viewer.role).toBe("espectador");
    const anon = await as.anon(db).rpc<{ allowed: boolean; role: string; identity: string; room: string }>("media_request_access", { p_public_id: public_id });
    expect(anon.allowed).toBe(true);
    expect(anon.role).toBe("espectador");
    expect(anon.identity).toMatch(/^espectador-/);
    expect(anon.room).toBe(comp.room);
  });

  it("una sala privada no es visible ni accesible para terceros, aunque conozcan el enlace", async () => {
    const { public_id } = await as.user(db, U1).rpc<{ public_id: string }>("lab_create_media_test", { p_visibility: "privada" });
    expect(await as.user(db, U3).rpc("battle_room_view", { p_public_id: public_id })).toBeNull();
    const r = await as.user(db, U3).rpc<{ allowed: boolean; error: string }>("media_request_access", { p_public_id: public_id });
    expect(r).toMatchObject({ allowed: false, error: "privada" });
    const rows = await sqlAs(db, { role: "authenticated", userId: U3 }, "select * from public.battles where public_id = $1", [public_id]);
    expect(rows).toHaveLength(0);
  });

  it("el registro de credenciales emitidas no es legible por el cliente", async () => {
    await expect(sqlAs(db, { role: "authenticated", userId: U1 }, "select * from public.media_access_grants")).rejects.toThrow(/permission denied/);
  });
});
