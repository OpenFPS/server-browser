# Move the official browser to counter-strike.community

Keep the game on GitHub Pages and keep the match tunnel at `api.counter-strike.community`. Players will see the root domain in their address bar. This change applies only to the official repository. Published forks still use their default project URLs.

## Before switching

1. Back up the current Cloudflare DNS records and any redirect rules for the root hostname. Confirm the existing root service can be replaced. Leave mail, verification records and the API tunnel alone.
2. In the owner's [GitHub Pages account settings](https://github.com/settings/pages), add and verify `counter-strike.community`. In Cloudflare DNS, add the exact TXT record GitHub displays. Wait until GitHub verifies it and retain the TXT record. See [domain verification](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages).
3. Announce the change. Favorites and solo progress are browser storage tied to the original origin. They will not automatically appear on the new one. Plan an export and import feature before moving if continuity is needed.
4. Wait for games to finish. Save the current host startup command for rollback. The API accepts one configured site origin at a time.

## Switch the website

1. In [repository Pages settings](https://github.com/counter-strike-community/server-browser/settings/pages), enter `counter-strike.community` under **Custom domain** and save. Keep the Actions deployment workflow. This project does not use a CNAME file.
2. In Cloudflare DNS replace only conflicting root web records, including any old AAAA or flattened CNAME. Use four **DNS only** A records for `@`, one per address below. Remove any root redirect to the old project URL to avoid a loop. Check [GitHub's current DNS values](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) before saving.

```text
185.199.108.153
185.199.109.153
185.199.110.153
185.199.111.153
```

3. Wait for the Pages domain check and certificate. Enable **Enforce HTTPS** when available. Verify that opening the root loads the browser over HTTPS.
4. Stop the previous match service. Restart it with the new exact origin and persist the variable in the host's service configuration. Leave the connector running.

```sh
SITE_ORIGIN=https://counter-strike.community npm run live:public
```

5. Check the response below for HTTP 200 and an allow-origin header matching the new site. Open a game on one device and choose Multiplayer in its lobby to create a named room. Join from the Multiplayer tab on another device and test a private invite. Check both games. Confirm the old Pages URL redirects correctly.

```sh
curl -i -H 'Origin: https://counter-strike.community' https://api.counter-strike.community/v1/rooms
```

## Rollback

Restore the original root DNS and redirect settings, remove the repository custom domain and restart the host with the previous origin, which must also be listed in the game’s `pages/live.js`. Keep domain verification in place. Avoid leaving DNS records pointing to a Pages site after removing its domain.
