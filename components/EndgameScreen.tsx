"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Choice, ScreenView, SplitChoice } from "@/lib/endgame";
import { AnnualLeaveStars } from "./AnnualLeaveStars";
import { FinaleScene } from "./FinaleScene";
import { SmokeLayer } from "./Smoke";

/**
 * The end-game screen, for a monitor. Everything is driven from Slack: this page only polls and
 * plays the reveal (one square at a time, with smoke) as the host moves it on.
 */

type Decision = Choice | SplitChoice | "none";

/** Smoke colours from the Honest palette: lime for end (and split), deep brand reds (with dark smoke) for banish (and steal). */
const LIME_SMOKE = ["#ADF5B4", "#8AC490", "#68936C", "#CEF9D2", "#233124"];
const RED_SMOKE = ["#B91C1C", "#7F1D1D", "#991B1B", "#D23C3C", "#2A0B0B", "#B91C1C"];
const SMOKE: Record<Decision, string[]> = {
  end: LIME_SMOKE,
  split: LIME_SMOKE,
  banish: RED_SMOKE,
  steal: RED_SMOKE,
  none: ["#767F7C", "#485451", "#A3A9A8"],
};
const STAMP: Record<Decision, string> = { end: "End", banish: "Banish", split: "Split", steal: "Steal", none: "No vote" };
/** Square colours: steal looks like banish, split like end. */
const LOOK: Record<Decision, string> = { end: "end", split: "end split", banish: "banish", steal: "banish steal", none: "none" };
const FINALE_SMOKE = ["#ADF5B4", "#CEF9D2", "#68936C", "#1A2925", "#8AC490"];
const WORD: Record<Decision, string> = { end: "End the game", banish: "Banish", split: "Split", steal: "Steal", none: "No vote" };
const LOOK_WORD: Record<Decision, string> = { end: "end", split: "end", banish: "banish", steal: "banish", none: "none" };
const days = (n: number) => `${Number(n.toFixed(2))} day${n === 1 ? "" : "s"}`;
const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
// Each reveal: the square is spotlit, smoke builds, then the choice shows (about 4s before it's revealed).
const SUSPENSE_MS = 1800;
const PEAK_MS = 2200;
const HOLD_MS = 3600;

/** Confetti for the finale, in Honest colours. Fixed at load so it doesn't reshuffle on every render. */
const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: (i * 37.3) % 100,
  delay: ((i * 0.53) % 4).toFixed(2),
  duration: (3.2 + ((i * 0.71) % 2.6)).toFixed(2),
  color: ["#ADF5B4", "#F2F4F6", "#C6CFFF", "#8AC490", "#DEFBE1"][i % 5],
  wide: i % 3 === 0,
}));

const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

export function EndgameScreen({ id }: { id: string }) {
  const [view, setView] = useState<ScreenView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, Decision>>({});
  const [focus, setFocus] = useState<string | null>(null);
  const [word, setWord] = useState<{ text: string; kind: Decision } | null>(null);
  const [finale, setFinale] = useState(false);
  const [idle, setIdle] = useState(false);

  const smokeRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement>(null);
  const smoke = useRef<SmokeLayer | null>(null);
  const squares = useRef<Record<string, HTMLDivElement | null>>({});
  const queue = useRef<{ id: string; decision: Decision }[]>([]);
  const busy = useRef(false);
  const seen = useRef<{ key: string; ids: Set<string> } | null>(null);
  const finalePlayed = useRef(false);

  // Smoke layers.
  useEffect(() => {
    if (!smokeRef.current || !fogRef.current) return;
    smoke.current = new SmokeLayer(smokeRef.current);
    const fog = new SmokeLayer(fogRef.current);
    fog.fog("#A3A9A8");
    const onResize = () => {
      smoke.current?.resize();
      fog.resize();
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      smoke.current?.stop();
      fog.stop();
    };
  }, []);

  // Hide the cursor when the mouse is still.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 2500);
    };
    wake();
    window.addEventListener("mousemove", wake);
    return () => {
      window.removeEventListener("mousemove", wake);
      clearTimeout(t);
    };
  }, []);

  const playNext = useCallback(() => {
    if (busy.current) return;
    const item = queue.current.shift();
    if (!item) return;
    busy.current = true;
    setFocus(item.id);
    setTimeout(() => {
      const el = squares.current[item.id];
      const r = el?.getBoundingClientRect();
      const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
      const y = r ? r.top + r.height / 2 : window.innerHeight / 2;
      smoke.current?.burst(x, y, SMOKE[item.decision], { duration: 2000, count: item.decision === "none" ? 140 : 340 });
      setTimeout(() => {
        setShown((s) => ({ ...s, [item.id]: item.decision }));
        setWord({ text: WORD[item.decision], kind: LOOK_WORD[item.decision] as Decision });
      }, PEAK_MS);
      setTimeout(() => {
        setWord(null);
        setFocus(null);
        busy.current = false;
        playNext();
      }, PEAK_MS + HOLD_MS);
    }, SUSPENSE_MS);
  }, []);

  // Take in a new view: queue any newly revealed squares.
  const take = useCallback(
    (v: ScreenView) => {
      setView(v);
      const first = !seen.current;
      const roundKey = `${v.round}-${v.phase}`;
      if (v.stage !== "ended") setFinale(false);
      if (first || seen.current!.key !== roundKey) {
        // First load (or a new round, or steal or split): show what's already revealed without replaying it.
        const now: Record<string, Decision> = {};
        if (first) for (const s of v.squares) if (s.decision) now[s.id] = s.decision;
        setShown(now);
        queue.current = [];
        seen.current = { key: roundKey, ids: new Set(Object.keys(now)) };
        if (first && v.stage === "ended") {
          finalePlayed.current = true;
          setFinale(true);
        }
      }
      for (const s of v.squares) {
        if (s.decision && !seen.current!.ids.has(s.id)) {
          seen.current!.ids.add(s.id);
          if (v.stage === "revealing" || v.stage === "stealReveal") queue.current.push({ id: s.id, decision: s.decision });
          else setShown((x) => ({ ...x, [s.id]: s.decision! }));
        }
      }
      playNext();
    },
    [playNext],
  );

  // Poll.
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/endgame/${id}`, { cache: "no-store" });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
        if (!stop) {
          take(await res.json());
          setError(null);
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
      if (!stop) setTimeout(tick, 1000);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [id, take]);

  // The end: gold smoke once every square has been shown.
  const revealDone = !!view && view.squares.every((s) => !s.decision || shown[s.id]) && !focus;
  useEffect(() => {
    if (view?.stage !== "ended" || !revealDone || finalePlayed.current) return;
    finalePlayed.current = true;
    const t1 = setTimeout(() => {
      smoke.current?.burst(window.innerWidth / 2, window.innerHeight * 0.55, FINALE_SMOKE, {
        duration: 2600,
        count: 420,
        speed: 1.3,
        life: 6500,
      });
    }, 500);
    const t2 = setTimeout(() => setFinale(true), 2100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [view?.stage, revealDone]);

  // Full screen: the button, F, or a double-click anywhere. (Safari on iPad needs the webkit names.)
  const [isFull, setIsFull] = useState(false);
  const fullscreen = () => {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.());
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else el.webkitRequestFullscreen?.();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "f" || e.key === "F") fullscreen();
    };
    const onChange = () => {
      const d = document as Document & { webkitFullscreenElement?: Element };
      setIsFull(!!(d.fullscreenElement || d.webkitFullscreenElement));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("dblclick", fullscreen);
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("dblclick", fullscreen);
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  const sq = view?.squares ?? [];
  const cols = sq.length > 6 ? 4 : 3;
  const rows = Math.max(2, Math.ceil(sq.length / cols));
  const slots = cols * rows;
  const allShown = sq.length > 0 && sq.every((s) => shown[s.id]);

  let caption = "";
  let sub = "";
  if (view) {
    const counted = `${view.votedCount} of ${view.total} have decided`;
    switch (view.stage) {
      case "lobby":
        caption = view.round === 1 ? "The final players" : `Round ${view.round}`;
        sub = "Will you end the game… or banish once more?";
        break;
      case "deciding":
        caption = "End the game… or banish once more?";
        sub = view.votedCount < view.total ? counted : "Everyone has decided";
        break;
      case "revealing":
        caption = "End the game… or banish once more?";
        if (allShown && !focus && view.verdict) {
          caption = view.verdict === "end" ? "Unanimous" : "The game goes on";
          sub = view.verdict === "end" ? "Every player has chosen to end the game." : "Someone must be banished.";
        }
        break;
      case "banishing":
        caption = view.attempt > 1 ? "A tie. Vote again." : "Who will be banished?";
        sub = `${view.votedCount} of ${view.total} have voted`;
        break;
      case "banished":
        caption = "The Round Table has spoken";
        break;
      case "ended":
        caption = "The game is over";
        break;
      case "stealing":
        caption = "Steal… or split?";
        sub = `${days(view.pot)} of annual leave · ${view.votedCount < view.total ? counted : "Everyone has decided"}`;
        break;
      case "stealReveal":
      case "paid":
        caption = "Steal… or split?";
        sub = `${days(view.pot)} of annual leave`;
        if (view.split && (view.stage === "paid" || (allShown && !focus))) {
          const r = view.split;
          if (r.allStole) [caption, sub] = ["Everyone stole", "Nobody wins any annual leave"];
          else if (!r.winners.length) [caption, sub] = ["Nobody wins", "No annual leave this time"];
          else if (r.stealers === 1) [caption, sub] = [`${r.winners[0]} steals it all`, `${days(r.each)} of annual leave`];
          else if (r.stealers) [caption, sub] = [`${and(r.winners)} stole`, `${days(r.each)} of annual leave each`];
          else [caption, sub] = ["Everyone split", `${days(r.each)} of annual leave each`];
        }
        break;
    }
  }

  return (
    <div className={`eg-stage${idle ? " idle" : ""}${focus ? " focusing" : ""}${finale ? " finale" : ""}`}>
      <canvas ref={fogRef} className="eg-fog" aria-hidden="true" />
      <div className="eg-vignette" aria-hidden="true" />

      {view?.stage === "holding" ? (
        <div className="eg-holding">
          <div className="eg-holding-kicker">
            <img src="/brand/honest-wordmark-lime.svg" alt="honest" className="eg-wordmark" />
            <span className="eg-kicker-sep" aria-hidden="true" />
            <span>The Traitors</span>
            {view.test && <span className="eg-test">Test</span>}
          </div>
          <h1 className="eg-holding-title">The end game</h1>
          <div className="eg-holding-sub">Starting soon</div>
          <div className="eg-holding-line" aria-hidden="true" />
          <div className="eg-holding-count">{view.total} finalists · one last decision</div>
        </div>
      ) : (
        <>
      <header className="eg-head">
        <div className="eg-kicker">
          <img src="/brand/honest-wordmark-lime.svg" alt="honest" className="eg-wordmark" />
          <span className="eg-kicker-sep" aria-hidden="true" />
          <span>{view?.phase === "steal" ? "Steal or split" : `The end game${view && view.stage !== "ended" ? ` · Round ${view.round}` : ""}`}</span>
          {view?.test && <span className="eg-test">Test</span>}
        </div>
        <h1 className="eg-caption" key={`c-${caption}`}>{caption || " "}</h1>
        <div className="eg-sub" key={`s-${sub}`}>{sub || " "}</div>
      </header>

      <main className="eg-grid" style={{ "--cols": cols, "--rows": rows } as React.CSSProperties} key={`${view?.round}-${view?.phase}`}>
        {Array.from({ length: slots }, (_, i) => {
          const s = sq[i];
          if (!s) return <div key={`empty-${i}`} className="eg-square empty" />;
          const d = shown[s.id];
          const voting = view?.stage === "deciding" || view?.stage === "banishing" || view?.stage === "stealing";
          return (
            <div
              key={s.id}
              ref={(el) => {
                squares.current[s.id] = el;
              }}
              className={`eg-square${d ? ` ${LOOK[d]}` : ""}${s.days ? " winner" : ""}${focus === s.id ? " focus" : ""}${voting && s.voted ? " voted" : ""}`}
              style={{ animationDelay: `${i * 90}ms` }}
            >
              {s.photo ? <img src={s.photo} alt="" className="eg-photo" /> : <div className="eg-initials">{initials(s.name)}</div>}
              <div className="eg-tint" />
              <span className="eg-num">{i + 1}</span>
              {voting && s.voted && <span className="eg-seal" title="Voted">✓</span>}
              {d && <span className="eg-stamp">{STAMP[d]}</span>}
              {s.days !== undefined && (
                <span className={`eg-days${s.days ? "" : " zero"}`} style={{ animationDelay: `${600 + i * 250}ms` }}>
                  {s.days ? `+${days(s.days)}` : "0 days"}
                  <small>annual leave</small>
                </span>
              )}
              <div className="eg-name">{s.name}</div>
            </div>
          );
        })}
      </main>
        </>
      )}

      <canvas ref={smokeRef} className="eg-smoke" aria-hidden="true" />
      {word && (
        <div className={`eg-word ${word.kind}`} key={word.text + focus}>
          {word.text}
        </div>
      )}
      {finale && (
        <div className="eg-finale">
          <div className="eg-confetti" aria-hidden="true">
            {CONFETTI.map((c, i) => (
              <i
                key={i}
                className={c.wide ? "wide" : ""}
                style={{ left: `${c.left}%`, background: c.color, animationDelay: `${(5.5 + Number(c.delay)).toFixed(2)}s`, animationDuration: `${c.duration}s` }}
              />
            ))}
          </div>
          <FinaleScene />
          <div className="eg-finale-head">
            <img src="/brand/honest-wordmark-lime.svg" alt="honest" className="eg-wordmark" />
            <div className="eg-finale-title">The game is over</div>
            <div className="eg-finale-kicker">The end game</div>
          </div>
          {view?.ending === "sad" && <AnnualLeaveStars />}
        </div>
      )}
      {view?.stage === "paid" && view.split && view.split.winners.length > 0 && (
        <div className="eg-confetti eg-paid-confetti" aria-hidden="true">
          {CONFETTI.map((c, i) => (
            <i
              key={i}
              className={c.wide ? "wide" : ""}
              style={{ left: `${c.left}%`, background: c.color, animationDelay: `${(1.5 + Number(c.delay)).toFixed(2)}s`, animationDuration: `${c.duration}s` }}
            />
          ))}
        </div>
      )}

      {!isFull && (
        <button type="button" className="eg-full-btn" onClick={fullscreen}>
          ⛶ Full screen
        </button>
      )}
      <footer className="eg-foot">
        {error ? <span className="eg-error">⚠ {error}</span> : <span>Controlled from Slack</span>}
        <button type="button" onClick={fullscreen}>{isFull ? "Exit full screen (F)" : "⛶ Full screen (F, or double-click)"}</button>
      </footer>
    </div>
  );
}
