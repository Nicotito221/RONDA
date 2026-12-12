import Link from "next/link";
import { notFound } from "next/navigation";
import { loadEvent, loadLive, roomOpen } from "../data";
import { MediaRoom } from "@/components/media/MediaRoom";
import { ArenaClock, ResultBanner } from "@/components/battle/ArenaClock";
import { requestDb } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Arena" };

export default async function Sala({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await loadEvent(id);
  if (!v) notFound();
  const live = await loadLive(v.public_id);
  const { user } = await requestDb();
  const [a, b] = v.participants;
  const aliases: [string, string] = [a?.alias ?? "?", b?.alias ?? "?"];
  const isCompetitor = v.my_slot !== null;
  return (
    <>
      <p className="eyebrow"><Link href={`/b/${v.public_id}`}>← Volver al encuentro</Link></p>
      <h1>{a?.alias} vs {b?.alias}</h1>
      {live?.result && <ResultBanner result={live.result} aliases={aliases} />}
      {!roomOpen(v) ? (
        !live?.result && <div className="notice warn">La arena todavía no está abierta. Abre 10 minutos antes del horario confirmado.</div>
      ) : (
        <>
          {live && (
            <ArenaClock kind={v.kind} publicId={v.public_id} mySlot={(v.my_slot as 1 | 2 | null) ?? null} aliases={aliases} loggedIn={!!user} format={v.format} initial={live} />
          )}
          <p className="small muted">
            {v.format.rounds} {v.format.rounds === 1 ? "ronda" : "rondas"} de {v.format.seconds_per_turn} segundos por competidor. El reloj y el orden de turnos los fija el
            servidor: recargar no los reinicia. {isCompetitor ? "En tu turno, tirá el beat con el botón de la sala: tu rival y el público reciben una sola mezcla de voz y beat." : "Como público solo recibís audio y video: no podés publicar ni cambiar turnos."}
          </p>
          <MediaRoom publicId={v.public_id} isCompetitor={isCompetitor} />
        </>
      )}
    </>
  );
}
