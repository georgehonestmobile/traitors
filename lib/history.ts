import type { Game } from "./game";
import { getReveal, revealedVotes } from "./reveal";
import { effectiveCloseAt } from "./rounds";
import { getStore } from "./store";

/**
 * Who voted for whom, for sharing with every player. It must not give anything away, so it only
 * uses what has already been revealed at a Round Table:
 *  - Rounds whose results have been revealed. Test, cancelled and unrevealed rounds are left out.
 *  - The votes as revealed (paper votes as entered, blank papers as no vote), and any tiebreak re-votes.
 *  - A role only for players banished in one of these rounds, as revealed when they were banished
 *    ("Faithful" or "Traitor", never whether they were recruited). Nobody else's role appears.
 *  - Players who have left show as "Out", without saying how.
 * No commentary or analysis: just the votes.
 */

export type HistoryCell =
  | { kind: "vote"; targetId: string; target: string; tiebreak?: string }
  | { kind: "none" }
  | { kind: "out" }
  | { kind: "absent" };

export type HistoryRound = {
  id: string;
  title: string;
  at: string;
  banished?: { name: string; role?: "Faithful" | "Traitor"; how?: string };
  tally: { name: string; count: number }[];
  /** A line on how a tie was settled, if there was one. */
  tieNote?: string;
};

export type VoteHistory = {
  rounds: HistoryRound[];
  rows: { id: string; name: string; cells: HistoryCell[] }[];
  /** Targets with more than one vote in a round get a colour, the same one all the way through. */
  colours: Record<string, number>;
};

const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export async function voteHistory(game: Game): Promise<VoteHistory> {
  const store = getStore();
  const all = (await store.listRounds(500)).filter((r) => r.gameId === game.id && !r.test && !r.cancelledAt);
  const revealed = (
    await Promise.all(
      all.map(async (round) => {
        const reveal = await getReveal(round.id);
        return reveal?.status === "done" && reveal.outcome ? { round, reveal } : null;
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => !!x);
  const when = (r: (typeof revealed)[number]["round"]) => r.meeting?.at ?? new Date(effectiveCloseAt(r)).toISOString();
  revealed.sort((a, b) => when(a.round).localeCompare(when(b.round)));

  // Everyone who has played: the cast, plus anyone in these rounds from before the cast existed.
  const names = new Map<string, string>();
  for (const c of game.cast) names.set(c.playerId, c.name);
  for (const { round } of revealed) for (const p of round.players) if (!names.has(p.id)) names.set(p.id, p.name);
  const name = (id: string) => names.get(id) ?? "Unknown";
  const cast = new Map(game.cast.map((c) => [c.playerId, c]));

  const rounds: HistoryRound[] = [];
  const columns: Map<string, HistoryCell>[] = [];
  const colours: Record<string, number> = {};

  for (const { round, reveal } of revealed) {
    const at = when(round);
    const votes = await revealedVotes(reveal);
    const outcome = reveal.outcome!;
    const tb = outcome.tiebreak;
    const revotes = new Map((tb?.revote?.votes ?? []).map((v) => [v.voterId, v.targetId]));

    const counts = new Map<string, number>();
    for (const v of votes) counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + 1);
    for (const [id, n] of counts) if (n > 1 && !(id in colours)) colours[id] = Object.keys(colours).length;

    const inRound = new Set(round.players.map((p) => p.id));
    const byVoter = new Map(votes.map((v) => [v.voterId, v.targetId]));
    const column = new Map<string, HistoryCell>();
    for (const id of names.keys()) {
      const target = byVoter.get(id);
      const re = revotes.get(id);
      if (target) {
        column.set(id, { kind: "vote", targetId: target, target: name(target), ...(re ? { tiebreak: name(re) } : {}) });
      } else if (inRound.has(id)) {
        column.set(id, { kind: "none" });
      } else {
        const c = cast.get(id);
        const outBefore = c && c.status !== "in" && c.outAt && c.outAt <= at;
        column.set(id, { kind: outBefore ? "out" : "absent" });
      }
    }
    columns.push(column);

    const banishedId = outcome.banished[0];
    const member = banishedId ? cast.get(banishedId) : undefined;
    // Their role was revealed when they were banished, so it's public. Recruitment isn't mentioned.
    const role = member?.status === "banished" && member.outRoundId === round.id ? (member.role === "traitor" ? "Traitor" : "Faithful") : undefined;
    let tieNote: string | undefined;
    if (tb) {
      const tied = and(tb.tiedIds.map(name));
      tieNote = tb.revote
        ? `${tied} tied on ${tb.tiedCount}. After the tiebreak re-vote: ${tallyText(tb.order, name) || "no votes"}.`
        : `${tied} tied on ${tb.tiedCount}. Recount: ${tallyText(tb.order, name) || "no votes left"}.`;
      if (outcome.drawnFrom) tieNote += ` Still level, so ${and(outcome.drawnFrom.map(name))} drew straws.`;
    }
    rounds.push({
      id: round.id,
      title: round.title,
      at,
      ...(banishedId
        ? {
            banished: {
              name: name(banishedId),
              ...(role ? { role } : {}),
              ...(outcome.drawnFrom ? { how: "Short-straw draw" } : tb ? { how: "After a tiebreak" } : {}),
            },
          }
        : {}),
      tally: [...counts].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ name: name(id), count })),
      ...(tieNote ? { tieNote } : {}),
    });
  }

  const rows = [...names.entries()]
    .filter(([id]) => columns.some((col) => col.get(id)?.kind !== "absent"))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, n]) => ({ id, name: n, cells: columns.map((col) => col.get(id)!) }));

  return { rounds, rows, colours };
}

function tallyText(order: { targetId: string }[], name: (id: string) => string) {
  const counts = new Map<string, number>();
  for (const v of order) counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${name(id)} ${n}`).join(" · ");
}
