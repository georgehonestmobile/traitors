import { AL_POT, shareOut, type Choice, type Endgame, type EndgamePlayer, type EndgameVote, type SplitChoice } from "./endgame";

/** Slack messages for the end game: players' ballots (pick, then "are you sure?") and the host's controls. */

type Message = { text: string; blocks: unknown[] };

/** Picking on a ballot. Slack needs every action_id in a block to differ, so buttons add a suffix ("eg_pick_end"). */
export const EG_PICK = "eg_pick";
export const isPick = (actionId: string) => actionId === EG_PICK || actionId.startsWith(`${EG_PICK}_`);
export const EG_LOCK = "eg_lock";
export const EG_BACK = "eg_back";
export const EG_NEXT = "eg_next";
/** "Next" buttons, including the happy and sad endings ("eg_next_happy"): their value is "<id>:<step>[:<ending>]". */
export const isNext = (actionId: string) => actionId === EG_NEXT || actionId.startsWith(`${EG_NEXT}_`);
export const EG_FORCE = "eg_force";
export const EG_LINK = "eg_link";

/**
 * Ballot block ids carry which end game and which vote: "eg:<id>:<d|b><round>-<attempt>". In a test, every
 * ballot goes to the host, so it also says who they're voting as: "...:<playerId>".
 */
export const egBlockId = (eg: Endgame, as?: EndgamePlayer) =>
  `eg:${eg.id}:${eg.stage === "deciding" ? "d" : eg.stage === "stealing" ? "s" : "b"}${eg.round}-${eg.attempt}${as ? `:${as.id}` : ""}`;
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
/** "3 days", "1.5 days", "1 day". */
export const days = (n: number) => `${Number(n.toFixed(2))} day${n === 1 ? "" : "s"}`;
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

export function splitBallot(eg: Endgame, as?: EndgamePlayer): Message {
  return {
    text: as ? `🧪 Test: ${as.name}'s steal or split` : `💰 Steal or split? ${days(AL_POT)} of annual leave are up for grabs`,
    blocks: [
      ...testBanner(as),
      header("💰 Steal or split?"),
      section(
        `*${days(AL_POT)} of annual leave* are up for grabs.\n\n` +
          "• If everyone *splits*, you share it equally.\n" +
          "• If some of you *steal*, the stealers share it and the splitters get nothing.\n" +
          "• If everyone *steals*, nobody gets anything.",
      ),
      {
        type: "actions",
        block_id: egBlockId(eg, as),
        elements: [button("🟢 Split", `${EG_PICK}_split`, "split", "primary"), button("🔴 Steal", `${EG_PICK}_steal`, "steal", "danger")],
      },
      context("Nobody sees your choice until it's revealed on the screen. You'll be asked to confirm first."),
    ],
  };
}

export function confirmSplit(eg: Endgame, choice: SplitChoice, as?: EndgamePlayer): Message {
  return {
    text: `Are you sure? ${choice === "steal" ? "Steal" : "Split"}`,
    blocks: [
      ...testBanner(as),
      header("Are you sure?"),
      section(`You've chosen to ${choice === "steal" ? "🔴 *STEAL*" : "🟢 *SPLIT*"}.\n\nOnce you lock it in, you can't change it.`),
      {
        type: "actions",
        block_id: egBlockId(eg, as),
        elements: [
          button(choice === "steal" ? "🔒 Yes, steal" : "🔒 Yes, split", EG_LOCK, choice, choice === "split" ? "primary" : "danger"),
          button("← Go back", EG_BACK, "back"),
        ],
      },
    ],
  };
}

const CHOSEN: Record<Choice | SplitChoice, string> = {
  end: "🟢 *End the game*",
  banish: "🔴 *Banish again*",
  split: "🟢 *Split*",
  steal: "🔴 *Steal*",
};

export function lockedIn(eg: Endgame, vote: EndgameVote, nameOf: (eg: Endgame, id: string) => string, as?: EndgamePlayer): Message {
  const what = vote.choice
    ? CHOSEN[vote.choice]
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

const label: Record<Choice | SplitChoice | "none", string> = {
  end: "🟢 End",
  banish: "🔴 Banish",
  split: "🟢 Split",
  steal: "🔴 Steal",
  none: "⚪ No vote",
};

/** The host's control panel: one message, updated as things happen. */
export function controlMessage(eg: Endgame, votes: Record<string, EndgameVote>): Message {
  const name = (id: string) => esc(eg.everyone.find((p) => p.id === id)?.name ?? "Someone");
  const screen = `${eg.baseUrl}/endgame/${eg.id}`;
  const blocks: unknown[] = [header(`${eg.test ? "🧪 TEST · " : ""}🎬 End game controls · Round ${eg.round}`)];
  if (eg.test) blocks.push(context("🧪 *Test run.* Every player's ballot comes to you here, and nothing changes in the real game."));
  const ref = `${eg.id}:${eg.step}`;
  const nextBtn = (text: string) => button(text, EG_NEXT, ref, "primary");
  // The game is ending: the host picks how. (Each button needs its own action_id.)
  const endingBtns = () => [
    button("🎉 Happy ending", `${EG_NEXT}_happy`, `${ref}:happy`, "primary"),
    {
      ...button("😈 Sad ending: steal or split", `${EG_NEXT}_sad`, `${ref}:sad`, "danger"),
      confirm: {
        title: { type: "plain_text", text: "Sad ending?" },
        text: { type: "mrkdwn", text: `The finale plays, then *TRIPLE YOUR ANNUAL LEAVE!* The Traitors left play steal or split for ${days(AL_POT)} of annual leave.` },
        confirm: { type: "plain_text", text: "Sad ending" },
        deny: { type: "plain_text", text: "Back" },
      },
    },
  ];
  const reveal = (heading: string) => {
    const lines = eg.order.map((id, i) =>
      i < eg.revealed ? `${i + 1}. ${name(id)}: ${label[eg.decisions?.[id] ?? "none"]}` : `${i + 1}. ${name(id)}`,
    );
    blocks.push(section(`*${heading}*\n${lines.join("\n")}`));
  };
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

  if (eg.notice) blocks.push(section(`⚠️ ${esc(eg.notice)}`));

  // Any ballot Slack wouldn't take.
  const failed = eg.stage === "deciding" || eg.stage === "banishing" || eg.stage === "stealing" ? eg.players.filter((p) => eg.ballots[p.id]?.error) : [];
  if (failed.length) {
    blocks.push(
      section(`⚠️ *Couldn't send a ballot to ${and(failed.map((p) => esc(p.name)))}.*\n${esc(eg.ballots[failed[0].id].error ?? "")}`),
    );
  }

  switch (eg.stage) {
    case "holding":
      blocks.push(section(`The screen is showing the holding page. When everyone's ready, show the ${eg.players.length} finalists.`));
      actions.push(nextBtn("▶ Show the finalists"));
      break;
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
      reveal("The reveal");
      if (eg.revealed < eg.order.length) {
        actions.push(nextBtn(`▶ Reveal square ${eg.revealed + 1}: ${eg.everyone.find((p) => p.id === eg.order[eg.revealed])?.name ?? ""}`.slice(0, 75)));
      } else {
        const banish = Object.values(eg.decisions ?? {}).some((d) => d === "banish");
        blocks.push(
          section(
            banish
              ? "At least one player wants to banish."
              : "*Everyone chose to end the game.* How does it end?\n🎉 *Happy*: the finale.\n😈 *Sad* (only Traitors left): the finale, then the Traitors play steal or split for annual leave.",
          ),
        );
        if (banish) actions.push(nextBtn("▶ Send the banishment vote"));
        else actions.push(...endingBtns());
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
      if (left >= 2) actions.push(nextBtn(`▶ Start round ${eg.round + 1} (${left} players)`));
      else {
        blocks.push(section("That's the last banishment. How does it end?"));
        actions.push(...endingBtns());
      }
      break;
    }
    case "ended":
      if (eg.ending === "sad") {
        const stealers = eg.players.filter((p) => !eg.stealerIds || eg.stealerIds.includes(p.id));
        const sittingOut = eg.players.filter((p) => !stealers.includes(p));
        blocks.push(
          section(
            `😈 *A sad ending.* The screen plays the finale, then *TRIPLE YOUR ANNUAL LEAVE!*\n` +
              `When you're ready, send ${and(stealers.map((p) => esc(p.name)))} the steal-or-split vote for ${days(AL_POT)} of annual leave.` +
              (sittingOut.length ? `\n${and(sittingOut.map((p) => esc(p.name)))} ${sittingOut.length === 1 ? "isn't a Traitor, so sits" : "aren't Traitors, so sit"} it out.` : "") +
              (eg.stealersAreEveryone ? "\n🧪 Nobody left is a Traitor in the cast, so in this test everyone plays." : ""),
          ),
        );
        actions.push(nextBtn("▶ Send the steal-or-split vote"));
      } else blocks.push(section("🏁 *The game is over.* The screen shows the end."));
      break;
    case "stealing":
      blocks.push(section(`*💰 Steal or split?*\n${progress()}`));
      if (!waiting.length) actions.push(nextBtn("▶ Start the reveal"));
      else actions.push(forceBtn());
      break;
    case "stealReveal":
      reveal("Steal or split: the reveal");
      if (eg.revealed < eg.order.length) {
        actions.push(nextBtn(`▶ Reveal square ${eg.revealed + 1}: ${eg.everyone.find((p) => p.id === eg.order[eg.revealed])?.name ?? ""}`.slice(0, 75)));
      } else {
        blocks.push(section(splitSummary(eg, name)));
        actions.push(nextBtn("▶ Share out the annual leave"));
      }
      break;
    case "paid":
      blocks.push(
        section(
          `🏁 *The game is over.* ${splitSummary(eg, name)}\n` +
            eg.order.map((id) => `• ${name(id)}: ${label[eg.decisions?.[id] ?? "none"]} · *${days(eg.payout?.[id] ?? 0)}*`).join("\n"),
        ),
      );
      break;
  }

  actions.push({ type: "button", text: { type: "plain_text", text: "🖥️ Open the screen", emoji: true }, action_id: EG_LINK, url: screen });
  blocks.push({ type: "actions", elements: actions });
  blocks.push(context(`Only you see this. Press the buttons here to move the screen on.`));
  return { text: `End game controls: round ${eg.round}`, blocks };
}

/** Who won what in steal or split. */
function splitSummary(eg: Endgame, name: (id: string) => string) {
  const r = shareOut((eg.decisions ?? {}) as Record<string, SplitChoice | "none">);
  const winners = Object.keys(r.payout).filter((id) => r.payout[id] > 0).map(name);
  if (r.allStole) return "*Everyone stole*, so nobody gets any annual leave.";
  if (!winners.length) return "Nobody gets any annual leave.";
  if (r.stealers) return `*${and(winners)}* stole: ${winners.length > 1 ? `${days(r.each)} of annual leave each` : `all ${days(r.each)} of annual leave`}.`;
  return `*Everyone split*: ${days(r.each)} of annual leave each.`;
}

export const cancelledControl = (): Message => ({
  text: "This end game was stopped.",
  blocks: [section("This end game was stopped.")],
});
