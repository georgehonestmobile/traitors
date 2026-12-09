# Round Table

Secret Slack voting for a Traitors-style game.

- **Admin GUI** (this web app): pick which Slack members can vote, set when voting opens and a strict deadline.
- **Slack DMs**: each selected player gets a private DM with a dropdown of the eligible players (including themselves). They pick once, confirm, and the vote is locked in.

Built with Next.js on Vercel, Upstash Redis for storage, and the Slack Web API.

## How it works

1. You create a round in the admin GUI: players, open time, close time.
2. The app opens a DM with each player. If voting opens now, the ballot is posted straight away; otherwise it is scheduled with Slack (`chat.scheduleMessage`) for the opening time. A "voting has closed" DM is also scheduled for the deadline.
3. When a player picks someone, Slack calls `/api/slack/interactions`. The app checks the Slack signature, that the player is eligible, that the target is eligible, and that **the server clock is inside the voting window**. Votes are written with `HSETNX`, so each player gets exactly one vote.
4. The DM is replaced with "Your vote is locked in: Adam". Late votes are rejected and the DM says so.
5. In the GUI you can watch turnout live, close voting early, or cancel a round (scheduled DMs are deleted, sent ones are marked cancelled).

6. After voting closes, run **the reveal** from the round's page: pick a Slack channel and how often to post the running count, then press **Begin the reveal**.

## Banishment formats

When you call a vote, choose a format:

**🗣️ Meeting banishment**
1. Set when the meeting starts. At **9am the day before**, each player gets a DM asking if they'll be at the meeting and how: **🏢 In the office**, **💻 Dialling in** or **❌ I can't make it**. Replies by **5pm** (times in `APP_TIMEZONE`). If you create the meeting later than that, the RSVP goes out straight away with an hour to reply.
2. **Can't make it:** they get a ballot straight away and vote in advance. Advance voting closes when the meeting starts, or when you request votes.
3. **In the office or dialling in:** nothing more until the meeting. Players can switch between the office and dialling in until **an hour before the meeting**, then it locks. Whether they're coming at all can change until the 5pm deadline (unless they've voted).
   - You can change anyone's choice in the round page's RSVP column until you request votes (e.g. they tell you in person, or never replied).
   - Players who replied "I'll be there" on an older RSVP without saying how show as **Coming, not said how**. Press **Ask N how they're joining** on the round page (it's also on the to-do list) to DM them the office/dialling-in question. Anyone still undecided gets a Slack ballot in the meeting, like dialling in.
4. **In the meeting**, press **⏱️ Request votes (1 minute)** on the round page. Everyone who hasn't voted, **except the office**, gets a ballot in Slack with one minute to vote. The page shows a countdown and votes coming in; you can end it early. Ballots not used in time switch to "Time's up" and don't count. The office votes on paper at the same time.
5. Run the **face-to-face script** once the Slack minute is over. It sets the whole running order up front: advance and Slack votes ordered for suspense, with the office spread through it (one of them makes the final call), so the result stays in doubt.
   - **Slack and advance votes:** it shows who to call on and what they voted, so you can call out a different answer, and marks advance votes for you to read out.
   - **The office:** when it calls on someone in the office, they reveal their paper. Enter the name in the round page's **Players** list (the **📝 Paper vote…** dropdown, or **Blank / no vote**). The script card shows whether it's been entered, and the count updates.
   - **Two people:** one can read the script while another enters paper votes, each on their own screen with the same login. Both screens update every couple of seconds.
   - **The verdict waits for every paper vote.** If any are missing when you press Next on the last vote, the script asks the room to confirm them (and lets you enter them there). Once they're all in, it works out the result, including any tiebreak or straw draw, and carries on. To correct a paper vote after that, go **Back** to the votes and change it.
   - Paper votes can also be entered before starting the script, once votes have been requested.

**Ties in a meeting banishment** (face-to-face script): instead of a recount, the tie is broken by a re-vote.
   - The script stops on the **tie card**. The tied players sit out: their own votes are removed. Votes for the tied players from everyone else **stand**. Advance votes for anyone outside the tie are set aside (those players aren't there to vote again).
   - Everyone at the meeting whose vote went to someone **outside the tie** votes again, choosing **only between the tied players**. The card names them, with lines to read out. People who didn't vote first time round don't get a second chance.
   - Press **⏱️ Request tiebreak votes (1 minute)** on the tie card (either screen can). Re-voters dialling in get a Slack ballot with only the tied players on it and one minute to vote; the office writes their tiebreak vote on paper, entered in the **Players** list (**⚖️ Tiebreak** dropdown) or on the tie card. You can end the minute early.
   - Press **Count the tiebreak** once the minute is up and any paper re-votes are in. The script starts from the votes that stand, then calls on each re-voter in turn. Only if it's still level do the tied players **draw straws**.
   - To correct a paper re-vote, go **Back** to the tie card and change it. Once the tiebreak vote has been requested, first-round votes can't change (reset the reveal to start again).
   - Remote rounds, and meeting results revealed in Slack, keep the recount described under *The reveal*.

**All-virtual meetings:** if nobody will be in the office, choose **💻 Everyone dials in** under *Where* when you call the vote (or on the round page, any time before you request votes). Players are then only asked **✅ I'll be there** or **❌ I can't make it**, everyone at the meeting gets a Slack ballot, and there are no paper votes. Switching on the round page reschedules RSVPs that haven't gone out yet and updates ones already sent where it can; any office/dialling-in answers already given just count as "coming" (and come back if you switch the office back on).

**Advance votes for someone else:** if someone can't make the meeting and can't vote in Slack (e.g. Slack isn't working for them), pick their vote in the Vote column before you request votes. They're marked as **❌ Can't come** and the vote counts as an advance vote (read out by the host in the script). Choose *Not coming, no vote* to just mark them as not coming, or *Clear this vote* to take an entered vote away. Votes they cast themselves can't be changed.

**Offline votes:** if someone gives you their vote another way (e.g. a DM), pick it next to their name in the Players list once voting has closed and before you start the script (reset the reveal first if it has started). It counts like any other vote. If you'd already banished someone by hand, finishing the reveal links that banishment to the round instead of recording it twice.

**💬 Remote (Slack)**: players vote in Slack over a window you set. Afterwards, run the reveal in a Slack channel to announce the results (or face to face).
   - **📅 RSVP first** (optional): when you call the vote, choose *RSVP first* and a **reply-by** time. An RSVP DM goes out straight away asking whether they can vote in the window: **✅ I can vote then** or **📅 I can't, let me vote now**. "Can't" gets a ballot immediately and votes in advance (their ballot scheduled for the window is withdrawn); everyone else, including anyone who doesn't reply, gets the ballot when voting opens. Players can change their answer until the reply-by time (unless they've already voted). The round page shows each answer and the counts.

## The reveal

The bot posts in the chosen channel:

1. An opener: how many voted, and who didn't.
2. For each vote: "*Jack* picks up their slate…", then a few seconds later the same message changes to "*Jack* votes for… *ADAM*".
3. The running count every few votes (configurable).
4. The verdict: who is banished, with the final count.

**Pacing** (`lib/pacing.ts`) starts quick, about 3 seconds between early votes, and slows as the count builds, with 10 seconds before each of the final three votes.

**Ties** (`lib/outcome.ts`): if the count ends level, the bot posts "It's a tie!", explains the tiebreak and lists the votes being removed. Tied players can't vote in the tiebreak, so their votes are removed, votes for anyone outside the tie are set aside, and the remaining votes are replayed between the tied players at a quicker pace (3 seconds apart). If it's still level, or there are no votes left to count, the players still tied **draw straws**: the bot announces it, posts "🥢 …each draw a straw…", and a few seconds later reveals who drew the short straw. That player is picked at random (`crypto.randomInt`) and banished. Face-to-face meeting banishments break ties with a re-vote instead (see *Ties in a meeting banishment* above).

**Suspense ordering** (`lib/suspense.ts`): the app tries many orderings and keeps the one where the result becomes mathematically certain as late as possible, the gap between first and second stays small, the eventual loser doesn't lead alone early, and the lead changes hands when it can. A 6–4 split comes out like `B A A B B A B A A A`.

**Pacing is driven by the admin page**, so no scheduler is needed: keep the round's page open while the reveal runs. Closing it pauses the reveal; reopening the page carries on where it left off. Pause, Resume and "Post next now" are on the page. Each step is claimed atomically in Redis, so two open tabs can't double-post. Reset lets you run it again (posts already in Slack stay).

## Face-to-face reveals

For banishments done in person, choose **🗣️ Face to face** when starting the reveal. Nothing is posted in Slack. Instead the round page shows a script, one card at a time (Next / Back, or the ← → keys):

- **Opening** lines, including who didn't vote.
- **Each vote**, in the same suspenseful order as Slack reveals: who to call on, the vote they recorded (host only, so you can pull them up if they say a different name), and the running count.
- **Ties, recounts and straw draws**, with lines to read out.
- **The verdict.** Finishing the script banishes that player in the current game (going back un-does it).

"Full script" shows every card at once for preparation.

## The end game

A presentation screen for the finale, run entirely from Slack so nobody needs to touch the laptop.

1. On the home page, in **🔥 The end game**, tick the finalists (everyone still in, to start with) and choose who runs it from Slack (the host by default). **Start the end game** opens the screen in a new tab; put it on the monitor and press **F** for full screen.
2. The controller gets a control message in their Slack DMs with a **Next ▶** button and a link to the screen. Every step waits for them to press Next, so there can be a pause between each square. The screen starts on a holding page ("The end game · Starting soon"); the first Next shows the finalists, and the next one sends the end-game vote.
3. Each round, every finalist gets a DM: **🟢 End the game** or **🔴 Banish again**. They're asked "Are you sure?" and can go back before locking in. The screen shows a tick on each square as people vote, but not what they chose.
4. Once everyone has voted, each press of Next reveals the next square: it's highlighted, smoke fills the screen (green for end, red for banish), and the square stays tinted. If someone hasn't voted, the controller can press **Continue without them** and their square shows "No vote".
5. If every square is green, the game is over. If anyone chose to banish, Next sends everyone a banishment ballot (pick a name, confirm, or go back; you can't vote for yourself). A tie gets one re-vote between the tied players, then a random draw. The banishment is recorded in the cast as usual; the screen doesn't show who went.
6. Next starts the following round with the squares shuffled into a new order.
7. When the game is about to end (everyone chose to end, or only one player is left), the controller picks the ending instead of Next:
   - **🎉 Happy ending**: the finale plays (the mascot arrives by steam train and celebrates).
   - **😈 Sad ending** (only Traitors left): the finale plays, then **TRIPLE YOUR ANNUAL LEAVE!** pops up in starbursts. Next sends the Traitors left (from the roles in the cast; any Faithful sit it out) a **steal or split** ballot for 3 days of annual leave, revealed square by square the same way (red smoke for steal, green for split). If everyone splits, they share it equally; if some steal, the stealers share it and the splitters get nothing; if everyone steals, nobody gets anything. Anyone who didn't vote gets nothing. A last Next shows what each player won. If none of the players left is a Traitor in the cast, the sad ending isn't allowed (in a test run, everyone plays instead).

**🧪 Test run** is ticked to start with: every finalist's ballot comes to the controller instead (each marked "voting as …"), so you can rehearse the whole thing alone. Nobody else is messaged, banishments aren't recorded, and the screen shows a "Test" badge. Untick it to start the real end game.

The screen needs the host to be signed in on that laptop, and it only ever receives decisions that have been revealed. The home page has a backup **Next** and a **Stop** button.

## Running a game

The dashboard is the game's control room:

- **Game header:** the game's name and status, with counts of players still in, Faithful and Traitors left, banished and murdered. **Call a vote**, **End game** (choose the winner) and **New game** (optionally with the same players, everyone back in as Faithful) live here. When every Traitor is out, or the Traitors match or outnumber the Faithful, it suggests ending the game.
- **📊 Who voted for whom** (`/history`, linked from the Rounds panel): a light, printable table of every vote in the current game, round by round, for sharing with all the players. Use **Print or save as PDF**, or take a screenshot. It only shows what has already been revealed at a Round Table, so it gives nothing away: revealed rounds only (no test, cancelled or unrevealed rounds), the votes as revealed (plus tiebreak re-votes), and a role only for players banished in those rounds (Faithful or Traitor, never whether they were recruited). Anyone who has left shows as **Out**, without saying how. **Hide murdered**, **Hide banished Faithful** and **Hide removed** take those players' rows off the table (votes for them still show; banished Traitors always stay; removed includes anyone marked not playing). The page address keeps the choice (e.g. `?hide=murdered,banished`), and printing leaves them off too. There's no commentary on who voted for whom. **✏️ Correct a vote** (hidden when printed) lets you fix a vote in the table, e.g. one a player DM'd you when their ballot didn't work; it changes the table only, never the round's result.
- **To do:** a list worked out from the schedule and the game. It shows the next banishment to set up (with the deadline for RSVPs to go out at 9am the day before) and a **Set it up** button that opens the call-a-vote form pre-filled, plus murders to record, meeting attendees to ask whether they're in the office or dialling in, meetings where votes need requesting, and results to reveal. Items disappear once done.
- **The cast:** add the players taking part, then use each player's **Change…** menu to make them a Traitor (the originals), **recruit** them as a Traitor mid-game, **banish** or **murder** them (out of the game), bring them back, or remove them if added by mistake. Players listed alphabetically so the order never hints at roles.
- **Schedule:** the planned murders, banishments and end game, with the players expected before and after each. Load the proposed 12 Nov – 9 Dec schedule, or paste rows from a spreadsheet (a date like “9th December” plus Murder, Banishment or End Game per line; a number after it is read as the players remaining at the start). Click a date to move it, change an event's type, add or delete events. Recorded murders and banishments are matched to the schedule in order, so you can see what's done, what's next and anything overdue. **Skip** an event when nobody left (e.g. a recruitment instead of a murder); the panel then shows how many would reach the end game so you can add an extra event. Players **removed** from the cast or marked **not playing** after the schedule starts come off the counts from when they left (the panel names them); anyone who left before the first event, or before you last changed *Starting with*, is assumed to be left out of that number already.
- **Murders:** the bot doesn't DM the murdered player (you announce it in the channel). Marking someone as murdered takes them out of any open or upcoming votes: their vote no longer counts, pending DMs to them are withdrawn, and a ballot they already have is quietly updated to say they're no longer in the game. Anyone who voted for them is DM'd a fresh ballot to vote again. Banishing someone by hand does the same.
- **Removing a player** from the cast, or marking them as **not playing**, does the same: they're taken out of every open and upcoming round in the game (including meetings and votes already scheduled), and anyone who voted for them is asked to vote again ("…is no longer playing"). Opening the home page or a round page also tidies up anyone who left before this existed.
- **Votes use the cast:** only players still in can be picked for a vote; those who are out are greyed out. A real round's reveal (Slack or face to face) banishes its loser automatically. Until you add a cast, any Slack member can be picked.
- **Timeline:** everything that has happened, newest first, including each banished or murdered player's role.
- **Hide roles:** blurs every role and Traitor count, e.g. while screen-sharing. Remembered per browser.
- **Not playing:** people who never appear in any player list (e.g. the host). It starts with the defaults in `lib/game.ts`.
- **Deleting rounds:** each round has a Delete button. Deleting a live real round withdraws the players' ballots first.

## Test rounds

Choose **🧪 Test round** when creating a round to rehearse without bothering anyone. Nobody is DM'd. On the round's page a **Vote as a player** panel lets you pick who's voting and click who they vote for, or **fill in the rest randomly**. Close voting, then run the reveal as normal; reveal posts are labelled TEST. Voting on someone's behalf is only allowed in test rounds.

## Setup

### 1. Deploy to Vercel

1. Push this folder to a GitHub repo and import it into Vercel (**Add New → Project**).
2. In the Vercel project, go to **Storage → Create Database → Upstash (Redis)** and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Add environment variables (Settings → Environment Variables):
   - `ADMIN_PASSWORD`: the password for the admin GUI
   - `APP_TIMEZONE`: optional, defaults to `Europe/London`
   - `SLACK_BOT_TOKEN` and `SLACK_SIGNING_SECRET`: from step 2 below
4. Deploy and note your URL, e.g. `https://round-table-xyz.vercel.app`.

### 2. Create the Slack app

1. Go to <https://api.slack.com/apps> → **Create New App → From a manifest**, pick your workspace.
2. Paste `slack-app-manifest.json`, replacing `YOUR-APP.vercel.app` with your Vercel domain.
3. **Install to Workspace**.
4. Copy **OAuth & Permissions → Bot User OAuth Token** (`xoxb-…`) into `SLACK_BOT_TOKEN` on Vercel.
5. Copy **Basic Information → Signing Secret** into `SLACK_SIGNING_SECRET` on Vercel.
6. Redeploy on Vercel so the new env vars are picked up.

Scopes used: `chat:write` (send/update messages), `chat:write.public` (post the reveal in public channels without joining), `im:write` (open DMs), `users:read` (list members for the player picker), `channels:read` and `groups:read` (list channels for the reveal). Private channels appear once you've run `/invite @Round Table` in them.

**Adding scopes to an existing app:** in your Slack app, go to **OAuth & Permissions → Scopes → Bot Token Scopes**, add the missing ones, then **reinstall** the app when Slack prompts you. If the Bot User OAuth Token changes, update `SLACK_BOT_TOKEN` on Vercel and redeploy.

## Local development

```bash
npm install
cp .env.example .env.local   # optional
npm run dev
```

With no `SLACK_BOT_TOKEN`, the app runs in **demo mode**: a fake cast of players, and DMs are printed to the terminal instead of being sent. With no Redis env vars it uses in-memory storage. With no `ADMIN_PASSWORD` the admin is open (local only; production always requires it).

To test real Slack DMs locally, Slack needs a public URL for interactivity: run a tunnel (e.g. `ngrok http 3000`) and point the app's Interactivity Request URL at `https://<tunnel>/api/slack/interactions`.

## Notes

- Deadlines are enforced server-side using the server clock, not Slack's. Times in the GUI use `APP_TIMEZONE`; in Slack each player sees times in their own timezone.
- Slack can only schedule messages up to 120 days ahead.
- Votes are final. Players can vote for themselves.
- Reveals are named: everyone sees who voted for whom, like the show.
