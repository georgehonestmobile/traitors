import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, relative } from "@/lib/format";
import { getPaperVotes, getRsvps } from "@/lib/meeting";
import { getReveal, getRevealDefaults, paperSettled, toView } from "@/lib/reveal";
import { getRevotes, revoteSettled } from "@/lib/revote";
import { tidyOpenRounds } from "@/lib/departure";
import { getCurrentGame, getNotPlaying } from "@/lib/game";
import { roundStatus } from "@/lib/rounds";
import { listChannels, type Channel } from "@/lib/slack";
import { getStore, inOffice, joinLocksAt } from "@/lib/store";
import { AttendanceSelect } from "@/components/AttendanceSelect";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DeleteRoundButton } from "@/components/DeleteRoundButton";
import { MeetingPanel } from "@/components/MeetingPanel";
import { PaperVoteSelect } from "@/components/PaperVoteSelect";
import { Avatar } from "@/components/Avatar";
import { RevealPanel } from "@/components/RevealPanel";
import { TestVotePanel } from "@/components/TestVotePanel";
import { RoundActions } from "@/components/RoundActions";
import { StatusPill } from "@/components/StatusPill";
import { TopBar } from "@/components/TopBar";

export const dynamic = "force-dynamic";

export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const store = getStore();
  let round = await store.getRound(id);
  if (!round) notFound();
  // Anyone who has left the game (removed, out, or marked as not playing) is taken out of this round.
  if (round.gameId && !round.cancelledAt) {
    const game = await getCurrentGame();
    if (game.id === round.gameId) {
      const tidied = await tidyOpenRounds(game, [round], await getNotPlaying([])).catch((e) => {
        console.error(e);
        return false;
      });
      if (tidied) round = (await store.getRound(id)) ?? round;
    }
  }

  const votes = await store.getVotes(id);
  const votedAt = new Map(votes.map((v) => [v.voterId, v.at]));
  const now = Date.now();
  const status = roundStatus(round, now);
  let channels: Channel[] = [];
  let channelsError: string | null = null;
  try {
    channels = await listChannels();
  } catch (e) {
    channelsError = e instanceof Error ? e.message : String(e);
  }
  const [reveal, revealDefaults] = await Promise.all([getReveal(id), getRevealDefaults()]);

  const pct = Math.round((votes.length / round.players.length) * 100);

  // Meeting banishments: RSVPs, advance votes and the in-meeting vote.
  const m = round.format === "meeting" ? round.meeting : undefined;
  // Remote rounds can have an RSVP too: votes before voting opened were cast in advance.
  const remoteRsvp = !m ? round.rsvp : undefined;
  const rsvps = m || remoteRsvp ? await getRsvps(id) : {};
  const requestedAt = m?.requestedAt ? Date.parse(m.requestedAt) : remoteRsvp ? Date.parse(round.opensAt) : Infinity;
  const isAdvance = (at: string) => Date.parse(at) < requestedAt;
  const advanceVotes = votes.filter((v) => isAdvance(v.at)).length;
  const paperVotes = votes.filter((v) => v.via === "paper");
  // Advance votes the host entered for someone who couldn't vote in Slack.
  const hostVotes: Record<string, string> = Object.fromEntries(votes.filter((v) => v.via === "host").map((v) => [v.voterId, v.targetId]));
  const officeIds = round.players.filter((pl) => inOffice(m, rsvps[pl.id])).map((pl) => pl.id);
  // Office paper votes, entered here as each paper is revealed (by whoever is helping the host).
  const paper = m?.requestedAt ? await getPaperVotes(id) : {};
  const paperEntries = Object.fromEntries(Object.entries(paper).map(([k, e]) => [k, e.targetId]));
  const slackVoted = new Set(votes.filter((v) => v.via !== "paper").map((v) => v.voterId));
  /** Who can have a paper vote entered: in the script's order once it has started, else the office (or anyone who hasn't voted). */
  const canPaper = (pid: string) =>
    !!m?.requestedAt && !slackVoted.has(pid) && (reveal?.paperIds ? reveal.paperIds.includes(pid) : !reveal && ((!m.virtual && officeIds.includes(pid)) || pid in paper || status === "closed"));
  const paperLocked = !!reveal && paperSettled(reveal);
  // A tied face-to-face meeting: office re-voters' paper tiebreak votes, entered here too.
  const rv = reveal?.revote;
  const revotes = rv ? await getRevotes(id, reveal!.runId) : {};
  const revoteLocked = !!reveal && revoteSettled(reveal);
  const canRevote = (pid: string) =>
    !!rv?.requestedAt && rv.voterIds.includes(pid) && revotes[pid]?.via !== "slack" && (rv.paperIds.includes(pid) || !!rv.ballots?.[pid]?.error || pid in revotes);
  const tiedOptions = rv ? round.players.filter((pl) => rv.tiedIds.includes(pl.id)).map((pl) => ({ id: pl.id, name: pl.name })) : [];
  const playerOptions = round.players.map((pl) => ({ id: pl.id, name: pl.name }));
  const voting = !!m?.requestedAt && !m.finishedAt;
  const closedAt = round.closedEarlyAt && Date.parse(round.closedEarlyAt) < Date.parse(round.closesAt) ? round.closedEarlyAt : round.closesAt;

  return (
    <div className="shell">
      {(status === "open" || status === "scheduled" || voting) && <AutoRefresh seconds={voting ? 2 : 5} />}
      {/* Meeting reveals may be run by two people at once: keep both screens up to date. */}
      {!voting && ((m && status === "closed" && !reveal) || (reveal?.mode === "in-person" && reveal.status !== "done")) && <AutoRefresh seconds={2} />}
      <TopBar />
      <Link href="/" className="back">← All rounds</Link>

      <div className="detail-head">
        <div>
          <h1>{round.test && <span className="test-tag big">Test</span>}{round.title}</h1>
          <div className="facts">
            <span><StatusPill status={status} /></span>
            {m ? (
              <span>🗣️ Meeting <b>{formatDateTime(m.at)}</b>{Date.parse(m.at) > now && ` (${relative(m.at, now)})`}</span>
            ) : (
              <>
                {remoteRsvp && (
                  <span>
                    📅 RSVPs {now < Date.parse(remoteRsvp.closesAt) ? "by" : "closed"} <b>{formatDateTime(remoteRsvp.closesAt)}</b>
                    {" "}({Object.values(rsvps).filter((r) => r.answer === "yes").length} voting then, {Object.values(rsvps).filter((r) => r.answer === "no").length} in advance, {round.players.filter((pl) => !rsvps[pl.id]).length} no reply)
                  </span>
                )}
                <span>Opens <b>{formatDateTime(round.opensAt)}</b>{status === "scheduled" && ` (${relative(round.opensAt, now)})`}</span>
                <span>
                  {status === "closed" ? "Closed" : "Closes"} <b>{formatDateTime(status === "closed" ? closedAt : round.closesAt)}</b>
                  {status === "open" && ` (${relative(round.closesAt, now)})`}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="actions">
          <RoundActions id={round.id} status={status} canClose={!m} />
          <DeleteRoundButton id={round.id} title={round.title} active={!round.test && (status === "open" || status === "scheduled")} redirectHome />
        </div>
      </div>

      <div className="grid">
        <section className="panel">
          <h2 className="panel-title">Players</h2>
          <p className="panel-sub">Each player can vote once, for any player on this list (including themselves).</p>
          <table className="players-table">
            <thead>
              <tr><th>Player</th>{m || remoteRsvp ? <th>RSVP</th> : <th>Slack DM</th>}<th>Vote</th></tr>
            </thead>
            <tbody>
              {round.players.map((p) => {
                const d = round.delivery[p.id];
                const at = votedAt.get(p.id);
                return (
                  <tr key={p.id}>
                    <td><span className="who"><Avatar player={p} />{p.name}</span></td>
                    {m ? (
                      <td>
                        {(() => {
                          const r = rsvps[p.id];
                          if (round.test) return <span className="muted">Test</span>;
                          const label =
                            r?.answer === "yes" ? (m.virtual ? "✅ Coming" : "✅ Coming, how?")
                            : r?.answer === "no" ? "❌ Can't come"
                            : d?.error ? "DM failed"
                            : status === "scheduled" ? "Not sent yet" : "No reply";
                          // Until votes are requested, the host can say how someone is joining.
                          if (!m.virtual && !m.requestedAt && status === "open" && !votedAt.has(p.id)) {
                            return <AttendanceSelect roundId={round.id} playerId={p.id} join={r?.answer === "yes" ? r.join : undefined} label={label} />;
                          }
                          return inOffice(m, r) ? <span className="okc">🏢 In the office</span>
                            : !m.virtual && r?.answer === "yes" && r.join === "dial-in" ? <span className="okc">💻 Dialling in</span>
                            : r?.answer === "yes" ? <span className="okc">✅ Coming</span>
                            : r?.answer === "no" ? <span className="muted">❌ Can&apos;t come</span>
                            : d?.error ? <span className="errc" title={d.error}>DM failed</span>
                            : <span className="faint">{label}</span>;
                        })()}
                      </td>
                    ) : (
                    <td>
                      {remoteRsvp && !round.test ? (
                        rsvps[p.id]?.answer === "yes" ? <span className="okc">✅ Voting then</span>
                          : rsvps[p.id]?.answer === "no" ? <span className="okc">📅 Voting in advance</span>
                          : d?.error ? <span className="errc" title={d.error}>DM failed</span>
                          : <span className="faint">No reply</span>
                      ) : round.test ? <span className="muted">Test, not sent</span>
                        : d?.error ? <span className="errc" title={d.error}>Failed: {d.error.replace(/^Slack /, "")}</span>
                        : d?.ts ? <span className="muted">Sent</span>
                        : d?.scheduledId ? <span className="muted">{status === "scheduled" ? "Scheduled" : "Sent"}</span>
                        : <span className="muted">—</span>}
                    </td>
                    )}
                    <td>
                      {canPaper(p.id) ? (
                        paperLocked ? (
                          <span className="okc">📝 {p.id in paper ? (paper[p.id].targetId ? round.players.find((x) => x.id === paper[p.id].targetId)?.name : "Blank") : "—"}</span>
                        ) : (
                          <PaperVoteSelect roundId={round.id} voterId={p.id} targetId={p.id in paper ? paper[p.id].targetId : undefined} players={playerOptions} />
                        )
                      ) : m && !m.requestedAt && status === "open" && !round.test && (!at || hostVotes[p.id] !== undefined) ? (
                        <PaperVoteSelect kind="advance" roundId={round.id} voterId={p.id} targetId={hostVotes[p.id]} players={playerOptions} />
                      ) : at ? <span className="okc">✓ Voted <span className="muted">{(m || remoteRsvp) && isAdvance(at) ? "in advance" : formatDateTime(at).split(", ").pop()}</span></span>
                        : <span className="muted">{status === "open" ? "Waiting…" : status === "scheduled" ? "—" : "Didn't vote"}</span>}
                      {canRevote(p.id) && (
                        <div className="revote-cell">
                          {revoteLocked ? (
                            <span className="okc">⚖️ Tiebreak: {revotes[p.id] ? (revotes[p.id].targetId ? round.players.find((x) => x.id === revotes[p.id].targetId)?.name : "Blank") : "—"}</span>
                          ) : (
                            <>
                            <span className="muted">⚖️ Tiebreak </span>
                            <PaperVoteSelect
                              kind="tiebreak"
                              roundId={round.id}
                              voterId={p.id}
                              targetId={p.id in revotes ? revotes[p.id].targetId : undefined}
                              players={tiedOptions}
                            />
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <div className="side">
          {m && (
            <MeetingPanel
              roundId={round.id}
              status={status}
              meetingLabel={formatDateTime(m.at)}
              rsvpOpensLabel={formatDateTime(m.rsvpOpensAt)}
              rsvpClosesLabel={formatDateTime(m.rsvpClosesAt)}
              rsvpOpen={!m.requestedAt && now >= Date.parse(m.rsvpOpensAt) && now < Date.parse(m.rsvpClosesAt)}
              rsvpClosed={now >= Date.parse(m.rsvpClosesAt)}
              counts={{
                office: officeIds.length,
                dialIn: round.players.filter((pl) => rsvps[pl.id]?.answer === "yes" && (m.virtual || rsvps[pl.id].join === "dial-in")).length,
                undecided: m.virtual ? 0 : round.players.filter((pl) => rsvps[pl.id]?.answer === "yes" && !rsvps[pl.id].join).length,
                cantCome: round.players.filter((pl) => rsvps[pl.id]?.answer === "no").length,
                advanceVotes,
                noReply: round.players.filter((pl) => !rsvps[pl.id]).length,
                players: round.players.length,
              }}
              requestedAt={m.requestedAt}
              votingClosesAt={m.votingClosesAt}
              finished={!!m.finishedAt || (status === "closed" && !voting)}
              votesIn={votes.length}
              slackVotes={votes.length - advanceVotes - paperVotes.length}
              paperVotes={paperVotes.length}
              joinLocksLabel={formatDateTime(joinLocksAt(m))}
              joinLocked={now >= Date.parse(joinLocksAt(m))}
              joinAskedLabel={m.joinAskedAt ? formatDateTime(m.joinAskedAt) : undefined}
              virtual={!!m.virtual}
              test={!!round.test}
            />
          )}
          {round.test && status === "open" && !m?.requestedAt && (
            <TestVotePanel
              roundId={round.id}
              players={round.players}
              votedIds={votes.map((v) => v.voterId)}
            />
          )}
          <section className="panel">
            <h2 className="panel-title">Turnout</h2>
            <div className="stat"><span className="big">{votes.length}</span><span className="muted">of {round.players.length} have voted</span></div>
            <div className="progress"><span style={{ width: `${pct}%` }} /></div>
          </section>
          <RevealPanel
            roundId={round.id}
            roundStatus={status}
            votesCast={votes.length}
            channels={channels}
            channelsError={channelsError}
            defaults={m ? { ...revealDefaults, mode: "in-person" } : revealDefaults}
            initialView={toView(reveal, round, paperEntries, revotes)}
          />
        </div>
      </div>
    </div>
  );
}
