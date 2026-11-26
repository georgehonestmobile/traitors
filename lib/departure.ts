import * as msg from "./messages";
import { roundStatus } from "./rounds";
import * as slack from "./slack";
import type { Game } from "./game";
import { getStore, rsvpKey, scheduledBallotId, type Round, type Rsvp } from "./store";

/**
 * A player has left the game (murdered, banished, removed, or marked as not playing). Take them out of every open or upcoming
 * round in that game: their vote no longer counts, pending DMs to them are withdrawn, and anyone
 * who voted for them is asked to vote again. Returns the titles of the rounds affected.
 */
export async function removeFromOpenRounds(
  gameId: string,
  player: { id: string; name: string },
  opts: { exceptRoundId?: string; how?: msg.LeftHow } = {},
): Promise<string[]> {
  const store = getStore();
  const rounds = (await store.listRounds(100)).filter((r) => {
    const status = roundStatus(r);
    return (
      r.gameId === gameId &&
      r.id !== opts.exceptRoundId &&
      (status === "open" || status === "scheduled") &&
      r.players.some((p) => p.id === player.id)
    );
  });

  for (const round of rounds) {
    const status = roundStatus(round);
    const votes = await store.getVotes(round.id);
    if (votes.some((v) => v.voterId === player.id)) await store.deleteVote(round.id, player.id);

    // Their DM for this round: withdraw it if it hasn't gone out, otherwise update it.
    const d = round.delivery[player.id];
    if (!round.test && d?.channel) {
      if (round.rsvp && status === "scheduled") {
        // Remote rounds with an RSVP: the ballot still to come, and the RSVP (which may hold a ballot).
        const ballot = scheduledBallotId(d, (await store.getFields<Rsvp>(rsvpKey(round.id)))[player.id]);
        if (ballot) await slack.deleteScheduledMessage(d.channel, ballot).catch(() => {});
        d.scheduledId = undefined;
        if (d.rsvpTs) await slack.updateMessage(d.channel, d.rsvpTs, msg.outOfRoundMessage(round)).catch(() => {});
      } else if (status === "scheduled" && d.scheduledId) {
        await slack.deleteScheduledMessage(d.channel, d.scheduledId).catch(() => {});
        d.scheduledId = undefined;
      } else if (d.ts) {
        await slack.updateMessage(d.channel, d.ts, msg.outOfRoundMessage(round)).catch(() => {});
      }
      if (d.closeScheduledId) {
        await slack.deleteScheduledMessage(d.channel, d.closeScheduledId).catch(() => {});
        d.closeScheduledId = undefined;
      }
    }

    round.players = round.players.filter((p) => p.id !== player.id);
    await store.saveRound(round);

    // Votes for them no longer count: ask those voters to vote again.
    for (const v of votes.filter((v) => v.targetId === player.id && v.voterId !== player.id)) {
      await store.deleteVote(round.id, v.voterId);
      const voter = round.players.find((p) => p.id === v.voterId);
      if (round.test || !voter) continue;
      try {
        const channel = round.delivery[voter.id]?.channel ?? (await slack.openDm(voter.id));
        await slack.postMessage(channel, msg.revoteMessage(round, voter, player.name, opts.how ?? "murdered"));
      } catch (e) {
        console.error(e);
      }
    }
  }
  return rounds.map((r) => r.title);
}

/**
 * Players in an open or upcoming round who shouldn't be there: no longer in the cast (removed,
 * murdered or banished) or marked as not playing. Without a cast, anyone can play.
 */
export function strayPlayers(round: Round, game: Game, notPlaying: Set<string>) {
  const cast = new Map(game.cast.map((c) => [c.playerId, c]));
  return round.players.filter((p) => notPlaying.has(p.id) || (game.cast.length > 0 && cast.get(p.id)?.status !== "in"));
}

/**
 * Take anyone who has left out of the game's open and upcoming rounds. Catches players removed
 * before this check existed, or anything a failed Slack call left behind. Returns whether anything
 * changed.
 */
export async function tidyOpenRounds(game: Game, rounds: Round[], notPlaying: string[]) {
  const skip = new Set(notPlaying);
  const stray = new Map<string, { id: string; name: string }>();
  for (const r of rounds) {
    const status = roundStatus(r);
    if (r.gameId !== game.id || (status !== "open" && status !== "scheduled")) continue;
    for (const p of strayPlayers(r, game, skip)) stray.set(p.id, p);
  }
  for (const p of stray.values()) {
    const c = game.cast.find((m) => m.playerId === p.id);
    const how: msg.LeftHow = c?.status === "murdered" ? "murdered" : c?.status === "banished" ? "banished" : "left";
    await removeFromOpenRounds(game.id, p, { how });
  }
  return stray.size > 0;
}
