import { redirect } from "next/navigation";
import { config } from "@/lib/config";
import { currentUser, serviceDb, setDemoSession, supabaseAuthClient } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ingresar" };

interface DemoUser {
  id: string;
  alias: string;
  time_zone: string;
  roles: string[];
}

function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

async function demoLogin(formData: FormData) {
  "use server";
  if (config.backend !== "demo") throw new Error("Solo disponible en la demo");
  const id = String(formData.get("userId") ?? "");
  const users = await serviceDb().rpc<DemoUser[]>("demo_list_users");
  if (!users.some((u) => u.id === id)) redirect("/ingresar?error=cuenta");
  await setDemoSession(id);
  redirect(safeNext(formData.get("next")));
}

async function passwordLogin(formData: FormData) {
  "use server";
  const supabase = await supabaseAuthClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (error) redirect("/ingresar?error=credenciales");
  redirect(safeNext(formData.get("next")));
}

export default async function Ingresar({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  if (await currentUser()) redirect(safeNext(next));

  if (config.backend === "demo") {
    const users = await serviceDb().rpc<DemoUser[]>("demo_list_users");
    return (
      <div className="auth">
        <section className="auth-intro">
          <p className="kicker"><span className="dot" />Demo local</p>
          <h1>Entrá a la ronda.</h1>
          <p className="lead">Elegí con qué MC querés probar. Cada cuenta tiene su nivel, su agenda y sus rivales.</p>
          <div className="notice warn">
          <strong>Demo local.</strong> Elegí una cuenta de prueba. Para probar entre dos personas, abrí otra ventana privada o
          un segundo navegador y elegí otra cuenta.
        </div>
          {error && <div className="notice error" role="alert">No pudimos ingresar con esa cuenta.</div>}
        </section>
        <section className="card auth-card">
          <h2>Cuentas de prueba</h2>
          <form action={demoLogin} className="users">
          <input type="hidden" name="next" value={safeNext(next)} />
          {users.length === 0 && <p className="muted">No hay cuentas de prueba cargadas.</p>}
          {users.map((u) => (
            <button key={u.id} className="user-btn" type="submit" name="userId" value={u.id}>
              <span className="avatar sm" aria-hidden="true">{u.alias.slice(0, 1).toUpperCase()}</span>
              <span className="user-id">
                <strong>{u.alias}</strong>
                <br />
                <span className="small muted">{(u.time_zone.split("/").pop() ?? u.time_zone).replace(/_/g, " ")}</span>
              </span>
              <span className="row">
                {u.roles.map((r) => (
                  <span key={r} className="pill pink">{r}</span>
                ))}
                <span className="pill warn">prueba</span>
              </span>
            </button>
          ))}
        </form>
        </section>
      </div>
    );
  }

  return (
    <>
      <h1>Ingresar</h1>
      {error && <div className="notice error" role="alert">Email o contraseña incorrectos.</div>}
      <form action={passwordLogin} className="card" style={{ maxWidth: 420 }}>
        <input type="hidden" name="next" value={safeNext(next)} />
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="field">
          <label htmlFor="password">Contraseña</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <button className="btn block" type="submit">Ingresar</button>
      </form>
    </>
  );
}
