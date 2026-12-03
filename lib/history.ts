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
 *
 * The host can correct a vote for this table (e.g. someone told the host their vote when their
 * ballot didn't work). Corrections only change the table: the round's result stays as it was.
 */

/** Corrections by round, then voter: a player id, or null for "no vote". */
export type Corrections = Record<string, Record<string, string | null>>;
const correctionsKey = (gameId: string) => `history:corrections:${gameId}`;

export async function getCorrections(gameId: string) {
  return (await getStore().getJSON<Corrections>(correctionsKey(gameId))) ?? {};
}

/** `targetId` undefined removes the correction, so the table shows the recorded vote again. */
export async function setCorrection(gameId: string, roundId: string, voterId: string, targetId: string | null | undefined) {
  const all = await getCorrections(gameId);
  const round = { ...(all[roundId] ?? {}) };
  if (targetId === undefined) delete round[voterId];
  else round[voterId] = targetId;
  if (Object.keys(round).length) all[roundId] = round;
  else delete all[roundId];
  await getStore().setJSON(correctionsKey(gameId), all);
}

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

/**
 * "removed": taken out of the game (no longer in the cast) or marked not playing.
 * Banished Traitors are kept apart from banished Faithful (their role was revealed when they went).
 */
export type RowStatus = "in" | "murdered" | "banished" | "banished-traitor" | "removed";

export type VoteHistory = {
  rounds: HistoryRound[];
  /** `status`: still in, or how they left, for the host's "hide" toggles. Only Faithful can be murdered. */
  rows: { id: string; name: string; status: RowStatus; cells: HistoryCell[] }[];
  /** Targets with more than one vote in a round get a colour, the same one all the way through. */
  colours: Record<string, number>;
  /** Everyone who appears, for the host's correction form. */
  people: { id: string; name: string }[];
  corrections: { round: number; roundId: string; voterId: string; voter: string; target: string | null }[];
};

const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export async function voteHistory(game: Game, notPlaying: string[] = []): Promise<VoteHistory> {
  const store = getStore();
  const fixes = await getCorrections(game.id);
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
  // Anyone named only in a correction (in rounds that are still in the table).
  const allPlayers = new Map(all.flatMap((r) => r.players.map((p) => [p.id, p.name] as const)));
  for (const { round } of revealed) {
    for (const [voterId, targetId] of Object.entries(fixes[round.id] ?? {})) {
      for (const id of [voterId, targetId]) if (id && !names.has(id)) names.set(id, allPlayers.get(id) ?? "Unknown");
    }
  }

  const rounds: HistoryRound[] = [];
  const columns: Map<string, HistoryCell>[] = [];
  const colours: Record<string, number> = {};

  for (const { round, reveal } of revealed) {
    const at = when(round);
    // The votes as revealed, with the host's corrections applied.
    const fixed = fixes[round.id] ?? {};
    const votes = (await revealedVotes(reveal))
      .filter((v) => !(v.voterId in fixed))
      .concat(Object.entries(fixed).flatMap(([voterId, targetId]) => (targetId ? [{ voterId, targetId }] : [])));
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
      } else if (inRound.has(id) || id in fixed) {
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

  const hidden = new Set(notPlaying);
  const rowStatus = (id: string): RowStatus => {
    const c = cast.get(id);
    if (game.cast.length && !c) return "removed";
    if (hidden.has(id) && (!c || c.status === "in")) return "removed";
    if (c?.status === "banished" && c.role === "traitor") return "banished-traitor";
    return c?.status ?? "in";
  };
  const rows = [...names.entries()]
    .filter(([id]) => columns.some((col) => col.get(id)?.kind !== "absent"))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, n]) => ({ id, name: n, status: rowStatus(id), cells: columns.map((col) => col.get(id)!) }));

  const corrections = revealed.flatMap(({ round }, i) =>
    Object.entries(fixes[round.id] ?? {}).map(([voterId, targetId]) => ({
      round: i + 1,
      roundId: round.id,
      voterId,
      voter: name(voterId),
      target: targetId ? name(targetId) : null,
    })),
  );
  const people = [...names.entries()].map(([id, n]) => ({ id, name: n })).sort((a, b) => a.name.localeCompare(b.name));
  return { rounds, rows, colours, people, corrections };
}

function tallyText(order: { targetId: string }[], name: (id: string) => string) {
  const counts = new Map<string, number>();
  for (const v of order) counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${name(id)} ${n}`).join(" · ");
}
