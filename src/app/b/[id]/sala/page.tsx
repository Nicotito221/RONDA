import Link from "next/link";
import { notFound } from "next/navigation";
import { loadEvent, roomOpen } from "../data";
import { MediaRoom } from "@/components/media/MediaRoom";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sala" };

export default async function Sala({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await loadEvent(id);
  if (!v) notFound();
  const [a, b] = v.participants;
  return (
    <>
      <p className="eyebrow"><Link href={`/b/${v.public_id}`}>← Volver al encuentro</Link></p>
      <h1>{a?.alias} vs {b?.alias}</h1>
      {!roomOpen(v) ? (
        <div className="notice warn">La sala todavía no está abierta. Abre 10 minutos antes del horario confirmado.</div>
      ) : (
        <>
          <p className="small muted">
            Formato: {v.format.rounds} rondas de {v.format.seconds_per_turn} segundos por competidor. Los turnos y el reloj
            controlados por el servidor llegan en la etapa 3; por ahora la sala sirve para encontrarse y probar audio y video.
          </p>
          <MediaRoom publicId={v.public_id} isCompetitor={v.my_slot !== null} />
        </>
      )}
    </>
  );
}
