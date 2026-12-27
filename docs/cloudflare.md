# Publish the live browser API with Namecheap and Cloudflare

Keep the [game browser on GitHub Pages](https://counter-strike.community/). Use one Cloudflare Tunnel for the two matches and their room directory on the host. Players can still play solo when the Mac is offline.

| Address | Purpose |
| --- | --- |
| `counter-strike.community/` | Game downloads, solo play and the server browser |
| `api.counter-strike.community/v1/rooms` | HTTPS room directory |
| `api.counter-strike.community/v1/community` | [Votes, stars and GitHub sign-in](ratings.md) |
| `api.counter-strike.community/v1/play/classic` | Classic secure WebSocket |
| `api.counter-strike.community/v1/play/quickdraw` | Quickdraw secure WebSocket |
| `counter-strike.community` | Official game browser |

The tunnel name `example-game-tunnel` is a placeholder. For an existing deployment use its actual name and private config path throughout. Use a **locally managed tunnel** for these instructions. The repo supplies its routing rules. This procedure needs access to the Cloudflare zone and the GitHub repository settings. Keep the Cloudflare certificate, tunnel JSON and tokens on the Mac. No Cloudflare credentials go into GitHub Actions or the game.

## Check Namecheap first

Compare the current result with the pair on the Cloudflare zone Overview.

```sh
dig +short NS counter-strike.community
```

If they match and Cloudflare shows **Active**, skip directly to step 1. Leave registration and renewal at Namecheap. Manage DNS in Cloudflare. You do not need a registrar transfer, a home IP address or port forwarding.

Only if delegation is missing, follow [Cloudflare's full setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) and [Namecheap's nameserver instructions](https://www.namecheap.com/support/knowledgebase/article.aspx/767/10/how-to-change-dns-for-a-domain/).

1. In Cloudflare add the existing domain, choose a plan and check imported DNS records against the previous provider. Preserve mail, verification and website records. Save a copy of the old settings.
2. Before changing providers, check DNSSEC. If enabled, follow Cloudflare's migration procedure for the existing DS record to avoid breaking resolution.
3. In Namecheap open **Domain List → Manage → Domain → Nameservers → Custom DNS**. Enter the two nameservers assigned to this zone by Cloudflare, one per line. Save with the green checkmark.
4. Wait for **Active** and verify with the command above. Re-enable DNSSEC through Cloudflare and publish the new DS at the registrar if you disabled it during migration.

## What goes live

Pages periodically reads the room list and opens a secure WebSocket when someone joins. The host runs both simulations. The separate development directory on port 8088, its database and its own GitHub login stay private. Fork discovery continues to use GitHub. Do not point the tunnel at the repository, database or development directory.

## 1. Check the domain and install the connector

In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **counter-strike.community**. Check that the zone is **Active**, Universal SSL covers the API hostname, and **Network → WebSockets** is on. Under **DNS → Records**, look for a record named `api`. If one exists, check its purpose before changing it. Leave the existing root, mail and verification records alone.

Open Terminal in the repository. The commands below use Homebrew's binary explicitly so an older copy earlier on the shell path cannot take precedence.

```sh
# Start in the repository root
if brew list --versions cloudflared >/dev/null 2>&1; then
  brew upgrade cloudflared
else
  brew install cloudflared
fi
CF="$(brew --prefix)/bin/cloudflared"
"$CF" --version
```

Keep this terminal open for the tunnel. If you start a new shell, repeat the cd and CF assignment. See [Cloudflare updates](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/update-cloudflared/) and [WebSocket settings](https://developers.cloudflare.com/network/websockets/).

## 2. Authorize Cloudflare and create the tunnel once

```sh
"$CF" tunnel login
"$CF" tunnel list
```

In the browser, sign in and authorize **counter-strike.community**. If the list already contains a locally managed tunnel for this project and you have its credentials JSON, reuse it. Otherwise run the following once.

```sh
"$CF" tunnel create example-game-tunnel
```

Copy the tunnel UUID from the output. The login certificate is normally in `~/.cloudflared/cert.pem`. The connector uses the narrower `~/.cloudflared/<UUID>.json` file. See [Cloudflare's local tunnel guide](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/create-local-tunnel/).

## 3. Generate a private config for live matches only

Replace YOUR-TUNNEL-UUID with the UUID from step 2, then paste the block into Terminal. It uses the [repo template](../cloudflared.example.yml), refuses to overwrite an existing private config.

```sh
TUNNEL_ID='YOUR-TUNNEL-UUID'
CONFIG="$HOME/.cloudflared/example-game-tunnel.yml"
python3 - "$TUNNEL_ID" "$CONFIG" <<'PY'
from pathlib import Path
from uuid import UUID
import os, sys
tunnel = str(UUID(sys.argv[1]))
config = Path(sys.argv[2])
credentials = config.parent / (tunnel + '.json')
if not credentials.is_file():
    raise SystemExit('Missing tunnel credentials at ' + str(credentials))
template = Path('cloudflared.example.yml').read_text()
rules = template[template.index('  - hostname: api.counter-strike.community'):]
os.umask(0o077)
with config.open('x') as out:
    out.write(f'tunnel: {tunnel}\ncredentials-file: {credentials}\ningress:\n{rules}')
print(config)
PY
```

Validate the routing before adding DNS.

```sh
"$CF" tunnel --config "$CONFIG" ingress validate
for route in /v1/rooms /v1/community /v1/play/classic /v1/play/quickdraw /auth/me; do
  "$CF" tunnel --config "$CONFIG" ingress rule "https://api.counter-strike.community$route"
done
```

Expect ports **8093** twice, **8911**, **8912**, then **http_status:404**. Keep the `httpHostHeader` overrides. The servers check those headers. Do not forward router ports or expose the LAN directory, preview, database or the sign-in of the local directory. See [ingress rules](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/configuration-file/).

## 4. Switch the Mac from preview to public mode

Open a **second terminal**. Check for players before stopping an existing preview.

```sh
# Start in the repository root
curl -sS http://127.0.0.1:8093/v1/rooms
lsof -nP -iTCP:8093 -sTCP:LISTEN
```

If the directory is offline, start the service below. If the preview is running, wait for both rooms to be empty. Stop `npm run dev:live` with Control-C in its original terminal. If you cannot access that terminal, use the PID shown by lsof. Check `ps -p PID -o command=` and only use `kill -TERM PID` if the command is this project's `node live.mjs --preview`. Replace PID with the number. The preview and public services use the same ports.

For a fresh clone, install Node 22.13+ and run `npm ci` and `npm run install:game` once. Use the same revision as the Pages client. Start the match service and keep this terminal open.

```sh
npm run live:public
```

Back in the **first terminal**, verify that the service accepts requests from the official browser.

```sh
curl -i -H 'Origin: https://counter-strike.community' http://127.0.0.1:8093/v1/rooms
```

Expect HTTP 200, an allow-origin header for `https://counter-strike.community` and both room IDs. Wait a few seconds for the first occupancy reports. This service does not need PostgreSQL. A GitHub OAuth app is only needed [for votes](ratings.md). Guest rooms are public. Before inviting players, set appropriate Cloudflare request and connection limits for the API hostname. Browser origin checks do not authenticate players.

## 5. Connect the API hostname

In the **first terminal**, create the DNS route once and start the connector.

```sh
"$CF" tunnel route dns "$TUNNEL_ID" api.counter-strike.community
"$CF" tunnel --config "$CONFIG" run "$TUNNEL_ID"
```

The DNS command creates a record pointing to the tunnel. If a record conflicts, inspect it instead of forcing an overwrite. See [DNS routes](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/dns/).

In a **third terminal**, test through Cloudflare.

```sh
dig +short api.counter-strike.community
curl -i -H 'Origin: https://counter-strike.community' https://api.counter-strike.community/v1/rooms
curl -i https://api.counter-strike.community/auth/me
```

The rooms URL should return HTTP 200 with JSON. The auth URL should return HTTP 404. The API hostname's root path also returns 404 by design. Leave both long-running terminals open.

### Test the tunnel before enabling Pages

On the host Mac with empty test rooms and Playwright Chromium installed, run the following commands from the official checkout.

```sh
LIVE_MATCHES=true npm run build
npm run test:live -- --tunnel
```

The test browser serves the local artifact at the expected Pages origin for this run only. Room discovery and both game connections travel through the real Cloudflare routes. The test joins two clients in each mode and checks occupancy and release. It skips the ten-seat stress test. The temporary build flag leaves GitHub settings unchanged. Follow up with a second device after deployment.

## 6. Enable Live matches on GitHub Pages

1. Open [Actions variables](https://github.com/counter-strike-community/server-browser/settings/variables/actions). Create a repository **variable** named `LIVE_MATCHES` with the lowercase value `true`.
2. Open [Check and publish Pages](https://github.com/counter-strike-community/server-browser/actions/workflows/pages.yml). Choose **Run workflow → main → Run workflow**.
3. After deployment, open [the browser](https://counter-strike.community/) and choose **Play** on Classic. Create a public match in its lobby using **Multiplayer → Public**. Join from the Multiplayer tab on another device over cellular. Check that the directory updates and both seats reopen when you leave. Repeat with Quickdraw and confirm a hit appears on the second device.

The setting is read at build time. Changing it requires a new deployment. See [GitHub Actions variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables).

## 7. Website DNS

The [official site](https://counter-strike.community/) uses a GitHub Pages custom domain. The root and www web records point directly to Pages. Keep the API subdomain proxied through its tunnel. See [website DNS and rollback](domain.md) before changing any records.

## Optional TURN relay

Friends rooms already work with direct WebRTC and the existing WebSocket relay. If you want an additional WebRTC path for restricted networks, review provider costs and connection limits first. Follow [Cloudflare’s TURN credential guide](https://developers.cloudflare.com/realtime/turn/generate-credentials/) to create a dedicated TURN key. The tunnel authorization is separate.

On the API machine, store only the TURN key ID and its generation token in the ignored .env.local file. Use the narrow TURN credential token. Never put either value in Pages, a fork, the client or a public issue.

```dotenv
TURN_KEY_ID=
TURN_KEY_API_TOKEN=
PEER_METRICS=true
```

Once rooms are empty, start the service with the private environment file.

```sh
chmod 600 .env.local
npm run live:public
```

The public launcher reads .env.local when present. Keep it on the API machine only and provision it separately when moving machines. Local preview uses the standard STUN and WebSocket paths.

To verify a deployed TURN setup, run the following from a checkout with Playwright Chromium installed. This sends real traffic through Cloudflare and may incur usage charges. Run on demand rather than in CI.

```sh
npm run test:peers -- --deployed --turn
```

The test forces both browsers to use TURN and checks their selected ICE candidate pairs and bidirectional motion messages in both games. It also closes the WebRTC connection to exercise WebSocket fallback. For ordinary play, choose **Try direct** to let WebRTC choose its route. **Relay only** uses the separate WebSocket service.

The API requests temporary ICE credentials for direct mode, limited to 24 issuance attempts per minute per process with a one-hour lifetime. Guests can see their temporary credentials. Set account budget alerts and limit upgrade requests at the edge before enabling this on an anonymous public service. Remove both TURN variables and restart to disable issuance. The built-in WebSocket relay stays available on provider errors. Relay-only mode skips WebRTC entirely.

With PEER_METRICS enabled, the service logs aggregate socket counts and application payload bytes per minute. Incoming and outgoing include signaling. Relayed bytes count outgoing motion and snapshot packets carried by WebSocket. Direct traffic and TURN usage are outside these counters. Check the provider dashboard for actual TURN usage.

## Move the host to another computer

Keep the same public API hostname, tunnel UUID and Pages deployment. This is a planned handoff with a short interruption. Two computers running separate match processes behind the same tunnel can send players to different matches.

1. On the new machine, install Node 22.13+ and cloudflared. Check out the same commit. Bring `.env.local` and [a backup of `community.db`](ratings.md#set-it-up-on-the-match-host) over privately to keep the votes. Run `npm ci` and `npm run install:game`. Run `npm run live:public` under an unprivileged service account and repeat the local checks in step 4. Leave its connector stopped.
2. Transfer only the tunnel's UUID JSON and private YAML over a secure channel. Keep the account certificate on the administration Mac. Restrict both files to the service account, update the absolute credentials path and validate the new config with step 3's ingress checks.
3. Wait for both rooms to empty. Stop the Mac connector, then start the new connector using the same UUID and its private config. Skip tunnel creation and DNS registration. Repeat the public checks in steps 5 and 6. If they fail, stop the new connector before restarting the Mac connector.
4. Configure automatic startup for the match service and connector on the new computer. Verify a reboot, then retire the old match service. The rooms are in memory. Solo progress stays on each player's device.

## Restart, troubleshoot or roll back

- **After a restart** run `npm run live:public` from the repo. In another terminal run `"$(brew --prefix)/bin/cloudflared" tunnel --config "$HOME/.cloudflared/example-game-tunnel.yml" run example-game-tunnel`. Use the actual tunnel name if you reused one. Do not repeat login, creation or DNS routing. The Mac must stay awake and online. For unattended use, supervise both processes.
- **No DNS answer** Check the API record, the selected zone and DNS propagation.
- **Cloudflare 1033 or 502** Check the connector and confirm the three services are listening on the same Mac. Retry the local rooms curl before debugging the public URL.
- **403 or failed joins** Check public mode, the exact Pages origin, the host overrides and WebSockets. Check for edge challenges or access policies blocking the browser. A directory response alone does not prove that both game sockets work.
- **No Multiplayer rooms** Confirm the repository variable is exactly `true`, rerun the workflow and reload the deployed page.
- **Rollback** Stop the tunnel with Control-C to disconnect public access. Remove the variable and redeploy Pages to hide live controls. Stop the public match process before restarting `npm run dev:live`. Solo games stay available.

The two stock rooms and eligible community drills share the same three routes. Public OAuth, rankings, arbitrary community hosts and third-party server registration remain separate work.
