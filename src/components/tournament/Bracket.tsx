import Link from "next/link";
import { BATTLE_STATUS_SHORT, DECIDED, roundName, type BracketMatch } from "@/lib/bracket-ui";

/** Llave de eliminación directa: una columna por ronda, desplazable en celulares. */
export function Bracket({ matches }: { matches: BracketMatch[] }) {
  const rounds = Math.max(...matches.map((m) => m.round));
  return (
    <div className="bracket" role="list" aria-label="Llave del campeonato">
      {Array.from({ length: rounds }, (_, i) => i + 1).map((r) => (
        <div className="bracket-round" key={r} role="listitem">
          <h3 className="small muted">{roundName(r, rounds)}</h3>
          <ol className="bracket-col" style={{ ["--gap" as string]: `${(2 ** (r - 1) - 1) * 4.2 + 0.6}rem` }}>
            {matches.filter((m) => m.round === r).map((m) => <MatchCard key={m.id} m={m} />)}
          </ol>
        </div>
      ))}
    </div>
  );
}

function Side({ p, won, lost, corner }: { p: BracketMatch["a"]; won: boolean; lost: boolean; corner: "a" | "b" }) {
  return (
    <div className={`bm-side ${corner} ${won ? "won" : ""} ${lost ? "lost" : ""}`}>
      <span>{p ? p.alias : <span className="muted">por definir</span>}</span>
      {p && <span className="small muted">N{p.level}</span>}
    </div>
  );
}

function MatchCard({ m }: { m: BracketMatch }) {
  const inner = (
    <>
      <Side p={m.a} corner="a" won={m.winner === "a"} lost={m.winner === "b"} />
      <Side p={m.b} corner="b" won={m.winner === "b"} lost={m.winner === "a"} />
      <div className="bm-meta small muted">
        {m.winner ? DECIDED[m.decided_by ?? ""] ?? "" : m.battle ? BATTLE_STATUS_SHORT[m.battle.status] ?? m.battle.status : m.decided_by === "bye" ? "Pase directo" : "Esperando rivales"}
      </div>
    </>
  );
  return (
    <li className={`bm ${m.mine ? "mine" : ""}`}>
      {m.battle ? <Link href={`/b/${m.battle.public_id}`} className="bm-link">{inner}</Link> : <div className="bm-link">{inner}</div>}
    </li>
  );
}
