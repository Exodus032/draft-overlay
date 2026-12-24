# Draft Picks

A champion select overlay for League of Legends. It suggests three or four champions from your own pool, ranked by your estimated chance to win this draft.

## Use

1. Run `Draft-Picks-Setup-1.0.0.exe` (installs) or `Draft-Picks-Portable-1.0.0.exe` (runs as is).
2. Enter your Riot ID and region. If League is open, the account you are signed in to is filled in for you.
3. Queue up. The overlay appears next to the client in champion select on Summoner's Rift and hides when it ends.

Click another role to switch, and click an enemy portrait if the lane opponent was guessed wrong. Drag the overlay by its title. The app stays in the tray when its window is closed.

## How picks are ranked

- Your ranked record on the champion: this season, the two before it, and your recent games in the role you are drafting
- Your average OP Score on it
- Your record against the lane opponent, and everyone's win rate in that matchup
- Your recent results on the champion with the other enemies on the other team

Small samples count for little, so 3–0 on a champion does not beat 160–136. The percentage is an estimate, not a promise.

Stats come from OP.GG. Roles, bans and picks come from the League client on your PC, which the app only reads. It never picks or bans.

## Build

    npm install
    npm test
    npm run dist
