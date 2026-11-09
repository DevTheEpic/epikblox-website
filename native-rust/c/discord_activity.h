#ifndef EPIKBLOX_DISCORD_ACTIVITY_H
#define EPIKBLOX_DISCORD_ACTIVITY_H
/* No game, place, account, activity timer or join data is transmitted. */
#define EPIK_DISCORD_APP "1563767870075314176"
#define EPIK_DISCORD_ART "https://epikblox-website.justusguy421.workers.dev/assets/branding/epikblox-presence-v2.png"
#define EPIK_DISCORD_ROLE(role) "{\"type\":0,\"name\":\"EPIKBLOX\",\"details\":\"" role "\",\"status_display_type\":0,\"assets\":{\"large_image\":\"" EPIK_DISCORD_ART "\",\"large_text\":\"EPIKBLOX\"}}"
#define EPIK_DISCORD_ACTIVITY EPIK_DISCORD_ROLE("Player")
#endif
