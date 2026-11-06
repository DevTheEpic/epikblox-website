var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/community-game-page.js
var community_game_page_exports = {};
__export(community_game_page_exports, {
  communityGamePage: () => communityGamePage
});
module.exports = __toCommonJS(community_game_page_exports);

// src/site-presentation.js
var behaviorAssets = '<script type="module" src="/discord-play-prompt.js?v=1"></script><link rel="stylesheet" href="/site-controls.css?v=1"><script type="module" src="/presence.js"></script><link rel="stylesheet" href="/theme-toggle.css?v=1"><link rel="stylesheet" href="/rating-colors.css?v=1"><script src="/app-context.js?v=halloween-2"></script><script src="/app-updates.js?v=1" defer></script><link rel="stylesheet" href="/policy.css?v=1"><script type="module" src="/policy-notice.js?v=1"></script>';
var iconAssets = '<link rel="stylesheet" href="/site-icons.css?v=1"><script src="/site-icons.js?v=1" defer></script>';
var fontAssets = '<link rel="preload" href="/font.ttf" as="font" type="font/ttf" crossorigin><link rel="stylesheet" href="/epikfont.css"><link rel="stylesheet" href="/responsive.css">';
var gamePresentationAssets = '<script type="module" src="/presence.js"></script><script src="/app-context.js?v=halloween-2"></script><link rel="stylesheet" href="/site-2011.css?v=1"><link rel="stylesheet" href="/site-halloween.css?v=2">' + iconAssets + '<script src="/app-updates.js?v=1" defer></script><link rel="stylesheet" href="/policy.css?v=1"><script type="module" src="/policy-notice.js?v=1"></script>' + fontAssets;
var retiredPresentationAssets = behaviorAssets + '<link rel="stylesheet" href="/site-2011.css?v=1"><link rel="stylesheet" href="/classic-theme.css?v=1">' + iconAssets;
var newPresentationAssets = '<script src="/new/theme.js?v=2016-2"></script><link rel="stylesheet" href="/new/fonts.css">' + behaviorAssets + iconAssets + '<link rel="stylesheet" href="/responsive.css"><link rel="stylesheet" href="/new/site-2016.css?v=1"><link rel="stylesheet" href="/new/site-2016-nav.css?v=1"><script type="module" src="/new/navigation-context.js"></script>';
var presentationAssets = newPresentationAssets;

// src/community-game-page.js
var escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function communityGamePage(game, { app = false } = {}) {
  const name = escape(game.name), author = escape(game.creator), id = escape(game.ratingId);
  const play = '<a href="' + escape(game.playURL) + '" class="classic-play" data-play-button data-no-icons aria-label="Play in EpikBlox Client" title="Play in EpikBlox Client">Play</a><p>Launches in EpikBlox Client.</p>';
  const ratingButtons = [["like", "happy", "Like"], ["dislike", "sad", "Dislike"]].map(([button, face, label]) => '<button id="' + button + '" type="button" aria-pressed="false" disabled><svg class="rating-thumb ' + (face === "sad" ? "down" : "") + '" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M2 10h4v12H2zm6 12V10l6-8c2 0 3 1 2 4l-1 4h5c2 0 3 1 2 3l-2 7c0 1-1 2-3 2z"/></svg>' + label + ' <span id="' + button + '-count">\u2014</span></button>').join("");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + name + ' \u2013 EpikBlox</title><link rel="icon" href="/Epic.ico"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/classic-site.css?v=2">' + presentationAssets + '</head><body><div id="shared-header"></div><main class="site-main classic-page"><nav class="classic-breadcrumb" aria-label="Breadcrumb"><a href="/games">Games</a> &gt; ' + name + '</nav><div id="ItemContainer"><section id="Item" aria-labelledby="game-title"><h1 id="game-title">' + name + '</h1><div id="Details"><div class="place-preview"><div id="Thumbnail_Place"><a href="' + game.thumbnail + '" target="_blank" rel="noopener" aria-label="View full map preview"><img class="place-art" src="' + game.thumbnail + '" width="420" height="260" alt="' + name + ' map"></a></div><div id="Actions_Place">' + play + '</div></div><section id="Summary" aria-label="Game information"><h2>Game Details</h2><p class="game-activity" data-player-count="' + id + '">Loading active players\u2026</p><dl><dt>Game</dt><dd>' + name + "</dd><dt>Category</dt><dd>Player-made</dd><dt>Platform</dt><dd>EpikBlox app</dd><dt>Author</dt><dd>" + (game.creatorId ? '<a href="/users/' + game.creatorId + '">' + author + "</a>" : author) + '</dd><dt>Description</dt><dd>No description.</dd></dl></section></div></section><aside class="place-sidebar"><h2>More Games</h2><p><a href="/games">Browse all games</a></p><p><a href="/parents/guide">Player guide</a></p></aside></div><section class="game-rating" id="game-rating" data-game="' + id + '" aria-labelledby="rating-title"><h2 id="rating-title">Player Rating</h2><div class="rating-summary"><strong id="rating-score">Loading\u2026</strong><span id="rating-faces" class="rating-faces" aria-hidden="true"></span><span id="vote-count"></span></div><div class="vote-actions">' + ratingButtons + '<button id="remove-vote" type="button" hidden>Remove vote</button><button id="rating-retry" type="button" hidden>Try again</button></div><p id="rating-status" class="status" role="status"></p><p id="rating-login" hidden><a href="/login">Log in</a> to rate this game.</p></section><section class="classic-controls"><h2>How to Play</h2><p>Use W, A, S, and D to move, Space to jump, and hold the right mouse button to turn the camera. On a touch screen, use the on-screen controls.</p></section></main><script src="/shared-header.js" defer></script><script type="module" src="/site.js"></script><script type="module" src="/pages/game.js?v=2"></script></body></html>';
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  communityGamePage
});
