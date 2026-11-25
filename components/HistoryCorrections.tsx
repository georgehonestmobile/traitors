"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Props = {
  rounds: { id: string; label: string }[];
  people: { id: string; name: string }[];
  corrections: { round: number; roundId: string; voterId: string; voter: string; target: string | null }[];
};

/** The host corrects a vote in the table, e.g. one a player told them about. The result is unchanged. */
export function HistoryCorrections({ rounds, people, corrections }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [roundId, setRoundId] = useState(rounds[0]?.id ?? "");
  const [voterId, setVoterId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setVoterId("");
      setTargetId("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!rounds.length) return null;
  return (
    <div className="vh-fix">
      <button type="button" className="vh-back" onClick={() => setOpen(!open)}>
        ✏️ Correct a vote{corrections.length ? ` (${corrections.length})` : ""}
      </button>
      {open && (
        <div className="vh-fix-body">
          <p className="vh-hint">Changes this table only. The round&apos;s result and banishment stay as they were.</p>
          <div className="vh-fix-row">
            <select value={roundId} onChange={(e) => setRoundId(e.target.value)} aria-label="Round">
              {rounds.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
            <select value={voterId} onChange={(e) => setVoterId(e.target.value)} aria-label="Voter">
              <option value="" disabled>Who voted…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <span>voted for</span>
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)} aria-label="Their vote">
              <option value="" disabled>Choose…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="none">No vote</option>
            </select>
            <button
              type="button"
              className="btn small"
              disabled={busy || !roundId || !voterId || !targetId}
              onClick={() => save({ roundId, voterId, targetId: targetId === "none" ? null : targetId })}
            >
              Save
            </button>
          </div>
          {error && <p className="vh-error">{error}</p>}
          {corrections.length > 0 && (
            <ul className="vh-fix-list">
              {corrections.map((c) => (
                <li key={`${c.roundId}:${c.voterId}`}>
                  Round {c.round}: <b>{c.voter}</b> → {c.target ?? "No vote"}{" "}
                  <button type="button" className="vh-link" disabled={busy} onClick={() => save({ roundId: c.roundId, voterId: c.voterId, clear: true })}>
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
