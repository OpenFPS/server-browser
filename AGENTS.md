# Working on the server browser

This repository builds and runs counter-strike.community. Read [README.md](README.md) for the layout.

- Never edit files in `game/`. Change them in [the game repository](https://github.com/counter-strike-community/game), then move the pin here in its own pull request.
- Node code imports shared rules from `./game/pages/`. `pages/build.mjs` rewrites those imports for the published site, where the files sit side by side.
- Treat fork metadata as untrusted data. Never import a fork's code, accept a destination from a listing or loosen the schema, digest, commit, origin or CSP checks.
- Keep OAuth credentials, `community.db`, the database password, TURN keys and tunnel files out of commits, logs and client bundles. Do not print invite fragments, reconnect tickets or SDP.
- Before a pull request, run `npm test`, `npm run build`, `npm run test:pages` and `npm run test:peer-seats`. For votes, run `npm run build:live` and `npm run test:ratings`. For live room changes, also run `npm run dev:live` with `npm run test:live` against empty local rooms.
- `LICENSE` and `LICENSING.md` are copies of the game's. A test fails if they drift.
