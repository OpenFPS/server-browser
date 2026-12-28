# Live match pilot

[Set up Cloudflare on macOS](cloudflare.md) for the step-by-step DNS, tunnel and Pages instructions.

This pilot connects the Pages game client to the public Classic Dust2 rooms, which run in their own Node process. Everybody joins over a WebSocket on TLS. With TURN credentials on the host, movement and match updates then move to WebRTC, see [Public matches over WebRTC](#public-matches-over-webrtc). The LAN launcher still offers WebRTC and WebSocket. The solo button still runs the match in a browser worker.

![Multiplayer rooms and available seats](screenshots/live-matches.jpg)

## Which kind of room

| Room | Runs on | Good | Not so good |
| --- | --- | --- | --- |
| Public | The match host | Fair: the server decides every hit. Players never see each other's IP address. It goes on when somebody leaves | Slower the farther away you are. Three named rooms at a time. Classic games only |
| Private | The match host | The same, for those who have the invite and the password | The same |
| Friends · P2P, **Try direct** | The host's tab | The least delay between people who live near each other. A guest can take over. Community games too | Players see each other's IP address. The host's computer decides every hit |
| Friends · P2P, **Relay only** | The host's tab | Works on nearly every network, and hides IP addresses from the others | A little more delay. The host's computer decides every hit |
| Friends · No server | The host's tab | Works while the match host is down | A link and a code for each friend. Some networks block it. It ends when the host leaves |

A direct room falls back to the relay by itself when a direct path fails or breaks. Movement, damage and hit registration are the same code everywhere.

## Friends-only browser hosting

1. Choose **Play** for your game. In its lobby choose **Multiplayer → Friends · P2P**. Use **Try direct** to negotiate WebRTC or **Relay only** to keep your network address private from the other players.
2. Copy the invite from the lobby before entering play. Send it privately. Anyone with the link can join while the room exists. The room never appears in search. The current host can copy the link during play or choose **End room for everyone** in the match menu to invalidate it.
3. Choose team size and join. A match has up to five per side. Friends who arrive first wait for the host to start.
4. Keep the host tab in the foreground. Guests on suitable devices can check **Let this device take over** before joining. If the host leaves or stops sending match updates for about 20 seconds, the service chooses one connected, opted-in player. Without a successor the room ends.
5. On handoff, the remaining players keep their seats and the original link works. The new host starts a fresh round with the last recorded team score. Equipment, cash and individual stats reset. Handoff uses WebSocket relay so a different player cannot initiate a new direct connection to you. Earned Classic unlocks and chosen cosmetics carry over.

A short unexpected guest socket outage reserves the seat for 12 seconds. The same tab retries automatically using a temporary in-memory ticket. Closing the tab normally releases the seat. A longer outage may require reopening the original link. The room service keeps state in memory, so a restart ends browser rooms.

If the host's own connection breaks, the room waits eight seconds for them to return. Direct links keep playing meanwhile. After that a guest who agreed to it takes over.

On dedicated and LAN servers a seat waits 20 seconds after its connection breaks. The browser notices within about eight seconds even if nothing reports the break, and returns to the same seat with its score, money and weapons. Leaving on purpose frees the seat at once. Snapshots travel compressed, at about a quarter of their size.

The host browser runs the simulation in a worker. Treat the host and guests as trusted friends. Public matches continue to use the dedicated servers. The peer service never supplies game code or accepts asset uploads.

**What travels where**

- The API uses a WebSocket upgrade on the existing rooms route with the friends-v1 subprotocol. Keep this route uncached with WebSocket upgrades enabled. The random invitation key is in the URL fragment and travels inside the encrypted socket after consent. Never log message bodies or share the URL publicly.
- The host and each guest negotiate separately. Direct mode uses Cloudflare STUN. Motion and snapshots can travel directly between browsers. Team selection, purchases, chat and other ordered events use the service throughout the match. The HUD shows the current path and round-trip time.
- If either endpoint chooses relay, WebRTC fails or a direct path stalls, the API forwards game data over WebSocket. This costs host upload and server bandwidth. The relay can read forwarded messages. The optional [TURN configuration](cloudflare.md#optional-turn-relay) adds a WebRTC relay path. The service remains required throughout play.
- Each service process permits eight browser-hosted rooms, nine guests per room and 80 sockets total. One visitor, told apart by the address Cloudflare adds, can hold 3 of those rooms and 30 sockets, and gets relay credentials 20 times in ten minutes. A room with nobody but its host closes after an hour. Enforce edge-level connection and bandwidth limits before broad release. Invitations are bearer credentials. The origin check does not authenticate users.

**Verification**

Run `npm run test:peer-seats` after building for a loopback test with ten simulated clients. Use `npm run test:peers` with the local preview for rendered matches. Add `-- --tunnel` to test a local public build against the real API or `-- --deployed` to test the published site. Test a phone on cellular and a desktop on home broadband before relying on cross-network connectivity. Confirm both players see an advancing clock after a network change and verify that an expired invite fails.

## Public matches over WebRTC

A WebSocket holds everything back until a lost packet has been sent again. So once a player has a seat, the browser tries to open a WebRTC data channel in the background. It carries movement and match updates only. Purchases, chat and round results stay on the WebSocket.

- **Address.** The host offers addresses of Cloudflare's TURN relay and nothing else, so no port is opened and players do not learn its own address. Players need no TURN credentials.
- **Fallback.** If the channel does not open, or nothing comes back over it for about a second and a quarter, the player goes on over the WebSocket in the same seat. The browser tries again after 2, 10 and 30 seconds.
- **Credentials.** They are the ones of [the optional TURN relay](cloudflare.md#optional-turn-relay). `live.mjs` fetches them and renews them every 12 hours. The match processes get the temporary credentials, never the key.
- **Limits.** One relayed address per player and 40 players per match process. Others stay on the WebSocket.
- **Switch it off** with `MATCH_RTC=off` in `.env.local` and a restart. Without TURN credentials it is off already.
- **Cost.** Traffic counts towards the TURN allowance that friends rooms use too. Set a billing alert.

The game HUD shows `WebRTC` or `WebSocket`. A local preview connects directly, without TURN.

## Named rooms and invitations

Choose **Play** for your game. Select **Multiplayer** in its lobby, choose **Public** or **Private**, and name the room. There are up to three named rooms. Community games run solo and in friends rooms, not in public ones. Private rooms require a unique password of 8–64 characters.

Copy the invite from the lobby before joining a team. Send a private password separately. Passwords go over the encrypted game socket and the host keeps a salted verifier in memory. A private room never enters the public directory. The public list shows only occupied games. A full room is labeled Full until a seat opens. Named rooms expire when the last connection closes. One visitor can own two of the three. A seat left alone for ten minutes goes to somebody else. Joining from a second device requires the same active room.

## Progression and touch controls

Classic awards one kill toward the weapon used for each enemy eliminated, including bots. Solo, dedicated live rooms and friends matches on the same site use the same Classic save. Changes to equipped finishes take effect at the next round. Each player sends the host their selected cosmetics and capped unlock counts at join. A host change resends that loadout. The browser applies individual awards and ignores replacement profiles from peers.

Progress is local to this browser, site, project path and mode. Switching devices or origins starts a separate save. Clearing site data removes it. Standalone LAN hosts retain their own cookie-based profiles. Anonymous progress is suitable for cosmetic unlocks only. Hosts control the simulation, so play with trusted friends.

On a touchscreen, open **Aim & display → Auto-shoot on enemy**. Keep a finger on the aiming area or joystick while the reticle crosses a visible opponent. Release to stop. This setting starts off and never moves the camera. Manual fire stays available. Mouse and controller input keep manual firing.

## Try it locally

Use Node 22.13 or newer. From the repository root run the following.

```sh
npm ci
npm run install:game
npm run dev:live
```

Open [the live browser](http://127.0.0.1:8091/) in two tabs. Use the numeric address so the origin matches. Choose **Play** for a game, select **Multiplayer → Public** in its lobby, name the room and choose a side. Join from the Multiplayer tab in the second window. The visible Multiplayer tab refreshes every five seconds. Other visible tabs check every twenty seconds. Polling backs off after errors and pauses while hidden. The Classic host starts with the first player's selected team size. Once the last player leaves the next join starts a new match.

The preview builds into a fresh directory in dist. Restart the command to pick up changes. It needs no database, OAuth, tunnel or LAN configuration. The live rooms are independent of the local directory on 8088. Players join as guests. Classic progression stays in the current browser across solo, public, private and friends rooms.

To verify an empty pilot in a second terminal, run the following.

```sh
npx playwright-core install chromium
npm run test:live
```

This opens real clients, exercises a match, fills the Classic room, tests browser recovery during an API outage and closes the test connections. It only addresses the local pilot. For a quick health check use `curl -fsS http://127.0.0.1:8093/v1/rooms`.

## Verify physics on a fresh fork

Use a complete clone with its submodule, including `game/runtime/private/oph`. Classic physics is [OPhysics](https://github.com/OpenFPS/game/blob/main/docs/ophysics.md), the project’s own open solver. There is no third-party physics binary to install. Classic uses the solver on the dedicated server or in the solo or friends host worker. A guest receives the host’s simulation.

After installing both sets of dependencies and Chromium, run these checks from the root. The build creates a fresh static artifact, so run it before starting the preview.

```sh
npm test
npm run build
npm run test:pages
npm run test:peer-seats
```

The Node and browser tests exercise a forward jump, barrel impulse, grenade, thrown weapon and round reset. The ten-seat test checks solver availability after a host change. For the rendered multiplayer check, start `npm run dev:live` and run `npm run test:live` in another terminal.

If Classic displays **Reduced physics**, the host switched to sweep collisions. Check the simulation host’s console for the first error. For browser hosting, verify that the deployed engine files and `engine/physics.bin` came from the same build. Refresh the host and start a new room. For dedicated hosting, check the startup log for `OPhysics ready`. Restore missing or changed inputs from the same commit and restart the host.

## Services and boundaries

| Loopback port | Permitted public route on api.openfps.gg | Purpose |
| --- | --- | --- |
| 8091 | None | Local preview of the generated Pages artifact |
| 8093 | GET /v1/rooms and WebSocket upgrade | Occupancy, friends signaling and relay |
| 8093 | /v1/community and the paths under it | [Votes, stars and GitHub sign-in](ratings.md) |
| 8911 | WebSocket /v1/play/classic | Classic Dust2 simulation |
| 8912 | WebSocket /v1/play/office | Classic Office simulation |

The parent starts one fixed child process for each public game with a minimal environment. Each reports occupancy on changes and every two seconds. The directory removes a room after 5.5 seconds without a report. A child exit clears its entry immediately and schedules a restart with backoff. A full room stays visible with its join link disabled.

The room list returns only a version and an array of id, players, capacity and active. It accepts no submissions. The browser builds launch paths from known IDs. It discards unexpected fields, including links. When data fails validation or a refresh fails it removes the join links until a successful refresh. No LAN status, private rooms, profiles, host controls, cookies or database credentials are required. Votes are separate, and the room list works without them.

## Prepare a public pilot

1. Deploy the same release of the repository on the match host and Pages. Install runtime dependencies with `npm run install:game`. Start `npm run live:public` under a service manager with an unprivileged account. This selects the official Pages origin and binds only to loopback. It does not change DNS or establish a tunnel.
2. Copy cloudflared.example.yml to the ignored cloudflared.yml. Fill in the tunnel ID and credentials path. Keep the root domain outside this configuration. Route the API subdomain to the tunnel and keep the final catch-all denial. Keep the LAN directory, LAN games, database and local preview private.
3. Check the private configuration with `cloudflared tunnel --config cloudflared.yml ingress validate`. Verify the paths with `cloudflared tunnel --config cloudflared.yml ingress rule https://api.openfps.gg/v1/rooms` and the play path above. Ensure /auth/me matches the final denial. Keep the HTTP host overrides shown in the template.
4. Set edge request and connection limits before opening access. Origin checks restrict browser integrations. They do not authenticate players. The limits per visitor rely on the `CF-Connecting-IP` header, so reach the ports only through the tunnel and keep Cloudflare's "Remove visitor IP headers" transform off. The host accepts the official custom domain by default. Guest rooms support private invitations.
5. Start the tunnel. Check the HTTPS endpoint, then set the official repository Actions variable `LIVE_MATCHES=true` and run the Pages workflow. The switch is off by default. Forks do not inherit the official live service. Use two devices on different networks to test secure WebSocket joins, seat updates, a scored shot, closing a tab and reconnecting. Local loopback verification cannot validate TLS, proxy timeouts or latency.
6. To roll back, remove the variable and redeploy Pages. Disable the live tunnel routes to cut off access immediately. Stopping the room service disconnects players. Solo games continue to work independently.

## Community games

Listed games run in the sandbox, solo or in friends rooms. The invitation names the game by its hash, and each guest is asked before it runs. The match host never runs them.

The public browser fetches the cached catalog from `GET /v1/rooms?catalog=1` and verifies each release again. The service refreshes every ten minutes.

A game stays listed when the engine moves on, however old its fork is: only its one file runs, and that asks for a version of the API, not for a version of the engine. When its site does not answer, or answers nonsense, the last good release stays for a week. It goes at once when its maker sets `PUBLIC=false`, deletes the fork or turns Pages off, or when a moderator removes it. The last good list is kept in `community.db`, so a restart does not empty it.

Before a release, `npm run test:games` plays every listed game on the new engine with bots, and stops the release if one that plays on the version online no longer does. The repository variable `ACCEPT_BROKEN` (`owner/game`, separated by commas) lets it through anyway.

**Refresh games** queries GitHub directly. When the API cannot supply a catalog the static browser falls back to GitHub.

In All, select Find games to filter Multiplayer. Choose Join to enter a running game. The Multiplayer tab shows rooms with open seats by default. API timing includes the directory response and transport overhead. The in-game HUD measures game round trips. Counts exclude bots and spectators. No player names are sent to the directory.

## Future community registration

A reviewed static game and a live host are separate records. Before accepting third-party rooms, add operator verification, build compatibility, expiring registrations, abuse reporting and revocation. Keep URL selection in trusted configuration. Never import game code, accept arbitrary WebSocket destinations or expose a creator's LAN address from a listing.

## Verify the public website

With the public rooms empty, run `npm run test:live -- --deployed` from a machine with Chromium installed. This opens real guest rooms and checks the public site, WebSockets, room removal and password handling. Set `EXPECTED_SHA` to the deployed commit to check the version before opening any rooms. The separate `--tunnel` test uses local game files and cannot confirm what Pages is serving.
