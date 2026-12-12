import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/server/guards";
import { formatInZone } from "@/lib/time";
import { BATTLE_STATUS_SHORT } from "@/lib/bracket-ui";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";
export const metadata = { title: "Panel de jurado" };

interface Assignment { public_id: string; status: string; tournament: string; scheduled_start_at: string | null; aliases: string[]; submitted: boolean }

export default async function Jurado() {
  const { db, me } = await requireProfile("/jurado");
  if (!me.roles.includes("jurado")) notFound();
  const list = await db.rpc<Assignment[]>("judge_my_assignments");
  const pending = list.filter((a) => a.status === "evaluacion" && !a.submitted);
  return (
    <>
      <p className="eyebrow">Jurado</p>
      <h1>Tus cruces</h1>
      <p className="muted">Evaluás solo los cruces que te asignaron, con la rúbrica publicada del campeonato. Tu evaluación no se puede cambiar después de enviarla.</p>
      {pending.length > 0 && <div className="notice warn" role="status"><strong>{pending.length} {pending.length === 1 ? "cruce espera" : "cruces esperan"} tu evaluación.</strong></div>}
      {list.length === 0 ? (
        <div className="card empty-state"><p>Todavía no tenés cruces asignados.</p></div>
      ) : (
        <ul className="list-plain stack">
          {list.map((a) => (
            <li key={a.public_id}>
              <Link className="link-row" href={`/b/${a.public_id}`}>
                <div>
                  <strong>{a.aliases.join(" vs ")}</strong>
                  <div className="small muted">
                    {a.tournament} · {BATTLE_STATUS_SHORT[a.status] ?? a.status}
                    {a.scheduled_start_at && ` · ${formatInZone(a.scheduled_start_at, me.time_zone)}`}
                  </div>
                </div>
                <span className={`pill ${a.submitted ? "lime" : a.status === "evaluacion" ? "pink" : ""}`}>
                  {a.submitted ? "Evaluado" : a.status === "evaluacion" ? "Evaluar ahora" : "Asignado"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <AutoRefresh seconds={10} />
    </>
  );
}
