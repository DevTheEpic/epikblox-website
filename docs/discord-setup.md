# Discord account linking

The website includes real Discord OAuth linking. No Discord client credentials
are stored in the repository, browser bundle, or app. The initial deployment
leaves enforcement off until the owner configures and checks authorization.

1. Create or open the EpikBlox application in the Discord Developer Portal.
2. Under OAuth2, register this exact redirect URI:

   `https://epikblox-website.justusguy421.workers.dev/api/account/discord/callback`

3. Add these **runtime** settings to the Cloudflare Worker, then deploy the settings:

   | Setting | Type | Value |
   | --- | --- | --- |
   | `DISCORD_CLIENT_ID` | Variable | The application's numeric client ID |
   | `DISCORD_CLIENT_SECRET` | Secret | The application's OAuth2 client secret |
   | `DISCORD_REQUIRED` | Variable | `false` during setup; `true` after the test below |

4. On the live website, sign in, accept the updated Terms, open My Account,
   enter the current EpikBlox password and any required authenticator code,
   and choose Connect Discord. Authorize the `identify` scope. Check that the
   correct Discord username appears back in My Account.
5. Confirm Disconnect works and that connecting again works. Only then set
   `DISCORD_REQUIRED` to the exact string `true` and redeploy the Worker settings.

Do not place the client secret in a public variable, HTML file, build argument,
commit, or chat message. A Discord bot token and Rich Presence application ID
are not a substitute for the OAuth client secret and registered redirect.

The apps open this account task in the device browser. Sign into the same
EpikBlox account there; no session credential is handed to Discord. Returning
to the app refreshes the account's shared connection state. Older app builds
may need an update or a manual visit to the website Account page.

## Access behavior

- Agreement version `2026-10-12` is required for game tickets, Build, and forum
  posting. Reject removes the current session and records no new acceptance.
- Once Discord enforcement is enabled, missing connections suspend those
  features. Account settings, legal pages, sign-out, and appeals remain reachable.
- Multiplayer rechecks the same account API, covering direct WebSocket and
  HTTPS/proxy connections. There is no separate Render Discord secret to set
  for the current server, whose account authority is Cloudflare.
- A provider outage does not turn off an enabled requirement. Set the flag to
  `false` deliberately if a temporary rollout rollback is necessary.
- Discord identities remain associated with their original EpikBlox account
  after unlinking, so unlink/relink cannot transfer a banned identity to an alt.
  The same account can reconnect it or choose another identity. Privacy requests
  concerning retained associations require maintainer review.
- Disconnecting never clears moderator-issued account or IP bans.

## Storage and operational review

`discordLinkStates` contains hashed, session-bound, single-use state with a
10-minute TTL. `discordIdentities` reserves each ID to its original account.
The current `users.discord` record contains only ID, username and link time.
No access/refresh tokens are persisted; temporary grants are revoked after use.
`policyAcceptances` preserves versioned acceptance receipts.

The implementation creates required indexes before a link change. An index or
transaction failure does not grant access or partially transfer a Discord ID.
Do not remove identity reservations to work around an active moderation ban.

The Terms and Privacy Policy are specific to the implemented features and use
the existing published maintainer contact. Have the operator's legal adviser
review age eligibility, lawful bases, retention and contact requirements for
the actual audience and jurisdictions. An age checkbox or Discord link does
not provide verified parental consent or establish COPPA compliance.

References: [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2),
[Discord age requirements](https://support.discord.com/hc/en-us/articles/360040724612-Why-is-Discord-asking-for-my-birthday),
[FTC COPPA guidance](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions).
