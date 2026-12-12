import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { requestDb } from "@/lib/server/session";
import { errorCode, errorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Preparar propuesta" };

async function saveDraft(fd: FormData) {
  "use server";
  const artist = String(fd.get("artist"));
  const { db } = await requestDb();
  try {
    await db.rpc("proposal_save_draft", { p_artist: artist, p_kind: String(fd.get("kind")), p_objective: String(fd.get("objective") ?? ""), p_message: String(fd.get("message") ?? "") });
  } catch (e) {
    redirect(`/talento/proponer?artista=${artist}&error=${errorCode(e)}`);
  }
  redirect("/propuestas?ok=borrador");
}

export default async function Proponer({ searchParams }: { searchParams: Promise<{ artista?: string; error?: string }> }) {
  const sp = await searchParams;
  const { db, me } = await requireProfile("/talento");
  if (!me.roles.includes("scout")) notFound();
  if (!sp.artista || !/^[0-9a-f-]{36}$/.test(sp.artista)) notFound();
  const found = await db.rpc<{ id: string; alias: string; level: number; country: string }[]>("talent_search", {});
  const artist = found.find((a) => a.id === sp.artista);
  if (!artist) notFound();
  const err = errorMessage(sp.error);
  return (
    <>
      <p className="eyebrow"><Link href="/talento">← Talento</Link></p>
      <h1>Propuesta para {artist.alias}</h1>
      {err && <div className="notice error" role="alert">{err}</div>}
      <form action={saveDraft} className="card stack">
        <input type="hidden" name="artist" value={artist.id} />
        <div className="field">
          <label htmlFor="kind">Tipo</label>
          <select id="kind" name="kind" defaultValue="evento">
            <option value="evento">Invitación a un evento</option>
            <option value="colaboracion">Colaboración</option>
            <option value="representacion">Representación</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="objective">Objetivo (lo ve primero)</label>
          <input id="objective" name="objective" type="text" required minLength={10} maxLength={200} placeholder="Ej.: Fecha de verano en Rosario" />
        </div>
        <div className="field">
          <label htmlFor="message">Mensaje</label>
          <textarea id="message" name="message" required minLength={20} maxLength={2000} rows={6} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Se guarda como <strong>borrador</strong>: {artist.alias} no lo ve hasta que lo envíes. La propuesta muestra tu nombre y organización
          verificada. Tu verificación no garantiza ninguna oportunidad comercial, y {artist.alias} decide si comparte su contacto.
        </p>
        <button className="btn block" type="submit">Guardar borrador</button>
      </form>
    </>
  );
}
