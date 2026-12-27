# Votes, stars and moderation

[Cloudflare](cloudflare.md) · [Live matches](live-matches.md) · [Running the server browser](development.md)

Players rate community games in the **All** tab. Voting needs a GitHub sign-in. Playing does not.

| List | Order |
| --- | --- |
| Every game | Official games first, then community games |
| Top this week | Votes of the last seven days. The share of ▲ is weighed by how many people voted, so 95 of 100 ranks above 1 of 1 |
| Most starred | Stars of all time |

A game with at least 100 votes and more ▼ than ▲ starts out hidden. **Show low-rated games** brings it back, and your own favorites always stay. The rules are in [`pages/rank.js`](../pages/rank.js).

- One vote and one star per GitHub account and game. Clicking again takes it back.
- Accounts younger than 14 days cannot sign in, and nobody can rate their own game.
- Only listed community games can be rated. Official games have no votes.
- The ★ beside a game is still a favorite on this device. For a community game it also counts as a star while you are signed in.

## What is kept

The match host keeps one SQLite file, `community.db`: the number of the GitHub account, its votes and stars, and its name while signed in. Sessions last 30 days and only a digest of their key is stored. The app asks GitHub for no permissions, reads the public profile once and discards the access token.

## Set it up on the match host

Without these steps the site works as before and shows no votes.

1. [Register a GitHub OAuth app](https://github.com/settings/applications/new). Homepage: `https://counter-strike.community/`. Authorization callback URL: `https://api.counter-strike.community/v1/community/callback`.
2. Generate a client secret. Put both values in the ignored `.env.local` on the match host:

   ```sh
   GITHUB_CLIENT_ID=…
   GITHUB_CLIENT_SECRET=…
   ```

   Or keep them in a private file, ID on line one and secret on line two, and set `GITHUB_CREDENTIALS_PATH` to it.
3. In your private cloudflared config, change the path of the first rule to `^/v1/(rooms|community(/[a-z]+)?)$`, as in the [template](../cloudflared.example.yml). Run `cloudflared tunnel --config "$CONFIG" ingress validate` and restart the tunnel.
4. Update with Node 22.13 or newer, and restart when the rooms are empty:

   ```sh
   git pull && git submodule update --init
   npm ci && npm run install:game
   npm run live:public
   ```

   It prints `Votes with GitHub sign-in are on`.
5. Check it from outside. The answer should contain `"signIn":true`.

   ```sh
   curl -sS https://api.counter-strike.community/v1/community
   ```

`COMMUNITY_DB` moves the file elsewhere. To back it up while running, use `sqlite3 community.db ".backup 'copy.db'"`. Copying the file alone can miss the latest votes.

## Moderate

Run these on the match host, in the same directory.

```sh
npm run moderate -- list
npm run moderate -- remove owner/repository "why"
npm run moderate -- restore owner/repository
```

A removed game disappears from the page right away, and from the catalog at the next check, at most ten minutes later. Its votes are kept. A direct link to it still opens after the usual question, because the game itself is on GitHub. Report harmful repositories [to GitHub](https://docs.github.com/en/communities/maintaining-your-safety-on-github/reporting-abuse-or-spam).

## Test

`npm run build:live && npm run test:ratings` signs in, votes and browses the lists in a real browser with a stand-in for GitHub. Set `PAGES_BROWSER` to `firefox` or `webkit` for the others. Stop `npm run dev:live` first, it uses the same ports.
