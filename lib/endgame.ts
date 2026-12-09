import crypto from "node:crypto";
import * as msg from "./endgameMessages";
import { banish, getCurrentGame, getGame } from "./game";
import { removeFromOpenRounds } from "./departure";
import * as slack from "./slack";
import { getStore } from "./store";

/**
 * The end game, run from Slack and shown on a screen.
 *
 * Each round, the players still in decide in Slack whether to end the game or banish again. The host
 * (the "controller") steps through the reveal from a Slack DM, one square at a time, while the screen
 * (/endgame/<id>) shows each choice with smoke. If everyone chose to end, the game is over. Otherwise
 * everyone votes in Slack to banish someone, and the next round starts with the squares shuffled.
 *
 * Every vote has an "are you sure?" step (pick, then lock in or go back). Once locked in, it can't change.
 *
 * When the game ends, the host picks the ending. A happy ending just plays the finale. A sad ending (only
 * traitors left) plays the finale, offers TRIPLE YOUR ANNUAL LEAVE!, and the Traitors left (from the cast's
 * roles) play steal or split for it: revealed square by square the same way, then the annual leave is shared out.
 */

export type Choice = "end" | "banish";
export type SplitChoice = "steal" | "split";
export type Ending = "happy" | "sad";
/** Days of annual leave up for grabs in steal or split. */
export const AL_POT = 3;

export type EndgamePlayer = { id: string; name: string; photo?: string };

export type Stage =
  | "holding" // a holding page, before anything else: the screen can go up while people arrive
  | "lobby" // the squares are up, nothing asked yet
  | "deciding" // end-or-banish ballots are out
  | "revealing" // stepping through the squares
  | "ended" // everyone chose to end: the game is over
  | "banishing" // banishment ballots are out
  | "banished" // someone has been banished: on to the next round
  // A sad ending only:
  | "stealing" // steal-or-split ballots are out
  | "stealReveal" // stepping through the squares
  | "paid"; // the annual leave is shared out: the end

export type BanishResult = { id: string; votes: Record<string, number>; drawnFrom?: string[] };

export type Endgame = {
  id: string;
  gameId: string;
  createdAt: string;
  /** Where the screen lives, for the link in the controller's DM. */
  baseUrl: string;
  controllerId: string;
  control?: { channel: string; ts: string };
  /** Players still in. */
  players: EndgamePlayer[];
  /** Everyone who started the end game. */
  everyone: EndgamePlayer[];
  round: number;
  stage: Stage;
  /** Changes with every step, so a double press of "Next" only counts once. */
  step: number;
  /** This round's squares, in order (shuffled each round). The reveal goes through them in this order. */
  order: string[];
  revealed: number;
  /** Banishment vote: 1, or 2 for a re-vote between tied players. */
  attempt: number;
  /** A re-vote: only these players can be voted for. */
  tiedIds?: string[];
  ballots: Record<string, { channel?: string; ts?: string; error?: string }>;
  /** Decisions, locked in when the reveal starts (players who didn't vote: "none"). Steal or split reuses this. */
  decisions?: Record<string, Choice | SplitChoice | "none">;
  /** Chosen by the host when the game ends. */
  ending?: Ending;
  /** Steal or split: days of annual leave each player won. */
  payout?: Record<string, number>;
  /** A sad ending: who plays steal or split (the Traitors left). */
  stealerIds?: string[];
  /** A test with no Traitors left: everyone plays steal or split, so the rehearsal still works. */
  stealersAreEveryone?: boolean;
  /** Why the host's last press didn't work, shown in their controls until the next step. */
  notice?: string;
  result?: BanishResult;
  /** Earlier rounds, for the record. */
  history: { round: number; decisions: Record<string, Choice | "none">; banished?: BanishResult }[];
  cancelledAt?: string;
  /** A test run: every ballot goes to the controller (who votes as each player), and nothing changes in the game. */
  test?: boolean;
};

export type EndgameVote = { choice?: Choice | SplitChoice; targetId?: string; at: string };
type Kind = "d" | "b" | "s";

/** Nothing left to do: a happy ending, or the annual leave has been shared out. */
export const isFinished = (eg: Pick<Endgame, "stage" | "ending">) => eg.stage === "paid" || (eg.stage === "ended" && eg.ending !== "sad");

/** The next step ends the game, so the host has to choose a happy or a sad ending. */
export const needsEnding = (eg: Endgame) =>
  (eg.stage === "revealing" && eg.revealed >= eg.order.length && !Object.values(eg.decisions ?? {}).some((d) => d === "banish")) ||
  (eg.stage === "banished" && eg.players.length - 1 < 2);

/**
 * Steal or split for the pot. If nobody steals, the splitters share it. If some steal, the stealers share it
 * and the splitters get nothing. If everyone steals (and there's more than one of them), nobody gets anything.
 * Anyone who didn't vote gets nothing, and doesn't count as stealing.
 */
export function shareOut(choices: Record<string, SplitChoice | "none" | Choice>, pot = AL_POT) {
  const ids = Object.keys(choices);
  const stealers = ids.filter((id) => choices[id] === "steal");
  const splitters = ids.filter((id) => choices[id] === "split");
  const allStole = stealers.length === ids.length && ids.length > 1;
  const winners = allStole ? [] : stealers.length ? stealers : splitters;
  const each = winners.length ? Math.round((pot / winners.length) * 100) / 100 : 0;
  return {
    stealers: stealers.length,
    splitters: splitters.length,
    allStole,
    each,
    payout: Object.fromEntries(ids.map((id) => [id, winners.includes(id) ? each : 0])),
  };
}

const key = (id: string) => `endgame:${id}`;
const CURRENT = "endgame:current";
/** The hash of locked-in votes for the vote that's open now. */
export const voteKey = (eg: Pick<Endgame, "id" | "round" | "stage" | "attempt">, kind: Kind) =>
  `endgame-votes:${eg.id}:${kind}${eg.round}${kind === "b" ? `-${eg.attempt}` : ""}`;
const openVoteKey = (eg: Endgame) =>
  eg.stage === "deciding" ? voteKey(eg, "d") : eg.stage === "banishing" ? voteKey(eg, "b") : eg.stage === "stealing" ? voteKey(eg, "s") : null;

export class EndgameError extends Error {}

export async function getEndgame(id: string) {
  return getStore().getJSON<Endgame>(key(id));
}

export async function currentEndgame(): Promise<Endgame | null> {
  const id = await getStore().getJSON<string>(CURRENT);
  const eg = id ? await getEndgame(id) : null;
  return eg && !eg.cancelledAt ? eg : null;
}

async function save(eg: Endgame) {
  await getStore().setJSON(key(eg.id), eg);
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export async function getVotes(eg: Endgame, kind: Kind) {
  return getStore().getFields<EndgameVote>(voteKey(eg, kind));
}

export const nameOf = (eg: Endgame, id: string) => eg.everyone.find((p) => p.id === id)?.name ?? "Someone";

/* ---------------- Starting and stopping ---------------- */

export async function startEndgame(input: { players: EndgamePlayer[]; controllerId: string; baseUrl: string; test?: boolean }) {
  if (input.players.length < 2) throw new EndgameError("Choose at least two players.");
  if (!input.controllerId) throw new EndgameError("Choose who runs it from Slack.");
  if (!input.test && input.players.some((p) => p.id === input.controllerId)) {
    throw new EndgameError("The person running it can't also be one of the players.");
  }
  const existing = await currentEndgame();
  if (existing && !isFinished(existing)) await cancelEndgame(existing.id);

  const game = await getCurrentGame();
  const eg: Endgame = {
    id: crypto.randomUUID().slice(0, 8),
    gameId: game.id,
    createdAt: new Date().toISOString(),
    baseUrl: input.baseUrl.replace(/\/$/, ""),
    controllerId: input.controllerId,
    players: input.players,
    everyone: input.players,
    round: 1,
    stage: "holding",
    step: 1,
    order: shuffle(input.players.map((p) => p.id)),
    revealed: 0,
    attempt: 1,
    ballots: {},
    history: [],
    ...(input.test ? { test: true } : {}),
  };
  await save(eg);
  await getStore().setJSON(CURRENT, eg.id);
  await getStore().setJSON("endgame:last", eg.id);
  const channel = await slack.openDm(eg.controllerId);
  const ts = await slack.postMessage(channel, msg.controlMessage(eg, {}));
  eg.control = { channel, ts };
  await save(eg);
  return eg;
}

export async function cancelEndgame(id: string) {
  const eg = await getEndgame(id);
  if (!eg || eg.cancelledAt) return;
  eg.cancelledAt = new Date().toISOString();
  await save(eg);
  if ((await getStore().getJSON<string>(CURRENT)) === id) await getStore().setJSON(CURRENT, null);
  await closeBallots(eg, msg.closedBallot());
  if (eg.control) await slack.updateMessage(eg.control.channel, eg.control.ts, msg.cancelledControl()).catch(() => {});
}

/* ---------------- Ballots ---------------- */

async function sendBallots(eg: Endgame) {
  eg.ballots = {};
  await Promise.all(
    eg.players.map(async (p) => {
      const b: Endgame["ballots"][string] = {};
      eg.ballots[p.id] = b;
      try {
        // A test sends every ballot to the controller.
        b.channel = await slack.openDm(eg.test ? eg.controllerId : p.id);
        b.ts = await slack.postMessage(b.channel, ballotFor(eg, p.id));
      } catch (e) {
        b.error = e instanceof Error ? e.message : String(e);
        console.error(`End game ${eg.id}: couldn't send ${p.name}'s ballot:`, b.error);
      }
    }),
  );
}

/** The ballot a player sees now (also used for "go back"). */
export function ballotFor(eg: Endgame, voterId: string) {
  const as = asFor(eg, voterId);
  if (eg.stage === "deciding") return msg.decisionBallot(eg, as);
  if (eg.stage === "stealing") return msg.splitBallot(eg, as);
  const options = eg.players.filter((p) => p.id !== voterId && (!eg.tiedIds || eg.tiedIds.includes(p.id)));
  return msg.banishBallot(eg, options, as);
}

/** In a test, who the controller is voting as (shown on the ballot). */
const asFor = (eg: Endgame, voterId: string) => (eg.test ? eg.players.find((p) => p.id === voterId) : undefined);

/** Replace any ballot that hasn't been used with a "closed" note. */
async function closeBallots(eg: Endgame, closed: ReturnType<typeof msg.closedBallot>) {
  const k = openVoteKey(eg);
  const voted = k ? await getStore().getFields<EndgameVote>(k) : {};
  await Promise.all(
    Object.entries(eg.ballots).map(async ([id, b]) => {
      if (id in voted || !b.channel || !b.ts) return;
      await slack.updateMessage(b.channel, b.ts, closed).catch(() => {});
    }),
  );
}

/** Show the host why their last press didn't work. */
export async function setNotice(eg: Endgame, notice: string) {
  eg.notice = notice;
  await save(eg);
}

export async function refreshControl(eg: Endgame) {
  if (!eg.control) return;
  const k = openVoteKey(eg);
  const votes = k ? await getStore().getFields<EndgameVote>(k) : {};
  await slack.updateMessage(eg.control.channel, eg.control.ts, msg.controlMessage(eg, votes)).catch((e) => console.error(e));
}

/* ---------------- Voting (from Slack) ---------------- */

type Ref = { id: string; kind: Kind; round: number; attempt: number; as?: string };
export function parseRef(ref: string): Ref | null {
  const m = ref.match(/^([\w-]+):(d|b|s)(\d+)-(\d+)(?::(\w+))?$/);
  return m ? { id: m[1], kind: m[2] as Kind, round: Number(m[3]), attempt: Number(m[4]), ...(m[5] ? { as: m[5] } : {}) } : null;
}

/** The open end game for this ballot, and who is voting: in a test, the controller votes as the ballot's player. */
async function openFor(ref: Ref, clickerId: string) {
  const eg = await getEndgame(ref.id);
  if (!eg || eg.cancelledAt) return { closed: msg.closedBallot() };
  const voterId = eg.test ? (ref.as && clickerId === eg.controllerId ? ref.as : "") : clickerId;
  const stage = ref.kind === "d" ? "deciding" : ref.kind === "s" ? "stealing" : "banishing";
  const current = eg.stage === stage && eg.round === ref.round && (ref.kind !== "b" || eg.attempt === ref.attempt);
  if (!current) return { closed: msg.closedBallot() };
  if (!eg.players.some((p) => p.id === voterId)) return { closed: msg.notInEndgame() };
  return { eg, voterId };
}

/** Step one: they picked. Show "are you sure?" (nothing is recorded yet). */
export async function pick(refText: string, clickerId: string, value: string) {
  const ref = parseRef(refText);
  if (!ref) return msg.closedBallot();
  const { eg, closed, voterId } = await openFor(ref, clickerId);
  if (!eg) return closed!;
  const already = (await getStore().getFields<EndgameVote>(voteKey(eg, ref.kind)))[voterId];
  if (already) return msg.lockedIn(eg, already, nameOf, asFor(eg, voterId));
  if (ref.kind === "d") {
    if (value !== "end" && value !== "banish") return ballotFor(eg, voterId);
    return msg.confirmDecision(eg, value, asFor(eg, voterId));
  }
  if (ref.kind === "s") {
    if (value !== "steal" && value !== "split") return ballotFor(eg, voterId);
    return msg.confirmSplit(eg, value, asFor(eg, voterId));
  }
  const target = eg.players.find((p) => p.id === value);
  if (!target || target.id === voterId || (eg.tiedIds && !eg.tiedIds.includes(target.id))) return ballotFor(eg, voterId);
  return msg.confirmBanish(eg, target, asFor(eg, voterId));
}

/** "Go back": the ballot again. */
export async function back(refText: string, clickerId: string) {
  const ref = parseRef(refText);
  if (!ref) return msg.closedBallot();
  const { eg, closed, voterId } = await openFor(ref, clickerId);
  if (!eg) return closed!;
  const already = (await getStore().getFields<EndgameVote>(voteKey(eg, ref.kind)))[voterId];
  if (already) return msg.lockedIn(eg, already, nameOf, asFor(eg, voterId));
  return ballotFor(eg, voterId);
}

/** Step two: locked in. */
export async function lockIn(refText: string, clickerId: string, value: string) {
  const ref = parseRef(refText);
  if (!ref) return msg.closedBallot();
  const { eg, closed, voterId } = await openFor(ref, clickerId);
  if (!eg) return closed!;
  const vk = voteKey(eg, ref.kind);
  let vote: EndgameVote;
  if (ref.kind === "d") {
    if (value !== "end" && value !== "banish") return ballotFor(eg, voterId);
    vote = { choice: value, at: new Date().toISOString() };
  } else if (ref.kind === "s") {
    if (value !== "steal" && value !== "split") return ballotFor(eg, voterId);
    vote = { choice: value, at: new Date().toISOString() };
  } else {
    const target = eg.players.find((p) => p.id === value);
    if (!target || target.id === voterId || (eg.tiedIds && !eg.tiedIds.includes(target.id))) return ballotFor(eg, voterId);
    vote = { targetId: target.id, at: new Date().toISOString() };
  }
  if (!(await getStore().claim(`${vk}:lock:${voterId}`, 7 * 24 * 60 * 60))) {
    const already = (await getStore().getFields<EndgameVote>(vk))[voterId];
    return already ? msg.lockedIn(eg, already, nameOf, asFor(eg, voterId)) : msg.closedBallot();
  }
  await getStore().setField(vk, voterId, vote);
  await refreshControl(eg);
  return msg.lockedIn(eg, vote, nameOf, asFor(eg, voterId));
}

/* ---------------- The controller's "Next" ---------------- */

function tally(votes: Record<string, EndgameVote>) {
  const counts: Record<string, number> = {};
  for (const v of Object.values(votes)) if (v.targetId) counts[v.targetId] = (counts[v.targetId] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(counts));
  return { counts, leaders: Object.keys(counts).filter((id) => counts[id] === top) };
}

/**
 * Move the end game on one step. `step` is the step the button was shown at: if it has moved on since
 * (a double press, or two people), nothing happens. `force` moves on without waiting for every vote.
 * `ending` is the host's choice when the game is about to end (happy, or sad: steal or split).
 */
export async function next(id: string, opts: { step?: number; force?: boolean; ending?: Ending } = {}) {
  const eg = await getEndgame(id);
  if (!eg || eg.cancelledAt) throw new EndgameError("This end game has finished.");
  if (opts.step !== undefined && opts.step !== eg.step) return eg;
  const n = eg.players.length;

  switch (eg.stage) {
    case "holding":
      eg.stage = "lobby";
      break;

    case "lobby":
      eg.stage = "deciding";
      eg.decisions = undefined;
      await sendBallots(eg);
      break;

    case "deciding": {
      const votes = await getVotes(eg, "d");
      if (Object.keys(votes).length < n && !opts.force) throw new EndgameError("Not everyone has voted yet.");
      await closeBallots(eg, msg.closedBallot());
      eg.decisions = Object.fromEntries(eg.order.map((pid) => [pid, votes[pid]?.choice ?? "none"]));
      eg.stage = "revealing";
      eg.revealed = 0;
      break;
    }

    case "revealing": {
      if (eg.revealed < eg.order.length) {
        eg.revealed++;
        break;
      }
      const decisions = eg.decisions ?? {};
      const anyBanish = Object.values(decisions).some((d) => d === "banish");
      if (!anyBanish) {
        await setEnding(eg, opts.ending, eg.players);
        eg.history.push({ round: eg.round, decisions: decisions as Record<string, Choice | "none"> });
        eg.stage = "ended";
      } else {
        eg.stage = "banishing";
        eg.attempt = 1;
        eg.tiedIds = undefined;
        eg.result = undefined;
        await sendBallots(eg);
      }
      break;
    }

    case "banishing": {
      const votes = await getVotes(eg, "b");
      if (Object.keys(votes).length < n && !opts.force) throw new EndgameError("Not everyone has voted yet.");
      await closeBallots(eg, msg.closedBallot());
      const { counts, leaders } = tally(votes);
      const pool = leaders.length ? leaders : (eg.tiedIds ?? eg.players.map((p) => p.id));
      if (pool.length > 1 && eg.attempt === 1) {
        // A tie: everyone votes again, between the tied players only.
        eg.attempt = 2;
        eg.tiedIds = pool;
        await sendBallots(eg);
        break;
      }
      const banishedId = pool.length > 1 ? pool[crypto.randomInt(pool.length)] : pool[0];
      eg.result = { id: banishedId, votes: counts, ...(pool.length > 1 ? { drawnFrom: pool } : {}) };
      eg.stage = "banished";
      eg.history.push({ round: eg.round, decisions: (eg.decisions ?? {}) as Record<string, Choice | "none">, banished: eg.result });
      // Keep the game's cast in step (not in a test).
      const p = eg.players.find((x) => x.id === banishedId)!;
      if (!eg.test) await banish(eg.gameId, { id: p.id, name: p.name }).catch((e) => console.error(e));
      if (!eg.test) await removeFromOpenRounds(eg.gameId, { id: p.id, name: p.name }, { how: "banished" }).catch((e) => console.error(e));
      break;
    }

    case "banished": {
      if (eg.players.length - 1 < 2) await setEnding(eg, opts.ending, eg.players.filter((p) => p.id !== eg.result?.id));
      eg.players = eg.players.filter((p) => p.id !== eg.result?.id);
      eg.round++;
      eg.order = shuffle(eg.players.map((p) => p.id));
      eg.revealed = 0;
      eg.decisions = undefined;
      eg.tiedIds = undefined;
      eg.attempt = 1;
      eg.result = undefined;
      if (eg.players.length < 2) {
        eg.stage = "ended";
      } else {
        eg.stage = "deciding";
        await sendBallots(eg);
      }
      break;
    }

    case "ended":
      if (eg.ending !== "sad") return eg;
      // TRIPLE YOUR ANNUAL LEAVE! Steal or split for the Traitors, with fresh squares.
      if (eg.stealerIds) eg.players = eg.players.filter((p) => eg.stealerIds!.includes(p.id));
      eg.stage = "stealing";
      eg.order = shuffle(eg.players.map((p) => p.id));
      eg.revealed = 0;
      eg.decisions = undefined;
      await sendBallots(eg);
      break;

    case "stealing": {
      const votes = await getVotes(eg, "s");
      if (Object.keys(votes).length < n && !opts.force) throw new EndgameError("Not everyone has voted yet.");
      await closeBallots(eg, msg.closedBallot());
      eg.decisions = Object.fromEntries(eg.order.map((pid) => [pid, votes[pid]?.choice ?? "none"]));
      eg.stage = "stealReveal";
      eg.revealed = 0;
      break;
    }

    case "stealReveal":
      if (eg.revealed < eg.order.length) {
        eg.revealed++;
        break;
      }
      eg.payout = shareOut(eg.decisions as Record<string, SplitChoice | "none">).payout;
      eg.stage = "paid";
      break;

    case "paid":
      return eg;
  }
  eg.step++;
  eg.notice = undefined;
  await save(eg);
  await refreshControl(eg);
  return eg;
}

/**
 * Set the ending. A sad ending needs Traitors among the players left (their roles in the cast): only they play
 * steal or split. In a test with none, everyone plays, so it can still be rehearsed.
 */
async function setEnding(eg: Endgame, ending: Ending | undefined, left: EndgamePlayer[]) {
  if (!ending) throw new EndgameError("Choose a happy or a sad ending.");
  if (ending === "sad") {
    const game = await getGame(eg.gameId);
    const traitors = left.filter((p) => game?.cast.some((c) => c.playerId === p.id && c.role === "traitor"));
    if (!traitors.length && !eg.test) {
      throw new EndgameError("None of the players left is a Traitor in the cast, so nobody can play steal or split. Choose a happy ending, or set their roles first.");
    }
    eg.stealerIds = (traitors.length ? traitors : left).map((p) => p.id);
    eg.stealersAreEveryone = !traitors.length;
  }
  eg.ending = ending;
}

/* ---------------- What the screen sees ---------------- */

export type ScreenSquare = { id: string; name: string; photo?: string; voted: boolean; decision?: Choice | SplitChoice | "none"; days?: number };

/** Only what's been revealed: decisions for squares not yet revealed never leave the server. */
export async function screenView(id: string) {
  const eg = await getEndgame(id);
  if (!eg) return null;
  const k = openVoteKey(eg);
  const votes = k ? await getStore().getFields<EndgameVote>(k) : {};
  const revealing = eg.stage === "revealing" || eg.stage === "stealReveal";
  const voting = eg.stage === "deciding" || eg.stage === "banishing" || eg.stage === "stealing";
  const squares: ScreenSquare[] = eg.order
    .map((pid) => eg.players.find((p) => p.id === pid))
    .filter((p): p is EndgamePlayer => !!p)
    .map((p, i) => ({
      id: p.id,
      name: p.name,
      photo: p.photo,
      voted: p.id in votes,
      ...(revealing && i < eg.revealed ? { decision: eg.decisions?.[p.id] } : {}),
      ...(!revealing && !voting && eg.stage !== "lobby" && eg.decisions ? { decision: eg.decisions[p.id] } : {}),
      ...(eg.stage === "paid" && eg.payout ? { days: eg.payout[p.id] ?? 0 } : {}),
    }));
  const allRevealed = revealing && eg.revealed >= eg.order.length;
  const steal = eg.stage === "stealing" || eg.stage === "stealReveal" || eg.stage === "paid";
  // Steal or split: the outcome, once every square is showing.
  const split = steal && (allRevealed || eg.stage === "paid") ? shareOut(eg.decisions as Record<string, SplitChoice | "none">) : undefined;
  return {
    id: eg.id,
    stage: eg.stage,
    step: eg.step,
    round: eg.round,
    revealed: eg.revealed,
    attempt: eg.attempt,
    squares,
    votedCount: Object.keys(votes).length,
    total: eg.players.length,
    cancelled: !!eg.cancelledAt,
    test: !!eg.test,
    /** "steal" from the sad ending's steal or split onwards. */
    phase: steal ? ("steal" as const) : ("main" as const),
    ending: eg.ending,
    pot: AL_POT,
    // Once every square is showing: does the game end here?
    verdict: !steal && (allRevealed || eg.stage === "ended") ? (Object.values(eg.decisions ?? {}).some((d) => d === "banish") ? "banish" : "end") : undefined,
    split: split && {
      stealers: split.stealers,
      splitters: split.splitters,
      allStole: split.allStole,
      each: split.each,
      winners: Object.keys(split.payout).filter((id) => split.payout[id] > 0).map((id) => nameOf(eg, id)),
    },
  };
}

export type ScreenView = NonNullable<Awaited<ReturnType<typeof screenView>>>;
