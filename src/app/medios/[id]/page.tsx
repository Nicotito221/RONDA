import { notFound, redirect } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { RpcError } from "@/lib/db/types";
import { MediaRoom } from "@/components/media/MediaRoom";
import { CopyLink } from "@/components/CopyLink";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sala de prueba" };

interface RoomView {
  public_id: string;
  status: string;
  visibility: "publica" | "privada";
  is_test_data: boolean;
  my_slot: number | null;
  participants: { slot: number; alias: string }[];
}

async function join(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const { db, user } = await requestDb();
  if (!user) redirect(`/ingresar?next=/medios/${encodeURIComponent(id)}`);
  try {
    await db.rpc("lab_join_media_test", { p_public_id: id });
  } catch (e) {
    redirect(`/medios/${encodeURIComponent(id)}?error=${e instanceof RpcError ? encodeURIComponent(e.code) : "unirse"}`);
  }
  redirect(`/medios/${encodeURIComponent(id)}`);
}

const ERRORS: Record<string, string> = {
  sala_completa: "La sala ya tiene dos competidores. Podés mirar como público.",
  sala_cerrada: "La sala está cerrada.",
};

export default async function Sala({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  if (!/^[a-f0-9]{16}$/.test(id)) notFound();
  const { db, user } = await requestDb();
  const room = await db.rpc<RoomView | null>("battle_room_view", { p_public_id: id });
  if (!room) notFound(); // inexistente o privada sin permiso: misma respuesta

  const slotFree = room.participants.length < 2;
  // Enlace con el host por el que entró la persona (sirve también desde otra PC de la red local).
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  const link = `${proto}://${h.get("host") ?? "localhost:3000"}/medios/${room.public_id}`;

  return (
    <>
      <p className="eyebrow">Sala de prueba {room.is_test_data && "· datos de prueba"}</p>
      <h1>
        {room.participants.map((p) => p.alias).join(" vs ") || "Sala"}
        {room.participants.length < 2 && " vs …"}
      </h1>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <span className="pill">{room.visibility === "publica" ? "Pública" : "Privada"}</span>
        <span className="pill lime">{room.my_slot ? `Sos competidor ${room.my_slot}` : "Mirás como público"}</span>
      </div>
      {error && <div className="notice error" role="alert">{ERRORS[error] ?? "No pudimos completar la operación."}</div>}

      {!room.my_slot && slotFree && (
        <form action={join} className="card accent">
          <input type="hidden" name="id" value={room.public_id} />
          <h2>Falta un rival</h2>
          <p className="muted">{user ? "Podés ocupar el segundo lugar como competidor." : "Ingresá para ocupar el segundo lugar."}</p>
          <button className="btn" type="submit">Unirme como rival</button>
        </form>
      )}

      <section className="card">
        <h2>Compartir</h2>
        <p className="small muted">
          {room.visibility === "publica"
            ? "Con este enlace, tu rival se une y el público mira gratis, sin cuenta."
            : "Sala privada: el enlace solo sirve para quienes compiten."}
        </p>
        <CopyLink url={link} />
      </section>

      <MediaRoom publicId={room.public_id} isCompetitor={Boolean(room.my_slot)} />
    </>
  );
}
