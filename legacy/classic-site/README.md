# Classic catalog, games, parents, and journal

These pages adapt historical client-side layouts for EpikBlox. They are not an
untouched Roblox site or recovered Roblox backend. Accounts and games still use
EpikBlox's current services.

## Page sources

SunnyAero3's [SunnyBlox2008](https://github.com/SunnyAero3/SunnyBlox2008/tree/9ec57a772dcbf95f7f07afccf129da7531b6a244)
preserves Catalog.html, Games.html, Parents.html, and ALLCSS.css. Its README
credits the Internet Archive and Robloxopolis. The preserved HTML has 2008
copyright text and ASP.NET-era markup, but the mirror also has later edits.
Direct archive access was unavailable during this work; exact byte-for-byte
identity with a particular 2008 capture was not independently established.

CatalogContainer, DisplayFilters, Assets, GamesContainer, GameThumbnail,
GameDetails, and ParentsContainer preserve the historical page structure.
Selected CatalogContainer, GamesContainer, and ItemContainer CSS declarations
were retained in classic-site.css, scoped to .classic-page. Responsive sizing,
labels, accessible forms, search, and real EpikBlox links are new adaptations.
The catalog intentionally contains zero items. The ItemContainer game-detail
HTML is reconstructed around preserved CSS; original detail-page HTML was not
recovered. Existing EpikBlox game artwork is retained.

The news layout comes from the preserved [2008 Developers' Journal](https://github.com/SunnyAero3/blog.sunnyblox2008/tree/9734c3685c346bf0dcbf825a6785f463d7937828).
Its index contains July 2008 articles and a WordPress 2.5.1 generator tag. The
Earth 1.0 theme by Your Index / 2yi.net supplies the CSS and six local theme
images. The original attribution is retained in classic-news.css and the
journal footer. Selectors are scoped/renamed and a responsive layout is added.
EpikBlox's existing September 12 news post is preserved; old Roblox articles
are not presented as current EpikBlox news.

The six parents illustrations are preserved image files from the same page
mirror. The hub keeps the historical two-column, six-topic layout. Its articles
describe current EpikBlox features; old subscriptions, certification badges,
testimonials, and safety guarantees are not represented as EpikBlox services.

## Rating faces and behavior

Classic smiley GIFs are preserved by [Rowbringer/rbxt-site](https://github.com/Rowbringer/rbxt-site/tree/ae8e4f08b29eeaa66bebecf711818af71ef2c88f)
under Forum/skins/default/images/emotions: emotion-1 (happy), emotion-6 (sad),
and emotion-8 (neutral). The mirror's MIT license is included beside this file.
They were forum emoticons; their use for game voting is an EpikBlox adaptation.
No claim is made that these images were Roblox's original voting buttons.

MongoDB game_ratings uses a unique document ID derived from game ID and the
authenticated account ID. Repeated votes replace the same document; changing
or removing a vote updates its value. Public responses expose only aggregate
counts and the requesting user's choice. Writes require same-origin JSON and
an authenticated session. The score is ceil(10 * likes / (likes + dislikes));
zero votes displays Not rated yet. Removing a vote stores zero and excludes
that record from totals.

All included image URLs and SHA-256 hashes are recorded in
epikblox-blank/public/assets/classic-site/sources.json. Images are hosted locally.
Historical tracking, advertisements, viewstate, postback scripts, external
login forms, and third-party executable code are not included. Third-party
materials remain subject to their owners' rights; this document grants no
additional rights. Original EpikBlox changes remain in the public repository.
