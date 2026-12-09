import type { Choice, Endgame, EndgamePlayer, EndgameVote } from "./endgame";

/** Slack messages for the end game: players' ballots (pick, then "are you sure?") and the host's controls. */

type Message = { text: string; blocks: unknown[] };

/** Picking on a ballot. Slack needs every action_id in a block to differ, so buttons add a suffix ("eg_pick_end"). */
export const EG_PICK = "eg_pick";
export const isPick = (actionId: string) => actionId === EG_PICK || actionId.startsWith(`${EG_PICK}_`);
export const EG_LOCK = "eg_lock";
export const EG_BACK = "eg_back";
export const EG_NEXT = "eg_next";
export const EG_FORCE = "eg_force";
export const EG_LINK = "eg_link";

/**
 * Ballot block ids carry which end game and which vote: "eg:<id>:<d|b><round>-<attempt>". In a test, every
 * ballot goes to the host, so it also says who they're voting as: "...:<playerId>".
 */
export const egBlockId = (eg: Endgame, as?: EndgamePlayer) =>
  `eg:${eg.id}:${eg.stage === "deciding" ? "d" : "b"}${eg.round}-${eg.attempt}${as ? `:${as.id}` : ""}`;
export const refFromBlockId = (blockId: string) => (blockId.startsWith("eg:") ? blockId.slice(3) : null);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });
const context = (text: string) => ({ type: "context", elements: [{ type: "mrkdwn", text }] });
const header = (text: string) => ({ type: "header", text: { type: "plain_text", text, emoji: true } });
const button = (text: string, action_id: string, value: string, style?: "primary" | "danger") => ({
  type: "button",
  text: { type: "plain_text", text, emoji: true },
  action_id,
  value,
  ...(style ? { style } : {}),
});
/** In a test, a line at the top of each ballot saying who the host is voting as. */
const testBanner = (as?: EndgamePlayer) => (as ? [context(`🧪 *Test* · voting as *${esc(as.name)}*`)] : []);
const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/* ---------------- Players ---------------- */

export function decisionBallot(eg: Endgame, as?: EndgamePlayer): Message {
  return {
    text: as ? `🧪 Test: ${as.name}'s end-game vote` : "🔥 The end game: end the game, or banish again?",
    blocks: [
      ...testBanner(as),
      header(`🔥 The end game · Round ${eg.round}`),
      section(
        "Do you want to *end the game* now, or *banish* someone else first?\n\n" +
          "If everyone chooses to end it, the game is over. If anyone chooses to banish, everyone votes to banish someone.",
      ),
      {
        type: "actions",
        block_id: egBlockId(eg, as),
        elements: [button("🟢 End the game", `${EG_PICK}_end`, "end", "primary"), button("🔴 Banish again", `${EG_PICK}_banish`, "banish", "danger")],
      },
      context("You'll be asked to confirm before your choice is locked in."),
    ],
  };
}

export function confirmDecision(eg: Endgame, choice: Choice, as?: EndgamePlayer): Message {
  const what = choice === "end" ? "🟢 *END THE GAME*" : "🔴 *BANISH AGAIN*";
  return {
    text: `Are you sure? ${choice === "end" ? "End the game" : "Banish again"}`,
    blocks: [
      ...testBanner(as),
      header("Are you sure?"),
      section(`You've chosen to ${what}.\n\nOnce you lock it in, you can't change it.`),
      {
        type: "actions",
        block_id: egBlockId(eg, as),
        elements: [
          button(choice === "end" ? "🔒 Yes, end the game" : "🔒 Yes, banish again", EG_LOCK, choice, choice === "end" ? "primary" : "danger"),
          button("← Go back", EG_BACK, "back"),
        ],
      },
    ],
  };
}

export function banishBallot(eg: Endgame, options: EndgamePlayer[], as?: EndgamePlayer): Message {
  const tied = eg.tiedIds ? eg.players.filter((p) => eg.tiedIds!.includes(p.id)) : null;
  return {
    text: (as ? `🧪 Test: ${as.name}: ` : "") + (tied ? "⚖️ It's a tie: vote again" : "🗡️ Vote to banish"),
    blocks: [
      ...testBanner(as),
      header(tied ? "⚖️ It's a tie: vote again" : `🗡️ Vote to banish · Round ${eg.round}`),
      section(
        tied
          ? `It's a tie between ${and(tied.map((p) => `*${esc(p.name)}*`))}. Vote again, between them only. If it's still a tie, it's settled by a random draw.`
          : "Someone wanted to banish. Who do you want to banish?",
      ),
      {
        type: "actions",
        block_id: egBlockId(eg, as),
        elements: [
          {
            type: "static_select",
            action_id: EG_PICK,
            placeholder: { type: "plain_text", text: "Choose a player…" },
            options: options.map((p) => ({ text: { type: "plain_text", text: p.name.slice(0, 75) }, value: p.id })),
          },
        ],
      },
      context("You'll be asked to confirm before your vote is locked in."),
    ],
  };
}

export function confirmBanish(eg: Endgame, target: EndgamePlayer, as?: EndgamePlayer): Message {
  return {
    text: `Are you sure? Banish ${target.name}`,
    blocks: [
      ...testBanner(as),
      header("Are you sure?"),
      section(`You're voting to banish *${esc(target.name)}*.\n\nOnce you lock it in, you can't change it.`),
      {
        type: "actions",
        block_id: egBlockId(eg, as),
        elements: [button(`🔒 Yes, banish ${target.name}`.slice(0, 75), EG_LOCK, target.id, "danger"), button("← Go back", EG_BACK, "back")],
      },
    ],
  };
}

export function lockedIn(eg: Endgame, vote: EndgameVote, nameOf: (eg: Endgame, id: string) => string, as?: EndgamePlayer): Message {
  const what = vote.choice
    ? vote.choice === "end" ? "🟢 *End the game*" : "🔴 *Banish again*"
    : `🗡️ Banish *${esc(nameOf(eg, vote.targetId ?? ""))}*`;
  return {
    text: "🔒 Locked in. Watch the screen.",
    blocks: [...testBanner(as), section(`🔒 *Locked in:* ${what}\n\nWatch the screen.`)],
  };
}

export const closedBallot = (): Message => ({
  text: "This vote has closed.",
  blocks: [section("⌛ This vote has closed.")],
});

export const notInEndgame = (): Message => ({
  text: "You're not in the end game.",
  blocks: [section("You're not one of the players in the end game.")],
});

/* ---------------- The host ---------------- */

const label: Record<Choice | "none", string> = { end: "🟢 End", banish: "🔴 Banish", none: "⚪ No vote" };

/** The host's control panel: one message, updated as things happen. */
export function controlMessage(eg: Endgame, votes: Record<string, EndgameVote>): Message {
  const name = (id: string) => esc(eg.everyone.find((p) => p.id === id)?.name ?? "Someone");
  const screen = `${eg.baseUrl}/endgame/${eg.id}`;
  const blocks: unknown[] = [header(`${eg.test ? "🧪 TEST · " : ""}🎬 End game controls · Round ${eg.round}`)];
  if (eg.test) blocks.push(context("🧪 *Test run.* Every player's ballot comes to you here, and nothing changes in the real game."));
  const ref = `${eg.id}:${eg.step}`;
  const nextBtn = (text: string) => button(text, EG_NEXT, ref, "primary");
  const actions: unknown[] = [];
  const waiting = eg.players.filter((p) => !(p.id in votes));
  const progress = () =>
    `*${eg.players.length - waiting.length} of ${eg.players.length}* locked in.` +
    (waiting.length ? `\nStill to vote: ${waiting.map((p) => esc(p.name)).join(", ")}` : "\nEveryone has voted.");
  const forceBtn = () => ({
    ...button("Continue without them", EG_FORCE, ref),
    confirm: {
      title: { type: "plain_text", text: "Continue without them?" },
      text: { type: "mrkdwn", text: "Anyone who hasn't voted won't be counted." },
      confirm: { type: "plain_text", text: "Continue" },
      deny: { type: "plain_text", text: "Wait" },
    },
  });

  // Any ballot Slack wouldn't take.
  const failed = eg.stage === "deciding" || eg.stage === "banishing" ? eg.players.filter((p) => eg.ballots[p.id]?.error) : [];
  if (failed.length) {
    blocks.push(
      section(`⚠️ *Couldn't send a ballot to ${and(failed.map((p) => esc(p.name)))}.*\n${esc(eg.ballots[failed[0].id].error ?? "")}`),
    );
  }

  switch (eg.stage) {
    case "lobby":
      blocks.push(section(`The screen is showing the ${eg.players.length} players. When you're ready, send everyone the end-game vote.`));
      actions.push(nextBtn("▶ Send the end-game vote"));
      break;
    case "deciding":
      blocks.push(section(`*End the game, or banish again?*\n${progress()}`));
      if (!waiting.length) actions.push(nextBtn("▶ Start the reveal"));
      else actions.push(forceBtn());
      break;
    case "revealing": {
      const lines = eg.order.map((id, i) =>
        i < eg.revealed ? `${i + 1}. ${name(id)}: ${label[eg.decisions?.[id] ?? "none"]}` : `${i + 1}. ${name(id)}`,
      );
      blocks.push(section(`*The reveal*\n${lines.join("\n")}`));
      if (eg.revealed < eg.order.length) {
        actions.push(nextBtn(`▶ Reveal square ${eg.revealed + 1}: ${eg.everyone.find((p) => p.id === eg.order[eg.revealed])?.name ?? ""}`.slice(0, 75)));
      } else {
        const banish = Object.values(eg.decisions ?? {}).some((d) => d === "banish");
        blocks.push(section(banish ? "At least one player wants to banish." : "*Everyone chose to end the game.*"));
        actions.push(nextBtn(banish ? "▶ Send the banishment vote" : "▶ End the game"));
      }
      break;
    }
    case "banishing":
      blocks.push(section(`*${eg.tiedIds ? `Tiebreak re-vote: ${and(eg.tiedIds.map(name))}` : "Banishment vote"}*\n${progress()}`));
      if (!waiting.length) actions.push(nextBtn("▶ Count the votes"));
      else actions.push(forceBtn());
      break;
    case "banished": {
      const r = eg.result!;
      const tally = Object.entries(r.votes)
        .sort((a, b) => b[1] - a[1])
        .map(([id, n]) => `${name(id)} ${n}`)
        .join(" · ");
      blocks.push(
        section(
          `🗡️ *${name(r.id)}* is banished.\n${tally ? `Votes: ${tally}` : "No votes were cast."}` +
            (r.drawnFrom ? `\nStill tied after the re-vote, so it was a random draw between ${and(r.drawnFrom.map(name))}.` : ""),
        ),
      );
      const left = eg.players.length - 1;
      actions.push(nextBtn(left >= 2 ? `▶ Start round ${eg.round + 1} (${left} players)` : "▶ End the game"));
      break;
    }
    case "ended":
      blocks.push(section("🏁 *The game is over.* The screen shows the end."));
      break;
  }

  actions.push({ type: "button", text: { type: "plain_text", text: "🖥️ Open the screen", emoji: true }, action_id: EG_LINK, url: screen });
  blocks.push({ type: "actions", elements: actions });
  blocks.push(context(`Only you see this. Press the buttons here to move the screen on.`));
  return { text: `End game controls: round ${eg.round}`, blocks };
}

export const cancelledControl = (): Message => ({
  text: "This end game was stopped.",
  blocks: [section("This end game was stopped.")],
});
