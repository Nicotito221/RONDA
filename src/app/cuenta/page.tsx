import Link from "next/link";
import { Icon } from "@/components/Icon";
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

  const isAdmin = p.roles.includes("administrador");
  const isMod = p.roles.includes("moderador") || isAdmin;
  const links: { href: string; label: string; hint: string }[] = [
    { href: "/bienvenida?next=/cuenta", label: "Editar perfil", hint: "Alias, país y zona horaria" },
    { href: `/artistas/${encodeURIComponent(p.alias)}`, label: "Mi perfil público", hint: "Lo que ven tus rivales" },
    { href: "/ranking", label: "Ranking", hint: "Tu lugar en la tabla" },
    { href: "/propuestas", label: "Propuestas", hint: "Ofertas de scouts y organizadores" },
    p.roles.includes("scout")
      ? { href: "/talento", label: "Buscar talento", hint: "Explorá MCs por nivel" }
      : { href: "/verificacion", label: "Soy profesional: verificarme", hint: "Scouts, productores, organizadores" },
  ];
  if (p.roles.includes("jurado")) links.push({ href: "/jurado", label: "Panel de jurado", hint: "Batallas para puntuar" });
  const staff: { href: string; label: string }[] = [];
  if (isMod) staff.push({ href: "/moderacion", label: "Moderación" });
  if (isAdmin) staff.push(
    { href: "/admin/operacion", label: "Operación del piloto" },
    { href: "/admin/planes", label: "Planes" },
    { href: "/admin/lanzamiento", label: "Lanzamiento" },
    { href: "/admin/campeonatos", label: "Administrar campeonatos" },
  );

  return (
    <>
      <section className="profile-head">
        <span className="profile-avatar" aria-hidden="true">{p.alias.slice(0, 1).toUpperCase()}</span>
        <div className="profile-id">
          <p className="kicker">Tu cuenta</p>
          <h1>{p.alias}</h1>
          <div className="row">
            <span className="pill lime">Nivel {p.level}{p.provisional ? " · provisional" : ""}</span>
            <span className="pill">{p.rating} pts</span>
            {p.roles.map((r) => <span key={r} className="pill pink">{r}</span>)}
            {p.is_test_data && <span className="pill warn">cuenta de prueba</span>}
          </div>
        </div>
      </section>

      <div className="detail">
        <div className="detail-main">
          <section className="card">
            <h2>Accesos</h2>
            <ul className="list-plain">
              {links.map((l) => (
                <li key={l.href}>
                  <Link className="link-row" href={l.href}>
                    <span className="body"><strong>{l.label}</strong><span className="small muted">{l.hint}</span></span>
                    <Icon name="chevron" className="chev" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {staff.length > 0 && (
            <section className="card">
              <h2>Equipo RONDA</h2>
              <div className="chip-links">
                {staff.map((l) => <Link key={l.href} className="btn secondary sm" href={l.href}>{l.label}</Link>)}
              </div>
            </section>
          )}
        </div>
        <aside className="detail-aside">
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
          <section className="card">
            <h2>Membresía</h2>
            <div className="stack-sm">
              <Link className="btn block" href="/suscripcion">Ver estado de RONDA Competidor</Link>
              <Link className="btn ghost block" href="/legal">Políticas</Link>
            </div>
          </section>
          <form action={logout}>
            <button className="btn danger block" type="submit">Salir</button>
          </form>
        </aside>
      </div>
    </>
  );
}
