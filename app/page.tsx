import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, relative } from "@/lib/format";
import { departures, gameStats, getCurrentGame, getNotPlaying, removals } from "@/lib/game";
import { tidyOpenRounds } from "@/lib/departure";
import { undecidedAttendees } from "@/lib/meeting";
import { getReveal } from "@/lib/reveal";
import { formatDay, summarize, todayIn } from "@/lib/schedule";
import { buildTodos, roundForRow } from "@/lib/todo";
import { roundStatus } from "@/lib/rounds";
import { listPlayers } from "@/lib/slack";
import { getStore, type Player, type Round } from "@/lib/store";
import { CastPanel } from "@/components/CastPanel";
import { DeleteRoundButton } from "@/components/DeleteRoundButton";
import { GameHeader } from "@/components/GameHeader";
import { NotPlayingPanel } from "@/components/NotPlayingPanel";
import { SchedulePanel } from "@/components/SchedulePanel";
import { EndgamePanel } from "@/components/EndgamePanel";
import { currentEndgame, getEndgame, isFinished, needsEnding } from "@/lib/endgame";
import { StatusPill } from "@/components/StatusPill";
import { Timeline } from "@/components/Timeline";
import { TodoPanel } from "@/components/TodoPanel";
import { TopBar } from "@/components/TopBar";

export const dynamic = "force-dynamic";

function RoundCard({ round, votes, now }: { round: Round; votes: number; now: number }) {
  const status = roundStatus(round, now);
  const pct = Math.round((votes / round.players.length) * 100);
  return (
    <div className="round-card">
      <Link href={`/rounds/${round.id}`} className="round-link">
        <div className="top">
          <span className="name">{round.test && <span className="test-tag">Test</span>}{round.title}</span>
          <StatusPill status={status} />
        </div>
        <div className="meta">
          <span>{votes} of {round.players.length} voted</span>
          {round.meeting ? (
            status !== "closed" && status !== "cancelled" && <span>🗣️ Meeting {relative(round.meeting.at, now)}</span>
          ) : (
            <>
              {status === "scheduled" && <span>Opens {relative(round.opensAt, now)}</span>}
              {status === "open" && <span>Closes {relative(round.closesAt, now)}</span>}
            </>
          )}
          {(status === "closed" || status === "cancelled") && <span>{formatDateTime(round.opensAt)}</span>}
        </div>
        <div className="progress" style={{ marginTop: 10 }}><span style={{ width: `${pct}%` }} /></div>
      </Link>
      <div className="foot">
        <DeleteRoundButton id={round.id} title={round.title} active={!round.test && (status === "open" || status === "scheduled")} />
      </div>
    </div>
  );
}

export default async function Home() {
  await requireAdmin();
  const store = getStore();

  let everyone: Player[] = [];
  let slackError: string | null = null;
  try {
    everyone = await listPlayers();
  } catch (e) {
    slackError = e instanceof Error ? e.message : String(e);
  }

  const [game, notPlayingIds, loaded] = await Promise.all([
    getCurrentGame(),
    getNotPlaying(everyone),
    store.listRounds(100),
  ]);
  // Anyone who has left but is still in an open or upcoming round is taken out now.
  const tidied = await tidyOpenRounds(game, loaded, notPlayingIds).catch((e) => {
    console.error(e);
    return false;
  });
  const rounds = tidied ? await store.listRounds(100) : loaded;
  const notPlaying = new Set(notPlayingIds);
  const directory = everyone.filter((p) => !notPlaying.has(p.id));
  const castIds = new Set(game.cast.map((c) => c.playerId));

  const voteCounts = new Map(
    await Promise.all(rounds.map(async (r) => [r.id, (await store.getVotes(r.id)).length] as const)),
  );
  const roundTitles = new Map(rounds.map((r) => [r.id, r.title]));
  const thisGame = rounds.filter((r) => r.gameId === game.id);
  const earlier = rounds.filter((r) => r.gameId !== game.id);
  const now = Date.now();
  const gameNumber = Number(game.name.match(/^Game (\d+)$/)?.[1]);
  const today = todayIn(process.env.APP_TIMEZONE || "Europe/London");
  const schedule = summarize(
    game.schedule ?? [],
    game.plannedStart ?? game.cast.length,
    departures(game),
    today,
    removals(game, notPlayingIds),
  );
  const reveals = await Promise.all(
    thisGame.filter((r) => roundStatus(r, now) === "closed").map(async (r) => [r.id, await getReveal(r.id)] as const),
  );
  const revealed = new Set(reveals.filter(([, st]) => st?.status === "done").map(([id]) => id));
  // Meeting rounds waiting on votes: attendees who haven't said whether they're in the office or dialling in.
  const undecided = Object.fromEntries(
    await Promise.all(
      thisGame
        .filter((r) => r.meeting && !r.test && !r.meeting.requestedAt && roundStatus(r, now) === "open")
        .map(async (r) => [r.id, (await undecidedAttendees(r)).length] as const),
    ),
  );
  const todos = buildTodos({ game, schedule, rounds: thisGame, revealed, today, now, undecided });
  const setUp = Object.fromEntries(
    schedule.rows
      .filter((r) => r.kind === "banishment")
      .flatMap((r) => {
        const round = roundForRow(r, thisGame);
        return round ? [[r.id, { id: round.id, title: round.title }]] : [];
      }),
  );
  const nextLabel = schedule.next ? `Next: ${formatDay(schedule.next.date)} ${schedule.next.kind === "end" ? "end game" : schedule.next.kind}` : undefined;

  // The end game: the current one, or the last one if it has finished.
  const lastEndgameId = await store.getJSON<string>("endgame:last");
  const eg = (await currentEndgame()) ?? (lastEndgameId ? await getEndgame(lastEndgameId) : null);
  const HOST_ID = "U05NPDYL8ES";
  const controllers = [...everyone.filter((p) => notPlaying.has(p.id)), ...directory.filter((p) => !game.cast.some((c) => c.playerId === p.id && c.status === "in"))]
    .filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i)
    .sort((a, b) => (a.id === HOST_ID ? -1 : b.id === HOST_ID ? 1 : a.name.localeCompare(b.name)));

  const outLabels = Object.fromEntries(
    game.cast
      .filter((c) => c.status !== "in")
      .map((c) => [c.playerId, (c.outRoundId && roundTitles.get(c.outRoundId)) || (c.outAt ? formatDateTime(c.outAt) : "")]),
  );

  return (
    <div className="shell">
      <TopBar />
      <GameHeader
        name={game.name}
        startedAt={formatDateTime(game.createdAt)}
        status={game.status}
        winner={game.winner}
        castSize={game.cast.length}
        stats={gameStats(game)}
        nextName={gameNumber ? `Game ${gameNumber + 1}` : "New game"}
        nextLabel={game.status === "active" ? nextLabel : undefined}
      />

      <TodoPanel todos={todos} />

      <div className="grid">
        <div className="side">
          {slackError ? (
            <div className="panel">
              <h2 className="panel-title">Couldn&apos;t load Slack members</h2>
              <div className="error" style={{ marginTop: 12 }}>{slackError}</div>
              <p className="panel-sub">Check SLACK_BOT_TOKEN and that the app has the users:read scope.</p>
            </div>
          ) : null}
          <CastPanel
            cast={game.cast}
            addable={directory.filter((p) => !castIds.has(p.id))}
            ended={game.status === "ended"}
            outLabels={outLabels}
          />
        </div>

        <div className="side">
          {game.status === "active" && !slackError && (
            <EndgamePanel
              current={eg && !eg.cancelledAt && eg.gameId === game.id ? { id: eg.id, stage: eg.stage, round: eg.round, players: eg.players.length, controller: everyone.find((p) => p.id === eg.controllerId)?.name ?? "The host", test: !!eg.test, finished: isFinished(eg), needsEnding: needsEnding(eg) } : null}
              candidates={game.cast.filter((c) => c.status === "in" && !notPlaying.has(c.playerId)).map((c) => ({ id: c.playerId, name: c.name })).sort((a, b) => a.name.localeCompare(b.name))}
              controllers={controllers.map((p) => ({ id: p.id, name: p.name }))}
              defaultController={controllers[0]?.id}
            />
          )}

          <SchedulePanel summary={schedule} plannedStart={game.plannedStart} today={today} ended={game.status === "ended"} setUp={setUp} />

          <section className="panel">
            <div className="reveal-head">
              <h2 className="panel-title">Rounds</h2>
              <div className="actions">
                <Link className="btn ghost small" href="/history">📊 Who voted for whom</Link>
                {game.status === "active" && <Link className="btn ghost small" href="/rounds/new">+ Call a vote</Link>}
              </div>
            </div>
            <p className="panel-sub">This game, most recent first.</p>
            <div className="rounds">
              {!thisGame.length && <div className="empty">No rounds in this game yet.</div>}
              {thisGame.map((r) => (
                <RoundCard key={r.id} round={r} votes={voteCounts.get(r.id) ?? 0} now={now} />
              ))}
            </div>
            {earlier.length > 0 && (
              <details className="earlier">
                <summary>Earlier rounds ({earlier.length})</summary>
                <div className="rounds">
                  {earlier.map((r) => (
                    <RoundCard key={r.id} round={r} votes={voteCounts.get(r.id) ?? 0} now={now} />
                  ))}
                </div>
              </details>
            )}
          </section>

          <Timeline events={game.events} />

          {!slackError && (
            <NotPlayingPanel hidden={everyone.filter((p) => notPlaying.has(p.id))} others={directory} />
          )}
        </div>
      </div>
    </div>
  );
}
