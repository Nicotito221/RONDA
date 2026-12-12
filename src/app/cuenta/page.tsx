import Link from "next/link";
import { redirect } from "next/navigation";
import { requestDb, signOut } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cuenta" };

interface Profile {
  alias: string;
  country: string;
  time_zone: string;
  level: number;
  rating: number;
  provisional: boolean;
  is_test_data: boolean;
  roles: string[];
}

async function logout() {
  "use server";
  await signOut();
  redirect("/");
}

export default async function Cuenta() {
  const { db, user } = await requestDb();
  if (!user) redirect("/ingresar?next=/cuenta");
  const p = await db.rpc<Profile | null>("my_profile");
  if (!p) redirect("/ingresar");

  return (
    <>
      <h1>{p.alias}</h1>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <span className="pill lime">Nivel {p.level}{p.provisional ? " · provisional" : ""}</span>
        <span className="pill">{p.rating} pts</span>
        {p.roles.map((r) => <span key={r} className="pill pink">{r}</span>)}
        {p.is_test_data && <span className="pill warn">cuenta de prueba</span>}
      </div>
      <section className="card">
        <h2>Datos</h2>
        <table>
          <tbody>
            <tr><th scope="row">País</th><td>{p.country}</td></tr>
            <tr><th scope="row">Zona horaria</th><td>{p.time_zone}</td></tr>
          </tbody>
        </table>
        <p className="small muted" style={{ marginTop: "0.75rem" }}>
          Tu nivel, puntos y roles los define el servidor: no se pueden editar desde la app.
        </p>
      </section>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <Link className="btn secondary" href="/bienvenida?next=/cuenta">Editar perfil</Link>
        <Link className="btn secondary" href={`/artistas/${encodeURIComponent(p.alias)}`}>Mi perfil público</Link>
        <Link className="btn secondary" href="/ranking">Ranking</Link>
        {p.roles.includes("jurado") && <Link className="btn secondary" href="/jurado">Panel de jurado</Link>}
        <Link className="btn secondary" href="/propuestas">Propuestas</Link>
        {p.roles.includes("scout") ? <Link className="btn secondary" href="/talento">Buscar talento</Link> : <Link className="btn secondary" href="/verificacion">Soy profesional: verificarme</Link>}
        {(p.roles.includes("moderador") || p.roles.includes("administrador")) && <Link className="btn secondary" href="/moderacion">Moderación</Link>}
        {p.roles.includes("administrador") && <Link className="btn secondary" href="/admin/operacion">Operación del piloto</Link>}
        {p.roles.includes("administrador") && <Link className="btn secondary" href="/admin/planes">Planes</Link>}
        {p.roles.includes("administrador") && <Link className="btn secondary" href="/admin/lanzamiento">Lanzamiento</Link>}
        {p.roles.includes("administrador") && <Link className="btn secondary" href="/admin/campeonatos">Administrar campeonatos</Link>}
      </div>
      <section className="card">
        <h2>Membresía</h2>
        <Link className="btn secondary" href="/suscripcion">Ver estado de RONDA Competidor</Link>
        <Link className="btn secondary" href="/legal">Políticas</Link>
      </section>
      <form action={logout}>
        <button className="btn danger" type="submit">Salir</button>
      </form>
    </>
  );
}
