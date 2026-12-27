# Running the server browser

[Live matches](live-matches.md) · [Cloudflare](cloudflare.md) · [Domain](domain.md) · [Game and SDK docs](https://github.com/counter-strike-community/game/blob/main/docs/development.md)

Clone with `git clone --recurse-submodules`. In an existing clone, run `git submodule update --init`.

## Run the server browser

Use Node 22.13 or newer and Docker Compose. Run these commands from the repository root on macOS or Linux.

```sh
npm ci
# Only on first setup, keep this password for the existing database volume
(umask 077 && { grep -q '^DB_PASSWORD=.' .env 2>/dev/null || printf '\nDB_PASSWORD=%s\n' "$(openssl rand -hex 24)" >> .env; })
npm run db
npm start
```

Open [the local directory](http://127.0.0.1:8088/). The directory works without a game installed. Classic will show as offline until its status endpoint responds. After editing configuration or static files, restart the directory. Use Ctrl+C to stop each Node process and `docker compose stop db` to stop PostgreSQL while preserving votes.

## Add another local room

1. In `game/`, copy `community.env.example` to `listings/my-room.env`. The filename becomes the persistent ID for votes and favorites. Use lowercase letters, digits and hyphens.
2. Choose a unique game port. Put a local cover such as `local-example.webp` in public/. Never include credentials in listing files.
3. Serve the SDK game at the port root and return the following shape at `GET /community/status` on 127.0.0.1. Set listed to false for invite-only matches.
4. Set PUBLIC=true and restart the directory. Keep PUBLIC=false to omit a listing entirely, including while the host is offline. Visibility controls discovery only. The game must enforce access.

```json
{"listed":true,"players":1,"capacity":4,"active":true}
```

The directory polls trusted local ports every three seconds. The client refreshes every five seconds while visible. GET /api/rooms returns the catalog with status, net score and the requesting guest's vote. Guest favorites stay in browser storage. Voting again replaces the vote. Clicking the same arrow removes it. A guest cookie identifies a browser and can be reset, so votes are advisory.

## Checks

- `npm test` checks metadata, room status, fork discovery, the friends broker and the pinned game.
- `npm run build && npm run test:pages` checks the combined site, favorites, discovery, tamper handling and both browser simulations.
- `npm run test:peer-seats` checks ten friends clients and host handoff on a fresh build.
- `npm run test:devices` and `npm run test:touch` run the game’s own checks against the combined site.
- `npm run build:live && npm run test:ratings` checks [votes, stars and sign-in](ratings.md) on the public site.
- `npm run test:favorites` and `npm run test:review` use temporary database tables. Start PostgreSQL first.
- `npm run test:preview` checks that a running preview exposes nothing private.
- With the directory and a game running, `npm run smoke` exercises search, favorites, voting, layout and game navigation. Set BROWSER_URL for LAN testing. It casts temporary votes and clears them on success.

## Creator hub

![Creator Hub with copyable setup commands and listing example](screenshots/creator.jpg)

Players can join anonymously. Sign in to sync your favorites or submit a public fork for review. For a local directory, follow the [GitHub OAuth app guide](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).

1. [Register a new OAuth app](https://github.com/settings/applications/new) with a recognizable name.
2. Use `http://127.0.0.1:8088/` as the homepage and `http://127.0.0.1:8088/auth/callback` as the authorization callback. Adjust both if the port changes.
3. Generate a client secret. Put the client ID and secret in a private file outside your checkout on lines one and two. Set `GITHUB_CREDENTIALS_PATH` in the ignored .env to its absolute path. Alternatively set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` directly in .env. Keep all credentials out of commits, browser code and public listing files.
4. Restart the directory. Open [Creator hub](http://127.0.0.1:8088/#creator), choose **Continue with GitHub** and authorize the app. Check that the returned account is yours.

The local sign-in uses state, PKCE and an hour-long in-memory session. The server discards the GitHub access token after reading the user's ID and login. The public preview has no authentication routes.

Fork the base repository under a personal account. Edit community.env at the root of the default branch, set PUBLIC=true and TYPE=range-v1, choose MOD, and fill in TITLE, DESCRIPTION, MODE, MAP and VERSION (for example 1.0.0). Commit only public data. The hosted catalog ignores local ports and cover filenames. The creator can submit or withdraw their own direct public fork. Discovery currently checks the first 500 forks. Organization publishing and nested forks are unsupported.

### Local operator review

- Run `npm run review` to see repository IDs, commit hashes and status. Review the code at the exact commit before approval.
- Run `npm run review -- approve REPO_ID FULL_SHA` to list a reviewed release. Use `remove` with the same arguments to remove one.
- Run `npm run review -- refresh` to refresh up to ten entries. Automatic checks run every 15 minutes. Changed commits and failed checks revoke approval. Results expire after 40 minutes. The public GitHub API can throttle these checks.
- Run `npm run test:review` with PostgreSQL running and the directory initialized to exercise review state in a temporary table. GitHub tests use simulated responses.

Approved releases link to source at the reviewed commit and display GitHub stars. The directory never downloads executable bundles or launches a fork. Metadata checks do not establish that a game is safe to run. Deployment verification, content scanning, browser isolation and abuse controls remain preconditions for automatic game launches.

## Domain preview

Run `npm run preview` to open [the read-only preview](http://127.0.0.1:8090/). It reads only approved releases from the directory on port 8088 and has no routes to gameplay, LAN room data, OAuth, or votes. It does not require database credentials.

The template cloudflared.example.yml keeps the preview private and reserves three paths on api.counter-strike.community for the optional [live match pilot](live-matches.md). Validate offline with `cloudflared tunnel --config cloudflared.example.yml ingress validate`. After DNS delegation, use a private cloudflared.yml with the real tunnel ID and a credentials file outside the checkout. DNS and tunnel creation are separate deployment steps. Keep ports 8088, 8896, 8907 and 55432 private. The pilot uses WSS for internet matches. Internet WebRTC signaling and relay support remain future work.
