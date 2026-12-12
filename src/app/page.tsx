import Link from "next/link";
import { requestDb } from "@/lib/server/session";

export const dynamic = "force-dynamic";

interface Profile {
  alias: string;
  level: number;
  provisional: boolean;
}

export default async function Home() {
  const { db, user } = await requestDb();
  const profile = user ? await db.rpc<Profile | null>("my_profile") : null;

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Freestyle · batallas de rap</p>
        <h1>
          Rivales de tu nivel. <em>Público real.</em>
        </h1>
        <p className="muted">
          {profile
            ? `Hola, ${profile.alias}. Nivel ${profile.level}${profile.provisional ? " (provisional)" : ""}.`
            : "Entrá con una cuenta de prueba para usar la demo."}
        </p>
        <div className="row">
          {profile ? (
            <Link className="btn" href="/medios">Probar sala de audio y video</Link>
          ) : (
            <Link className="btn" href="/ingresar">Ingresar</Link>
          )}
          <Link className="btn secondary" href="/campeonatos">Ver campeonatos</Link>
        </div>
      </section>

      <div className="grid two">
        <section className="card" aria-labelledby="en-vivo">
          <h2 id="en-vivo">En vivo</h2>
          <p className="muted">No hay batallas en vivo ahora.</p>
          <p className="small muted">RONDA nunca muestra batallas, espectadores ni rivales de relleno: lo que ves acá es real.</p>
        </section>
        <section className="card" aria-labelledby="buscar">
          <h2 id="buscar">Buscar rival</h2>
          <p className="muted">La búsqueda por nivel con «Batallar ahora» o «Programar batalla» llega en la etapa 3.</p>
          <button className="btn secondary" type="button" disabled aria-describedby="buscar-nota">Buscar rival</button>
          <p id="buscar-nota" className="small muted" style={{ marginTop: "0.5rem" }}>Todavía no disponible en esta demo.</p>
        </section>
        <section className="card" aria-labelledby="suscripcion">
          <h2 id="suscripcion">RONDA Competidor</h2>
          <p className="muted">Membresía para inscribirte en campeonatos. En la demo, el pago es simulado.</p>
          <Link className="btn secondary" href="/suscripcion">Ver membresía</Link>
        </section>
        <section className="card" aria-labelledby="sala">
          <h2 id="sala">Sala de prueba</h2>
          <p className="muted">Probá cámara, micrófono, beat y reconexión con otra persona y público, antes de definir el formato.</p>
          <Link className="btn secondary" href="/medios">Abrir sala de prueba</Link>
        </section>
      </div>
    </>
  );
}
