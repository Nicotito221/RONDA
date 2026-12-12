import { redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { RpcError } from "@/lib/db/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sala de prueba" };

async function createRoom(formData: FormData) {
  "use server";
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/medios");
  const visibility = formData.get("visibility") === "privada" ? "privada" : "publica";
  let r: { public_id: string };
  try {
    r = await db.rpc("lab_create_media_test", { p_visibility: visibility });
  } catch (e) {
    redirect(`/medios?error=${e instanceof RpcError ? encodeURIComponent(e.code) : "crear"}`);
  }
  redirect(`/medios/${r.public_id}`);
}

export default async function Medios({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { user } = await requestDb();
  return (
    <>
      <p className="eyebrow">Etapa 1 · prueba técnica</p>
      <h1>Sala de prueba de medios</h1>
      <p className="muted">
        Validá con otra persona cámara, micrófono, auriculares, la mezcla de voz y beat, la reconexión y la vista del público,
        antes de prometer un formato de batalla definitivo.
      </p>
      {error && <div className="notice error" role="alert">No pudimos crear la sala.</div>}

      <section className="card">
        <h2>Antes de empezar</h2>
        <ul className="muted">
          <li>Necesitás el servidor de medios corriendo: <code>npm run medios</code> (ver README).</li>
          <li>Usá auriculares: así tu micrófono no vuelve a captar la voz del rival.</li>
          <li>El beat de la sala es sintético, generado en tu navegador: no usa música de terceros.</li>
          <li>No se graba nada.</li>
        </ul>
      </section>

      {user ? (
        <form action={createRoom} className="card accent">
          <h2>Crear sala</h2>
          <fieldset style={{ border: 0, padding: 0, margin: "0 0 1rem" }}>
            <legend className="eyebrow">Visibilidad</legend>
            <label className="row" style={{ fontWeight: 400 }}>
              <input type="radio" name="visibility" value="publica" defaultChecked /> Pública: cualquiera con el enlace puede mirar
            </label>
            <label className="row" style={{ fontWeight: 400 }}>
              <input type="radio" name="visibility" value="privada" /> Privada: solo los dos competidores
            </label>
          </fieldset>
          <button className="btn" type="submit">Crear sala de prueba</button>
        </form>
      ) : (
        <a className="btn" href="/ingresar?next=/medios">Ingresar para crear una sala</a>
      )}
    </>
  );
}
