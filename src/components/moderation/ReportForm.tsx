import { redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { errorCode } from "@/lib/errors";
import { safeNext } from "@/lib/server/guards";

async function report(fd: FormData) {
  "use server";
  const back = safeNext(fd.get("back"), "/");
  const { db, user } = await requestDb();
  if (!user) redirect(`/ingresar?next=${encodeURIComponent(back)}`);
  try {
    await db.rpc("report_create", {
      p_target_alias: (fd.get("alias") as string) || null,
      p_battle_public_id: (fd.get("battle") as string) || null,
      p_category: String(fd.get("category")),
      p_detail: String(fd.get("detail") ?? ""),
    });
  } catch (e) {
    redirect(`${back}?error=${errorCode(e)}`);
  }
  redirect(`${back}?reporte=enviado`);
}

/** Reportar a una persona o una batalla. Lo revisa moderación; no se notifica a quien se reporta. */
export function ReportForm({ alias, battle, back, label = "Reportar" }: { alias?: string; battle?: string; back: string; label?: string }) {
  return (
    <details className="card">
      <summary>{label}</summary>
      <form action={report} className="stack" style={{ marginTop: "0.75rem" }}>
        {alias && <input type="hidden" name="alias" value={alias} />}
        {battle && <input type="hidden" name="battle" value={battle} />}
        <input type="hidden" name="back" value={back} />
        <div className="field">
          <label htmlFor="category">Motivo</label>
          <select id="category" name="category" defaultValue="acoso">
            <option value="acoso">Acoso o amenazas</option>
            <option value="discriminacion">Discriminación</option>
            <option value="contenido_sexual">Contenido sexual</option>
            <option value="spam">Spam</option>
            <option value="trampa">Trampa o manipulación de votos</option>
            <option value="suplantacion">Suplantación de identidad</option>
            <option value="otro">Otro</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="detail">Qué pasó</label>
          <textarea id="detail" name="detail" required minLength={5} maxLength={1000} rows={3} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>Lo revisa el equipo de moderación. La otra persona no ve quién reportó.</p>
        <button className="btn danger" type="submit">Enviar reporte</button>
      </form>
    </details>
  );
}
