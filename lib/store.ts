import { Redis } from "@upstash/redis";

/** `photo`: a large Slack picture (for the end-game screen), only fetched fresh from Slack. */
export type Player = { id: string; name: string; avatar?: string; photo?: string };

export type Delivery = {
  /** DM channel id between the bot and this player */
  channel?: string;
  /** Set when the DM was posted immediately */
  ts?: string;
  /** Set when the DM was scheduled for the opening time */
  scheduledId?: string;
  /** The "voting has closed" DM scheduled for the deadline */
  closeScheduledId?: string;
  /** Remote rounds with an RSVP: the RSVP DM, posted when the round was created. */
  rsvpTs?: string;
  error?: string;
};

export type Round = {
  id: string;
  title: string;
  /** ISO timestamps (UTC) */
  opensAt: string;
  closesAt: string;
  createdAt: string;
  players: Player[];
  delivery: Record<string, Delivery>;
  closedEarlyAt?: string;
  cancelledAt?: string;
  /** Test round: no Slack DMs; the host casts votes from the admin panel. */
  test?: boolean;
  /** The game this round belongs to (missing on rounds from before games existed). */
  gameId?: string;
  /** "remote" (default): vote in Slack over a window. "meeting": RSVP, then vote live in the meeting. */
  format?: "remote" | "meeting";
  meeting?: Meeting;
  /**
   * Remote rounds only: players are asked first whether they can vote in the window. Those who
   * can't vote in advance; everyone else gets their ballot when voting opens.
   */
  rsvp?: { opensAt: string; closesAt: string };
  /** The schedule event this round was set up for. */
  scheduleId?: string;
};

export type Meeting = {
  /** When the meeting starts. Advance votes close then (or when votes are requested, if sooner). */
  at: string;
  rsvpOpensAt: string;
  rsvpClosesAt: string;
  /** Set when the host requests votes in the meeting. */
  requestedAt?: string;
  votingClosesAt?: string;
  /** The in-meeting ballot DMs, by player. */
  ballots?: Record<string, { channel?: string; ts?: string; error?: string }>;
  finishedAt?: string;
  /** When the host last asked attendees whether they're in the office or dialling in. */
  joinAskedAt?: string;
  /** Everyone dials in: no office or paper votes, so attendees are only asked whether they're coming. */
  virtual?: boolean;
};

/** How an attendee joins the meeting: in the office (votes on paper) or dialling in (votes in Slack). */
export type JoinMode = "office" | "dial-in";

export type Rsvp = {
  answer: "yes" | "no";
  at: string;
  /** For "yes": how they're joining. Can change until an hour before the meeting. */
  join?: JoinMode;
  joinAt?: string;
  /** Set when the host changed it on the round page. */
  byHost?: boolean;
  /**
   * Remote rounds with an RSVP: their ballot, scheduled for when voting opens. Unset: the one in
   * `delivery`. null: withdrawn (they're voting in advance). A string: rescheduled.
   */
  ballotScheduledId?: string | null;
};
export const rsvpKey = (roundId: string) => `rsvp:${roundId}`;

/** Remote rounds: a player's ballot still scheduled to go out when voting opens, if any. */
export const scheduledBallotId = (d: Delivery | undefined, rsvp: Rsvp | undefined) =>
  rsvp?.ballotScheduledId === undefined ? d?.scheduledId : (rsvp.ballotScheduledId ?? undefined);

/**
 * Meeting banishments: the office's paper votes, entered by the host as each paper is revealed.
 * Kept apart from the reveal's state so one person can enter them while another runs the script.
 * `targetId` null: a blank or spoilt paper.
 */
export type PaperEntry = { targetId: string | null; at: string };
export const paperKey = (roundId: string) => `paper:${roundId}`;

/** Attendees can switch between the office and dialling in until an hour before the meeting. */
export const JOIN_LOCK_MS = 60 * 60 * 1000;
/** Whether this RSVP puts them in the office (paper vote). Never in an all-virtual meeting. */
export const inOffice = (m: Meeting | undefined, rsvp: Rsvp | undefined) =>
  !!m && !m.virtual && rsvp?.answer === "yes" && rsvp.join === "office";
export const joinLocksAt = (m: Meeting) => new Date(Date.parse(m.at) - JOIN_LOCK_MS).toISOString();

export type Vote = {
  voterId: string;
  targetId: string;
  at: string;
  /**
   * Meeting banishments. "paper": a paper vote from the office, entered by the host.
   * "host": an advance vote the host entered for someone who couldn't vote in Slack (counts like any Slack vote).
   */
  via?: "paper" | "host";
};

export interface Store {
  readonly kind: "redis" | "memory";
  saveRound(round: Round): Promise<void>;
  getRound(id: string): Promise<Round | null>;
  listRounds(limit?: number): Promise<Round[]>;
  /** Records a vote only if this voter hasn't voted in this round. Returns false if they already had. */
  castVote(roundId: string, vote: Vote): Promise<boolean>;
  getVotes(roundId: string): Promise<Vote[]>;
  deleteVote(roundId: string, voterId: string): Promise<void>;
  /** Removes the round, its votes and the given extra keys. */
  deleteRound(id: string, extraKeys?: string[]): Promise<void>;
  getJSON<T>(key: string): Promise<T | null>;
  setJSON(key: string, value: unknown): Promise<void>;
  /** Small hashes (e.g. RSVPs): one field per player. */
  setField(key: string, field: string, value: unknown): Promise<void>;
  getFields<T>(key: string): Promise<Record<string, T>>;
  /** Atomic "claim": true for the first caller only, until ttl expires. */
  claim(key: string, ttlSeconds: number): Promise<boolean>;
}

const roundKey = (id: string) => `round:${id}`;
const votesKey = (id: string) => `votes:${id}`;
const ROUNDS_INDEX = "rounds";

class RedisStore implements Store {
  readonly kind = "redis" as const;
  constructor(private redis: Redis) {}

  async saveRound(round: Round) {
    await this.redis.set(roundKey(round.id), round);
    await this.redis.zadd(ROUNDS_INDEX, { score: Date.parse(round.createdAt), member: round.id });
  }

  async getRound(id: string) {
    return (await this.redis.get<Round>(roundKey(id))) ?? null;
  }

  async listRounds(limit = 50) {
    const ids = await this.redis.zrange<string[]>(ROUNDS_INDEX, 0, limit - 1, { rev: true });
    if (!ids.length) return [];
    const rounds = await this.redis.mget<(Round | null)[]>(...ids.map(roundKey));
    return rounds.filter((r): r is Round => !!r);
  }

  async castVote(roundId: string, vote: Vote) {
    const added = await this.redis.hsetnx(votesKey(roundId), vote.voterId, vote);
    return added === 1;
  }

  async getVotes(roundId: string) {
    const all = await this.redis.hgetall<Record<string, Vote>>(votesKey(roundId));
    return Object.values(all ?? {});
  }

  async deleteVote(roundId: string, voterId: string) {
    await this.redis.hdel(votesKey(roundId), voterId);
  }

  async deleteRound(id: string, extraKeys: string[] = []) {
    await this.redis.del(roundKey(id), votesKey(id), ...extraKeys);
    await this.redis.zrem(ROUNDS_INDEX, id);
  }

  async getJSON<T>(key: string) {
    return (await this.redis.get<T>(key)) ?? null;
  }
  async setField(key: string, field: string, value: unknown) {
    await this.redis.hset(key, { [field]: value });
  }
  async getFields<T>(key: string) {
    return (await this.redis.hgetall<Record<string, T>>(key)) ?? {};
  }
  async setJSON(key: string, value: unknown) {
    await this.redis.set(key, value);
  }
  async claim(key: string, ttlSeconds: number) {
    return (await this.redis.set(key, 1, { nx: true, ex: ttlSeconds })) === "OK";
  }
}

/** Dev-only fallback. Data is lost when the server restarts. */
class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private rounds = new Map<string, Round>();
  private votes = new Map<string, Map<string, Vote>>();

  async saveRound(round: Round) {
    this.rounds.set(round.id, structuredClone(round));
  }
  async getRound(id: string) {
    const r = this.rounds.get(id);
    return r ? structuredClone(r) : null;
  }
  async listRounds(limit = 50) {
    return [...this.rounds.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((r) => structuredClone(r));
  }
  async castVote(roundId: string, vote: Vote) {
    const m = this.votes.get(roundId) ?? new Map<string, Vote>();
    this.votes.set(roundId, m);
    if (m.has(vote.voterId)) return false;
    m.set(vote.voterId, vote);
    return true;
  }
  async getVotes(roundId: string) {
    return [...(this.votes.get(roundId)?.values() ?? [])];
  }
  async deleteVote(roundId: string, voterId: string) {
    this.votes.get(roundId)?.delete(voterId);
  }
  async deleteRound(id: string, extraKeys: string[] = []) {
    this.rounds.delete(id);
    this.votes.delete(id);
    for (const k of extraKeys) this.kv.delete(k);
  }
  private kv = new Map<string, unknown>();
  private claims = new Map<string, number>();
  async getJSON<T>(key: string) {
    const v = this.kv.get(key);
    return v === undefined ? null : (structuredClone(v) as T);
  }
  async setJSON(key: string, value: unknown) {
    this.kv.set(key, structuredClone(value));
  }
  async setField(key: string, field: string, value: unknown) {
    const h = (this.kv.get(key) as Record<string, unknown>) ?? {};
    this.kv.set(key, { ...h, [field]: structuredClone(value) });
  }
  async getFields<T>(key: string) {
    return structuredClone((this.kv.get(key) as Record<string, T>) ?? {});
  }
  async claim(key: string, ttlSeconds: number) {
    const until = this.claims.get(key);
    if (until && until > Date.now()) return false;
    this.claims.set(key, Date.now() + ttlSeconds * 1000);
    return true;
  }
}

const g = globalThis as unknown as { __roundTableStore?: Store };

export function getStore(): Store {
  if (g.__roundTableStore) return g.__roundTableStore;

  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    g.__roundTableStore = new RedisStore(new Redis({ url, token }));
  } else {
    if (process.env.VERCEL) {
      throw new Error(
        "No Redis configured. Add Upstash Redis to this Vercel project (Storage tab) so KV_REST_API_URL and KV_REST_API_TOKEN are set.",
      );
    }
    g.__roundTableStore = new MemoryStore();
  }
  return g.__roundTableStore;
}
