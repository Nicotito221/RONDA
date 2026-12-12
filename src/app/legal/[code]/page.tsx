import Link from "next/link";
import { notFound } from "next/navigation";
import { requestDb } from "@/lib/server/session";
import { POLICIES } from "@/lib/legal";
import { formatInZone } from "@/lib/time";

export const dynamic = "force-dynamic";

interface Current { code: string; version: string; status: string; published_at: string | null; accepted: boolean }

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return { title: POLICIES[code]?.title ?? "Política" };
}

export default async function Policy({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = POLICIES[code];
  if (!p) notFound();
  const { db } = await requestDb();
  const cur = (await db.rpc<Current[]>("legal_policies_current")).find((c) => c.code === code);
  const draft = cur?.status !== "vigente";
  return (
    <article className="legal">
      <p className="eyebrow"><Link href="/legal">← Políticas</Link></p>
      <h1>{p.title}</h1>
      <p className="small muted">
        Versión {cur?.version ?? "—"}
        {cur?.published_at ? ` · vigente desde ${formatInZone(cur.published_at, "America/Argentina/Buenos_Aires", { weekday: undefined, hour: undefined, minute: undefined })}` : ""}
        {cur?.accepted ? " · la aceptaste" : ""}
      </p>
      {draft && (
        <div className="notice warn legal-draft" role="note">
          <strong>Borrador pendiente de revisión legal.</strong> Este texto todavía no es vigente y puede cambiar antes del lanzamiento.
        </div>
      )}
      <p>{p.summary}</p>
      {p.sections.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          {s.body.map((b, i) => <p key={i}>{b}</p>)}
        </section>
      ))}
    </article>
  );
}
