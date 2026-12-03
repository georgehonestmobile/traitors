import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getCurrentGame } from "@/lib/game";
import { voteHistory, type HistoryCell } from "@/lib/history";
import { PrintButton } from "@/components/PrintButton";
import { HistoryCorrections } from "@/components/HistoryCorrections";

export const dynamic = "force-dynamic";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: process.env.APP_TIMEZONE || "Europe/London" });
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: process.env.APP_TIMEZONE || "Europe/London" });

function Cell({ cell, colours }: { cell: HistoryCell; colours: Record<string, number> }) {
  if (cell.kind === "out") return <td className="vh-muted">Out</td>;
  if (cell.kind === "none") return <td className="vh-muted">No vote</td>;
  if (cell.kind === "absent") return <td className="vh-muted">—</td>;
  const c = colours[cell.targetId];
  return (
    <td>
      <span className={`vh-chip${c === undefined ? "" : ` c${c % 10}`}`}>{cell.target}</span>
      {cell.tiebreak && <span className="vh-tiebreak">Tiebreak: {cell.tiebreak}</span>}
    </td>
  );
}

/**
 * Who voted for whom, laid out for sharing with every player. Only what has already been revealed
 * appears (see lib/history.ts).
 */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ hide?: string }> }) {
  await requireAdmin();
  const game = await getCurrentGame();
  const { rounds, rows: allRows, colours, people, corrections } = await voteHistory(game);
  // The host can leave out murdered Faithful (their rows only: votes for them still show).
  const hideMurdered = (await searchParams).hide === "murdered";
  const murderedCount = allRows.filter((r) => r.murdered).length;
  const rows = hideMurdered ? allRows.filter((r) => !r.murdered) : allRows;
  const first = rounds[0]?.at;
  const last = rounds[rounds.length - 1]?.at;

  return (
    <div className="vh-page">
      <div className="vh-controls">
        <Link href="/" className="vh-back">← Back</Link>
        <PrintButton />
        {(murderedCount > 0 || hideMurdered) && (
          <Link
            href={hideMurdered ? "/history" : "/history?hide=murdered"}
            className={`vh-toggle${hideMurdered ? " on" : ""}`}
            role="switch"
            aria-checked={hideMurdered}
          >
            <span className="vh-toggle-track" aria-hidden="true"><span /></span>
            Hide murdered Faithful{murderedCount ? ` (${murderedCount})` : ""}
          </Link>
        )}
        <span className="vh-hint">Only revealed rounds and public information are shown. Safe to share with everyone.</span>
        <HistoryCorrections
          rounds={rounds.map((r, i) => ({ id: r.id, label: `Round ${i + 1} · ${day(r.at)}` }))}
          people={people}
          corrections={corrections}
        />
      </div>

      <div className="vh-sheet">
        <div className="vh-kicker">{game.name}</div>
        <h1 className="vh-title">Who voted for whom?</h1>
        {rounds.length > 0 && (
          <p className="vh-sub">
            {rounds.length} round {rounds.length === 1 ? "table" : "tables"}
            {first && last ? ` · ${shortDay(first) === shortDay(last) ? shortDay(first) : `${shortDay(first)} – ${shortDay(last)}`}` : ""}
          </p>
        )}

        {rounds.length === 0 ? (
          <p className="vh-empty">No results have been revealed in this game yet.</p>
        ) : (
          <div className="vh-scroll">
            <table className="vh-table">
              <thead>
                <tr>
                  <th className="vh-voter">Voter</th>
                  {rounds.map((r, i) => (
                    <th key={r.id}>
                      <div>Round {i + 1}</div>
                      <small>{day(r.at)}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <th className="vh-voter" scope="row">{row.name}</th>
                    {row.cells.map((cell, i) => <Cell key={rounds[i].id} cell={cell} colours={colours} />)}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th className="vh-voter">Banished</th>
                  {rounds.map((r) => (
                    <td key={r.id}>
                      {r.banished ? (
                        <>
                          <div>{r.banished.name}{r.banished.role ? ` · ${r.banished.role}` : ""}</div>
                          {r.banished.how && <small>{r.banished.how}</small>}
                        </>
                      ) : (
                        "Nobody"
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {rounds.length > 0 && (
          <>
            <p className="vh-key">
              <b>No vote</b> Didn&apos;t vote <span>·</span> <b>Out</b> No longer in the game <span>·</span> <b>—</b> Not in that round
            </p>
            <div className="vh-notes">
              {rounds.map((r, i) =>
                r.tieNote ? (
                  <p key={r.id}>
                    <b>Round {i + 1}:</b> {r.tally.map((t) => `${t.name} ${t.count}`).join(" · ")}. {r.tieNote}
                  </p>
                ) : null,
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
