import Link from "next/link";
import { requestDb } from "@/lib/server/session";
import { POLICIES } from "@/lib/legal";

export const dynamic = "force-dynamic";
export const metadata = { title: "Políticas" };

interface Current { code: string; version: string; status: string }

export default async function Legal() {
  const { db } = await requestDb();
  const current = await db.rpc<Current[]>("legal_policies_current");
  return (
    <>
      <p className="eyebrow">RONDA</p>
      <h1>Políticas</h1>
      <ul className="list-plain stack">
        {current.map((c) => {
          const p = POLICIES[c.code];
          if (!p) return null;
          return (
            <li key={c.code}>
              <Link className="card link-row" href={`/legal/${c.code}`}>
                <span>
                  <strong>{p.title}</strong>
                  <span className="small muted" style={{ display: "block" }}>{p.summary}</span>
                </span>
                <span className={`pill ${c.status === "vigente" ? "lime" : "warn"}`}>{c.status === "vigente" ? `v${c.version}` : "Borrador"}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
