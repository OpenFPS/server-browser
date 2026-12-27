# Counter-Strike Community server browser

The site at [counter-strike.community](https://counter-strike.community/): the server browser, live match directory, friends signaling and relay, sign-in and release review.

**Want to make a mod?** Fork [the game](https://github.com/counter-strike-community/game) instead. This repository runs the official site and is not meant for forking.

![Classic and Quickdraw with server filters](docs/screenshots/browser.jpg)

## How it fits together

- `game/` is a submodule pinned to one exact commit of the game. The site publishes that commit's engine and both of its games.
- Shared rules such as release checks, preset limits and room links are imported from `game/pages/`, so there is only one copy.
- Repository names and addresses are in `game/pages/project.js`.

## Run it locally

```sh
git clone --recurse-submodules https://github.com/counter-strike-community/server-browser.git
cd server-browser
npm ci
npm run install:game
npm run dev:live
```

Open [http://127.0.0.1:8091/](http://127.0.0.1:8091/).

## Update the official game

```sh
git -C game fetch origin
git -C game checkout --detach origin/main
git switch -c update-game
git commit -m "Update the game" game
```

Push the branch and open a pull request. Every test runs against the new pin, and CI refuses a commit that isn't on the game's `main`.

[Development](docs/development.md) · [Live matches](docs/live-matches.md) · [Votes and moderation](docs/ratings.md) · [Cloudflare](docs/cloudflare.md) · [Domain](docs/domain.md) · [License](LICENSE) · [Licensing and distribution](LICENSING.md)
