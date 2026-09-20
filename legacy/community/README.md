# Classic community pages

The forum table header rules, colors, and local GIF graphics are adapted from the
NOUNBLOX community-preserved forum skin at
https://github.com/dfhgjkjuegeyef-hash/2007-Roblox/tree/cf00e73b2091afb0b5a60a1aa8484011688bbfbb.
The repository describes itself as a 2009 revival, despite its repository name.
This is not original Roblox server code and is not presented as such.

Source files inspected:

- `Forum/Default.php`: forum grouping and classic table layout.
- `Forum/User/UserProfile.php`: character panel and forum activity layout.
- `forumsapi/skins/default/style/default.css`: table headers, borders, and row colors.
- `forumsapi/skins/default/images/`: seven unchanged GIF assets.

Credit: NolanWhy and 608 (backend and frontend edits), Catzlol (original website
owner), and the previous NOUNBLOX moderators. The archive README permits adaptation
with renamed branding, credit, and public modifications. EpikBlox's adaptations
are published in this repository. Original third-party assets remain subject to
their owners' rights; this document does not grant additional asset rights.

Exact image URLs and SHA-256 hashes are recorded in
`epikblox-blank/public/assets/community/sources.json`. Header and row styling in
`community.css` is adapted and scoped to these pages. EpikBlox's JavaScript API,
account authorization, MongoDB records, escaped DOM text, and responsive layout
replace the historical PHP implementation. No archived executable server code,
tracking, remote forms, credentials, or legacy authentication code is run.

## Stable player numbers

The new `users.playerId` field is separate from MongoDB `_id`. Existing users are
assigned increasing numbers ordered by `createdAt`, then `_id` to break ties.
`counters/player-ids-v1` and a partial unique playerId index serialize backfills
and registrations. Each transaction commits both the counter and user writes;
failed or duplicate-name registrations roll back their number allocation.
Existing numbers are never renumbered or reused. Existing sessions and forum
references retain their original MongoDB IDs. The initial assignment occurs on
the first authenticated community or account request after deployment.

Profiles expose username, player number, join date, character, alpha membership,
and forum activity only. Members and profile API reads retain the existing login
requirement. Passwords, session tokens, and balances are not exposed.
