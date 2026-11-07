import {presentationAssets} from './site-presentation.js';
import {recoveryAdminPanel109,recoveryAssets109} from './discord-recovery-presentation109.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function renderAdminPage(user,{manageSignups=false}={}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Administration - EpikBlox</title><link rel="icon" href="/Epic.ico">
${manageSignups?'<link rel="stylesheet" href="/admin-signups108.css?v=108">':''}<link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/admin.css?v=4">
<script src="/shared-header.js?v=3" defer></script>${presentationAssets}${manageSignups?recoveryAssets109:''}</head>
<body class="admin-page"><a class="skip-link" href="#admin-main">Skip to administration</a>
<div id="shared-header"><a href="/home">EpikBlox Home</a></div>
<main id="admin-main" class="site-main admin-main" data-panel="accounts-section">
  <header class="admin-heading"><div><p class="admin-eyebrow">EPIKBLOX · ADMINISTRATION</p><h1>Admin</h1><p>Choose a section, then select a player or item.</p></div><div class="admin-session"><p id="identity">Signed in as ${escape(user.username)}</p><button id="refresh-dashboard" type="button" disabled>Refresh</button><small id="updated">Loading dashboard…</small></div></header>
  <nav class="admin-nav" aria-label="Administration sections"><a href="#overview">Overview</a>${manageSignups?'<a href="#signup-controls108">Signups</a><a href="#discord-recovery-admin109">Discord recovery</a>':''}<a href="#accounts-section">Accounts</a><a href="#reports-section" id="reports-link" hidden>Player reports</a><a href="#appeals-section" id="appeals-link" hidden>Appeals</a><a href="#bans-section" id="bans-link" hidden>Active bans</a><a href="#staff-section" id="staff-link" hidden>Administrators</a><a href="#history-section" id="history-link" hidden>History</a><a href="#faces-section" id="faces-link" hidden>Faces</a><a href="#creations-section" id="creations-link" hidden>Creations</a><a href="#cleanup-section" id="cleanup-link" hidden>Bot cleanup</a></nav>
  <p id="status" class="admin-notice" role="status" aria-live="polite">Loading your admin permissions…</p>
  <section id="overview" aria-label="Community overview" class="admin-overview">
    <article class="admin-stat stat-blue"><p>Registered accounts</p><strong id="metric-users">—</strong><small>All EpikBlox accounts</small></article>
    <article class="admin-stat stat-red"><p>Active bans</p><strong id="metric-bans">—</strong><small>Temporary and permanent</small></article>
    <article class="admin-stat stat-green"><p>Playing now</p><strong id="metric-online">—</strong><small id="live-state">Connecting to live games…</small></article>
    <article class="admin-stat stat-gold"><p>Actions today</p><strong id="metric-actions">—</strong><small id="actions-caption">Moderation activity · UTC</small></article>
  </section>
  ${manageSignups?'<section id="signup-controls108" class="admin-panel"><div class="admin-panel-title title-red"><h2>Signups</h2></div><div class="admin-panel-body"><p id="signup-state108" role="status" aria-live="polite">Checking signup status…</p><p class="admin-help">Disable new account creation during a raid. Existing accounts can still log in.</p><button id="signup-toggle108" type="button" class="btn-red" disabled>Loading…</button> <button id="signup-refresh108" type="button">Refresh status</button><p id="signup-feedback108" role="status" aria-live="polite"></p></div></section>':''}
  ${manageSignups?recoveryAdminPanel109:''}
  <div class="admin-columns">
    <section id="accounts-section" class="admin-panel"><div class="admin-panel-title"><h2>Find a player</h2><span>Player tools</span></div><div class="admin-panel-body">
      <form id="search"><label for="query">Exact username or player number</label><div class="admin-search"><input id="query" maxlength="20" required autocomplete="off" placeholder="Username or player #" disabled><button class="btn-blue" disabled>Find account</button></div></form>
      <div id="account-empty" class="admin-empty"><strong>Select a player to get started</strong><p>Search above, or choose Manage from the bans or administrator list.</p></div>
      <div id="account" hidden>
        <div class="account-heading"><div><h3 id="account-name"></h3><p id="account-number"></p></div><span id="account-badge" class="admin-badge"></span></div>
        <p id="account-state" class="account-state"></p><p id="account-protected" class="admin-notice notice-info" hidden></p>
        <div class="account-meta"><a id="profile-link" href="/members">View public profile</a><button id="account-history" type="button" class="button-link" hidden>View moderation history</button></div>
        <dl id="ban-details" class="ban-details" hidden><dt>Reason</dt><dd id="current-ban-reason"></dd><dt>Moderator note</dt><dd id="current-ban-note"></dd><dt>Ends</dt><dd id="current-ban-until"></dd></dl>
        <div class="admin-actions"><button id="unban" class="btn-green" hidden>Remove ban</button><button id="kick" class="btn-gold" hidden>Remove from current game</button></div>
        <form id="ban-form" class="admin-form-block" hidden><details><summary>Ban this player</summary><p class="admin-help">The player will see the reason and note in their ban letter.</p>
          <label for="reason-preset">Reason shortcut</label><select id="reason-preset"><option value="">Write a reason…</option>Spam or flooding</option><option>Harassment or bullying</option><option>Exploiting or cheating</option><option>Inappropriate content</option><option>Impersonation</option></select>
          <label for="reason">Reason shown in the ban letter</label><input id="reason" maxlength="160" required>
          <div class="field-heading"><label for="note">Moderator note</label><small id="note-count">0 / 1000</small></div><textarea id="note" maxlength="1000" rows="3" placeholder="Explain what happened and what the player needs to change."></textarea>
          <label for="duration">Ban length</label><select id="duration"><option value="3600">1 hour</option><option value="86400">1 day</option><option value="259200">3 days</option><option value="604800">7 days</option><option value="1209600">14 days</option><option value="2592000">30 days</option><option value="0">Permanent</option></select>
          <details class="ban-preview"><summary>Preview the ban letter</summary><div><h4>Account Banned</h4><p id="preview-name"></p><p id="preview-reason"></p><p id="preview-note"></p><p id="preview-duration"></p><p>You cannot play games while this ban is active.</p></div></details>
          <button class="btn-red">Review &amp; ban account</button></details>
        </form>
        <form id="permissions-form" class="admin-form-block" hidden><details><summary>Admin permissions</summary><p class="admin-help">Choose what this admin can do. Clear all permissions to remove admin access.</p><div id="permission-options" class="permission-grid"></div><button class="btn-blue">Save permissions</button></details></form>
      </div>
    </div></section>
    <aside class="admin-sidebar">
      <section class="admin-panel"><div class="admin-panel-title title-green"><h2>Live games</h2><span id="live-badge" class="admin-badge">Connecting</span></div><div class="admin-panel-body"><ul id="live-games" class="live-games"><li>Loading game activity…</li></ul><p class="admin-help">Player counts update while this page is open.</p></div></section>
      <section class="admin-panel"><div class="admin-panel-title title-gold"><h2>Your access</h2></div><div class="admin-panel-body"><p id="role-label"></p><div id="my-permissions" class="permission-tags"></div><p id="access-help" class="admin-help">Permissions are checked for every action.</p></div></section>
      <section class="admin-panel"><div class="admin-panel-title"><h2>Quick links</h2></div><nav class="admin-panel-body quick-links" aria-label="Admin quick links"><a href="/members">Browse members</a><a href="/forums">Visit the forums</a><a href="/games">Open the games page</a><a href="/account">My account</a></nav></section>
    </aside>
  </div>
  <section id="faces-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Faces</h2><span id="faces-count"></span></div><div class="admin-panel-body">
    <form id="face-form" class="admin-form-block"><h3>Add a face</h3><p class="admin-help">Use a square PNG or WebP up to 256 KB with a transparent background, like the default faces (256 × 256).</p>
      <label for="face-name">Face name</label><input id="face-name" maxlength="24" required autocomplete="off">
      <label for="face-file">Image</label><input id="face-file" type="file" accept="image/png,image/webp" required>
      <button class="btn-blue">Add face</button></form>
    <ul id="faces-list" class="admin-staff"></ul>
  </div></section>
  <section id="creations-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Creations</h2><span id="creations-count"></span></div><div class="admin-panel-body">
    <div class="history-filters"><div><label for="creations-kind">Type</label><select id="creations-kind"><option value="">All types</option><option value="song">Songs</option><option value="accessory">Accessories</option><option value="tshirt">T-Shirts</option><option value="shirt">Shirts</option><option value="pants">Pants</option></select></div><div><label for="creations-state">Status</label><select id="creations-state"><option value="">All</option><option value="visible">Visible</option><option value="removed">Removed</option></select></div><div><label for="creations-search">Find by name or creator</label><input id="creations-search" maxlength="50" type="search" placeholder="Search creations…"></div></div>
    <p id="creations-message" class="admin-help">Loading creations…</p><ul id="creations-list" class="admin-staff"></ul>
  </div></section>
  <section id="reports-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Player reports</h2><span>In-game reports</span></div><div class="admin-panel-body"><p id="reports-message">Loading reports…</p><div id="reports-list"></div><button id="reports-more" type="button" hidden>Load more reports</button></div></section>
  <section id="appeals-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Ban appeals</h2><span id="appeals-count"></span></div><div class="admin-panel-body">
    <div class="history-filters"><div><label for="appeals-filter">Status</label><select id="appeals-filter"><option value="open">Waiting / in review</option><option value="resolved">Resolved</option></select></div><div><label for="appeals-kind">Ban type</label><select id="appeals-kind"><option value="all">Account and IP bans</option><option value="account">Account bans</option><option value="ip">IP bans</option></select></div></div>
    <p id="appeals-message" role="status">Loading appeals…</p><div id="appeals-list"></div><button id="appeals-more" type="button" hidden>Load more appeals</button>
  </div></section>
  <section id="bans-section" class="admin-panel" hidden><div class="admin-panel-title title-red"><h2>Active bans</h2><span id="bans-count"></span></div><div class="admin-panel-body"><p id="bans-message" class="admin-help">Loading active bans…</p><div class="admin-table-scroll"><table class="admin-table"><caption class="sr-only">Currently banned accounts</caption><thead><tr><th scope="col">Player</th><th scope="col">Reason</th><th scope="col">Ban ends</th><th scope="col">Action</th></tr></thead><tbody id="bans"></tbody></table></div></div></section>
  <section id="staff-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Administrators</h2><span id="staff-count"></span></div><div class="admin-panel-body"><p id="staff-message" class="admin-help">Only an owner can grant or remove administrator permissions.</p><ul id="staff" class="admin-staff"></ul></div></section>
  <section id="history-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Moderation history</h2><button id="refresh-history" type="button">Refresh history</button></div><div class="admin-panel-body">
    <div class="history-filters"><div><label for="history-search">Find a player, moderator, or reason</label><input id="history-search" maxlength="100" type="search" placeholder="Filter the latest actions…"></div><div><label for="history-action">Action</label><select id="history-action"><option value="">All actions</option><option value="ban">Bans</option><option value="unban">Unbans</option><option value="kick">Game removals</option><option value="permissions">Permission changes</option><option value="creation">Creation moderation</option><option value="In-game admin">In-game admin actions</option></select></div></div>
    <p id="history-count" class="admin-help">Loading recent moderation…</p><ol id="history" class="admin-history"></ol>
  </div></section>
<section id="cleanup-section" class="admin-panel" hidden><div class="admin-panel-title"><h2>Bot account cleanup</h2></div><div class="admin-panel-body"><button id="scan-bots" type="button">Scan for bots</button><p id="cleanup-status" role="status"></p><ul id="cleanup-list"></ul><button id="delete-bots" type="button" class="btn-red" hidden>Delete bots</button></div></section>
</main><footer class="site-footer"><p>EpikBlox Administration · Keep moderation fair and explain your decisions.</p><a href="/home">Back to EpikBlox</a></footer>
<script type="module" src="/admin.js?v=6"></script>${manageSignups?'<script type="module" src="/admin-signups108.js?v=108"></script>':''}</body></html>`;
}
