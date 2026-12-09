"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Person = { id: string; name: string };

const STAGE: Record<string, string> = {
  holding: "Holding page: waiting to show the finalists",
  lobby: "Ready: the players are on screen",
  deciding: "Players are deciding: end or banish",
  revealing: "Revealing the squares",
  banishing: "Banishment vote",
  banished: "Someone has been banished",
  ended: "The game is over",
  stealing: "Sad ending: players are choosing steal or split",
  stealReveal: "Revealing steal or split",
  paid: "Finished: the annual leave is shared out",
};

async function endgameAction(body: Record<string, unknown>) {
  const res = await fetch("/api/endgame", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

/**
 * Start the end game: pick the finalists and who runs it from Slack. After that it's all Slack and the
 * screen, with a backup "Next" here.
 */
export function EndgamePanel({
  current,
  candidates,
  controllers,
  defaultController,
}: {
  current: { id: string; stage: string; round: number; players: number; controller: string; test?: boolean; finished: boolean; needsEnding: boolean } | null;
  /** Players still in the game, ticked to start with. */
  candidates: Person[];
  /** Who can run it (not playing): the host first. */
  controllers: Person[];
  defaultController?: string;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(candidates.map((p) => p.id));
  const [controller, setController] = useState(defaultController ?? controllers[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  // On to start with, so nobody gets a real ballot by accident.
  const [test, setTest] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function run(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      const data = await endgameAction(body);
      if (body.action === "start" && data.id) window.open(`/endgame/${data.id}`, "_blank");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" id="endgame">
      <h2 className="panel-title">🔥 The end game</h2>
      {current && !current.finished ? (
        <>
          <p className="panel-sub">
            {current.test && <strong>🧪 Test run. </strong>}
            Round {current.round} · {current.players} players · {STAGE[current.stage] ?? current.stage}. {current.controller} runs it from the
            controls in their Slack DMs.
          </p>
          {error && <div className="error">{error}</div>}
          <div className="actions">
            <a className="btn primary small" href={`/endgame/${current.id}`} target="_blank" rel="noreferrer">🖥️ Open the screen</a>
            {current.needsEnding ? (
              <>
                <button type="button" className="btn ghost small" disabled={busy} onClick={() => run({ action: "next", id: current.id, ending: "happy" })}>
                  🎉 Happy ending (backup)
                </button>
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={busy}
                  onClick={() => run({ action: "next", id: current.id, ending: "sad" }, "Sad ending? After the finale, the Traitors left play steal or split for annual leave.")}
                >
                  😈 Sad ending (backup)
                </button>
              </>
            ) : (
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => run({ action: "next", id: current.id })}>
                Next ▶ (backup)
              </button>
            )}
            <button type="button" className="btn ghost small danger" disabled={busy} onClick={() => run({ action: "cancel", id: current.id }, "Stop the end game? Open ballots will close.")}>
              {current.test ? "Stop the test" : "Stop"}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="panel-sub">
            Put the screen on a monitor and run everything from Slack. Each round, the players choose to end the game or banish again, and
            the squares are revealed one by one. If anyone wants to banish, everyone votes, then the next round starts with the squares
            shuffled.
            {current?.finished && (
              <>
                {" "}
                <a href={`/endgame/${current.id}`} target="_blank" rel="noreferrer">Open the last end game</a>.
              </>
            )}
          </p>
          {error && <div className="error">{error}</div>}
          <div className="label" style={{ marginTop: 10 }}><span>Finalists ({picked.length})</span></div>
          <div className="chips">
            {candidates.map((p) => (
              <label key={p.id} className={`chip${picked.includes(p.id) ? " on" : ""}`}>
                <input
                  type="checkbox"
                  checked={picked.includes(p.id)}
                  onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((id) => id !== p.id)))}
                />
                {p.name}
              </label>
            ))}
          </div>
          <label className="label" style={{ marginTop: 12 }}>
            <span>Run it from Slack as</span>
            <select value={controller} onChange={(e) => setController(e.target.value)}>
              {controllers.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="eg-test-toggle">
            <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />
            <span>
              <strong>🧪 Test run</strong>: every player&apos;s ballot comes to {controllers.find((p) => p.id === controller)?.name ?? "you"} instead, so you
              can vote as each of them. Nobody else is messaged and nothing changes in the game.
            </span>
          </label>
          <div className="actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className={`btn small ${test ? "ghost" : "primary"}`}
              disabled={busy || picked.length < 2 || !controller}
              onClick={() =>
                run(
                  { action: "start", playerIds: picked, controllerId: controller, test },
                  test ? undefined : `Start the real end game? The screen opens on the holding page and nobody is messaged yet. The ${picked.length} finalists get their ballots when you send the vote from Slack, and banishments count.`,
                )
              }
            >
              {test ? "🧪 Start a test run" : "Start the end game for real"}
            </button>
          </div>
          <p className="hint">Opens the screen in a new tab, and sends the controls to {controllers.find((p) => p.id === controller)?.name ?? "them"} in Slack.</p>
        </>
      )}
    </section>
  );
}
