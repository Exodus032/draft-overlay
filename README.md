# Draft Picks

A champion select overlay for League of Legends. It suggests three or four champions from your own pool, ranked by your estimated chance to win this draft, and says why.

## Use

1. Run `Draft-Picks-Setup-1.1.0.exe` (installs) or `Draft-Picks-Portable-1.1.0.exe` (runs as is).
2. Enter your Riot ID and region. If League is open, the account you are signed in to is filled in for you.
3. Queue up. The overlay appears next to the client in champion select on Summoner's Rift and hides when it ends.

Click another role to switch, and click an enemy portrait if the lane opponent was guessed wrong. Drag the overlay by its title. The app stays in the tray when its window is closed.

## How picks are ranked

- Your ranked record on the champion: this season, the two before it, and your recent games in the role you are drafting
- Your average OP Score on it
- Your record against the lane opponent, and everyone's win rate in that matchup
- Your recent results on the champion with the other enemies on the other team

Then it reads both teams, and every pick or change moves the ranking:

- Every enemy in every role, not only your lane, like Sylas mid into a Malphite top
- Every ally, like Yuumi with Lucian (good) or with Ezreal (bad)
- Counters the enemy can still pick, until they are banned or taken
- Both teams counted: crowd control against three or more champions that are hard to catch, a missing damage type, all-ranged teams
- For junglers, your strong and weak side, with bot lane as two against two

While it is your turn to ban, it also lists the bans that help the champions you are likely to play.

Matchups and pairs are measured: 30 days of Emerald+ games from LoLalytics, saved in `src/matchups.json`. Update them after a big patch with `npm run research`. How much each part counts was fitted on 45,000 full games. The few matchups under `PINS` in `src/knowledge.js` are judgement, like Kha'Zix into Xin Zhao unless they have Yuumi. The same file holds the reasons shown on the cards. All of this can move a pick by about 15 points at most.

Small samples count for little, so 3–0 on a champion does not beat 160–136. The percentage is an estimate, not a promise.

Stats come from OP.GG. Roles, bans and picks come from the League client on your PC, which the app only reads. It never picks or bans.

## Build

    npm install
    npm test
    npm run dist
