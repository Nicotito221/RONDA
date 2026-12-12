import { redirect } from "next/navigation";
import { requireProfile, safeNext } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";
import { COMMON_TIME_ZONES } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tu perfil" };

const RULES_VERSION = "2026-12";
const INTERESTS = ["boom bap", "trap", "temáticas", "sangre", "punchlines", "flow", "escritura", "improvisación libre"];
const COUNTRIES: [string, string][] = [
  ["AR", "Argentina"], ["UY", "Uruguay"], ["CL", "Chile"], ["PY", "Paraguay"], ["BO", "Bolivia"], ["PE", "Perú"],
  ["CO", "Colombia"], ["VE", "Venezuela"], ["MX", "México"], ["ES", "España"], ["BR", "Brasil"],
];

async function save(formData: FormData) {
  "use server";
  const { db } = await requestDb();
  const next = safeNext(formData.get("next"), "/");
  try {
    await db.rpc("complete_onboarding", {
      p_alias: String(formData.get("alias") ?? "").trim(),
      p_country: String(formData.get("country") ?? "AR"),
      p_time_zone: String(formData.get("time_zone") ?? ""),
      p_interests: formData.getAll("interests").map(String),
      p_experience: String(formData.get("experience") ?? "nuevo"),
      p_adult: formData.get("adult") === "on",
      p_rules_version: formData.get("rules") === "on" ? RULES_VERSION : "",
    });
  } catch (e) {
    redirect(`/bienvenida?error=${errorCode(e)}&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

export default async function Bienvenida({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  const { me } = await requireProfile("/bienvenida", { onboarded: false });
  const zones = COMMON_TIME_ZONES.includes(me.time_zone) ? COMMON_TIME_ZONES : [me.time_zone, ...COMMON_TIME_ZONES];
  const msg = errorMessage(error);

  return (
    <>
      <p className="eyebrow">{me.onboarded ? "Editar perfil" : "Paso 1 de 1"}</p>
      <h1>{me.onboarded ? "Tu perfil" : "Armá tu perfil"}</h1>
      <p className="muted">Así te encuentran rivales de tu nivel y ves cada batalla en tu hora local.</p>
      {msg && <div className="notice error" role="alert">{msg}</div>}

      <form action={save} className="card">
        <input type="hidden" name="next" value={safeNext(next, "/")} />
        <div className="field">
          <label htmlFor="alias">Nombre artístico</label>
          <input id="alias" name="alias" type="text" defaultValue={me.alias} required minLength={2} maxLength={24}
            pattern="[A-Za-z0-9_.\-]+" autoComplete="nickname" aria-describedby="alias-ayuda" />
          <p id="alias-ayuda" className="small muted">Entre 2 y 24 caracteres: letras, números, punto, guion o guion bajo.</p>
        </div>
        <div className="grid two">
          <div className="field">
            <label htmlFor="country">País</label>
            <select id="country" name="country" defaultValue={me.country}>
              {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="time_zone">Zona horaria</label>
            <select id="time_zone" name="time_zone" defaultValue={me.time_zone}>
              {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
            </select>
          </div>
        </div>
        <fieldset className="field" style={{ border: 0, padding: 0 }}>
          <legend><strong>Experiencia</strong></legend>
          <div className="row">
            {[["nuevo", "Recién empiezo"], ["intermedio", "Ya compito"], ["avanzado", "Compito seguido"]].map(([v, l]) => (
              <label key={v} className="chip">
                <input type="radio" name="experience" value={v} defaultChecked={(me.experience ?? "nuevo") === v} /> {l}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="field" style={{ border: 0, padding: 0 }}>
          <legend><strong>Intereses</strong> <span className="small muted">(opcional)</span></legend>
          <div className="row">
            {INTERESTS.map((i) => (
              <label key={i} className="chip">
                <input type="checkbox" name="interests" value={i} defaultChecked={me.interests?.includes(i)} /> {i}
              </label>
            ))}
          </div>
        </fieldset>
        <details className="card" style={{ background: "var(--panel-2)" }}>
          <summary><strong>Reglas de la comunidad</strong> (versión {RULES_VERSION})</summary>
          <ul className="small">
            <li>Competís con respeto: nada de discriminación por origen, género, orientación, religión o discapacidad.</li>
            <li>Las bases musicales que uses tienen que estar autorizadas.</li>
            <li>No se graba ni se publica a nadie sin su consentimiento.</li>
            <li>Los resultados los deciden el público o los jurados según el formato publicado; no se negocian.</li>
            <li>Reportá cualquier abuso: hay moderación durante los eventos.</li>
          </ul>
        </details>
        <label className="check">
          <input type="checkbox" name="adult" required defaultChecked={me.onboarded} /> Tengo 18 años o más
        </label>
        <label className="check">
          <input type="checkbox" name="rules" required defaultChecked={me.onboarded} /> Acepto las reglas de la comunidad
        </label>
        <p className="small muted">La cámara y el micrófono se piden recién cuando entrás a competir.</p>
        <button className="btn block" type="submit">{me.onboarded ? "Guardar" : "Listo, a competir"}</button>
      </form>
    </>
  );
}
