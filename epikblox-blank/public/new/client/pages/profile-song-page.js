// /pages/profile.js
import { setupProfileDetails } from "/new/client/profile-details.js";
import { mountProfileSong } from "/profile-song.js?v=2";
import { dateText } from "/new/client/site.js?v=build-59";
import { paintAvatar } from "/avatars.js?v=build-59";
import { $, element, api } from "/new/client/pages/community.js";
import { getSession } from "/new/client/site.js?v=build-59";
import { renderProfileStats } from "/profile-stats.js?v=1";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
var playerId = __epikCopyPathname.match(/^\/users\/([1-9][0-9]*)\/?$/)?.[1];
async function load() {
  try {
    if (!playerId) throw new Error("Choose a player from the Members page to view their profile.");
    const { player, gameplayStats, profileSong, profileSongEditable } = await api("/api/users/" + playerId);
    renderProfileStats(document, gameplayStats);
    setupProfileDetails(player);
    document.title = player.username + " \u2013 EpikBlox";
    $("player-name").textContent = player.username;
    $("player-number").textContent = "Player #" + player.playerId;
    $("joined").textContent = dateText(player.joinedAt);
    $("membership").textContent = player.isAlphaUser ? "Alpha Player" : "Player";
    $("profile-avatar").alt = player.username + "'s character";
    const head = document.querySelector(".profile-avatar-thumb");
    if (head) paintAvatar(head, player.bodyColors, player.username, player.material, player.equippedItems, player.face, "headshot");
    paintAvatar($("profile-avatar"), player.bodyColors, player.username, player.material, player.equippedItems, player.face);
    if (!$("profile-badges")) {
      const panel = element("section", "community-panel profile-badges-panel"), heading = element("h2", "community-bar", "Badges"), list = element("ul", "profile-badges"), empty = element("p", "empty-state", "This player has not earned any badges yet.");
      heading.id = "badges-heading";
      list.id = "profile-badges";
      empty.id = "no-badges";
      panel.setAttribute("aria-labelledby", heading.id);
      panel.append(heading, list, empty);
      $("profile").append(panel);
    }
    const badges = player.badges || [];
    $("profile-badges").replaceChildren();
    for (const badge of badges) {
      const item = element("li", "profile-badge"), image = element("img");
      image.src = badge.image;
      image.alt = badge.name;
      image.width = 64;
      image.height = 64;
      const name = element("strong", "", badge.name), description = element("span", "", badge.description);
      item.append(image, name, description);
      $("profile-badges").append(item);
    }
    $("no-badges").hidden = Boolean(badges.length);
    $("profile").hidden = false;
    $("profile-status").textContent = "";
    const slot = element("div");
    slot.id = "profile-song-mount";
    const bioSection = document.querySelector("#about .profile-bio");
    if (bioSection) bioSection.after(slot);
    else $("profile").append(slot);
    mountProfileSong({ container: slot, menu: () => document.querySelector("#profile .friend-options-items"), song: profileSong || null, canEdit: Boolean(profileSongEditable) });
    const button = $("add-friend"), session = await getSession();
    if (!session.loggedIn || Number(playerId) === session.playerId) {
      button.hidden = true;
      return;
    }
    let friendship = await api("/api/friends?playerId=" + playerId);
    const paintFriend = () => {
      button.textContent = { none: "Add Friend!", outgoing: "Cancel Request", incoming: "Accept Friend Request", friends: "Remove Friend" }[friendship.relationship];
    };
    paintFriend();
    button.onclick = async () => {
      button.disabled = true;
      try {
        friendship = await api("/api/friends", { playerId: Number(playerId), requestId: friendship.requestId, action: { none: "request", outgoing: "cancel", incoming: "accept", friends: "remove" }[friendship.relationship] });
        paintFriend();
        $("profile-status").textContent = friendship.relationship === "outgoing" ? "Friend request sent." : "";
      } catch (error) {
        $("profile-status").textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
  } catch (error) {
    if (error.status === 404) {
      location.replace("/404");
      return;
    }
    $("profile-status").textContent = error.message;
  }
}
load();

