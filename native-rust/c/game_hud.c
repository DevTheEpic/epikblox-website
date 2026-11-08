#include "place_lighting.h"
// Native presentation of game-ui-2017.js, game-ui-2017.css and core-ui-2017-port.js.
// UI coordinates are logical pixels, as in the original browser layout.
#include "input_edges.h"
#include "platform.h"
#include "raylib.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

extern int ep_hit(float, float, float, float);
extern float ep_measure(float, const char *);
extern void ep_picture(const char *, float, float, float, float, unsigned int, int);
extern void ep_label(float, float, float, float, const char *, unsigned int);
extern void ep_ui_clip(float, float, float, float);
extern void ep_ui_unclip(void);
extern void ep_audio_volume(float);
static char artwork[4096];
static int volume_step = 10;
static int roster_start;
typedef struct { const char *name; uint64_t player_id; int local; } HudPlayer;
typedef struct { uint64_t target; const char *reason; const char *note; } HudRequest;
typedef enum { PLAYERS, SETTINGS, REPORT, HELP, CAPTURE, CONFIRM_RESET, CONFIRM_LEAVE } MenuPage;
static uint64_t report_id;
static int reason;
static char report_note[1001];
static const char *const reasons[] = {"Swearing", "Inappropriate Username", "Bullying", "Scamming",
    "Dating", "Cheating/Exploiting", "Personal Questions", "Offsite Links"};
static MenuPage page;

void ep_hud_assets(const char *assets) {
    snprintf(artwork, sizeof(artwork), "%s/../ui/assets", assets);
}
void ep_hud_open(int help) {
    ep_focus(0);
    page = help ? HELP : PLAYERS;
    roster_start = 0;
    report_id = 0;
    reason = 0;
    report_note[0]=0;
}
static void image(const char *relative, float x, float y, float w, float h) {
    char file[4608];
    snprintf(file, sizeof(file), "%s/%s", artwork, relative);
    ep_picture(file, x, y, w, h, 0xffffffff, 0);
}
static int button(float x, float y, float w, float h, const char *label, int selected) {
    bool hover = ep_ui_hover(x,y,w,h);
    ep_rect(x, y, w, h, hover || selected ? 0x66686ddd : 0x45474bcc);
    ep_text(x + fmaxf(3, (w - ep_measure(18, label))/2), y + (h-18)/2, 18, label, 0xffffffff);
    return ep_hit(x, y, w, h);
}
static unsigned int health_color(float percent) {
    // Shepard interpolation from Topbar.lua; preserve its exact sample colors.
    const float points[] = {.1f, .5f, .8f};
    const int samples[][3] = {{255,28,0},{250,235,0},{27,252,107}};
    float sum[3] = {0}, weights = 0;
    percent = fminf(.8f, fmaxf(.1f, percent));
    for (int i = 0; i < 3; i++) {
        float d = percent - points[i];
        if (fabsf(d) < .00001f) return ((unsigned)samples[i][0]<<24) | ((unsigned)samples[i][1]<<16) | (samples[i][2]<<8) | 255;
        float weight = 1/(d*d);
        weights += weight;
        for (int c = 0; c < 3; c++) sum[c] += weight*samples[i][c];
    }
    return ((unsigned)roundf(sum[0]/weights)<<24) | ((unsigned)roundf(sum[1]/weights)<<16) | ((unsigned)roundf(sum[2]/weights)<<8) | 255;
}
void ep_damage_edges(float w,float h,float amount) {
    if (amount<=0) return;
    int edge=(int)fminf(w*.07f,h*.09f);
    Color red={130,9,18,(unsigned char)(145*fminf(1,amount))}, clear={130,9,18,0};
    DrawRectangleGradientV(0,0,(int)w,edge,red,clear);
    DrawRectangleGradientV(0,(int)h-edge,(int)w,edge,clear,red);
    DrawRectangleGradientH(0,0,edge,(int)h,red,clear);
    DrawRectangleGradientH((int)w-edge,0,edge,(int)h,clear,red);
}
int ep_hud_toolbar(float width, const char *player, float health,
                   int chat, int pack, int unread) {
    const char *icons[] = {"ui-2017/Menu/Hamburger.png",
        chat ? "ui-2017/Chat/ChatDown.png":"ui-2017/Chat/Chat.png",
        pack ? "ui-2017/Backpack/Backpack_Down.png":"ui-2017/Backpack/Backpack.png"};
    const float sizes[][2] = {{32,25},{28,27},{22,28}};
    int action = 0;
    ep_rect(0,0,width,36,0x1f1f1f80);
    for (int i = 0; i < 3; i++) {
        float x = i*50.f;
        image(icons[i], x+(50-sizes[i][0])/2, (36-sizes[i][1])/2, sizes[i][0], sizes[i][1]);
        if (ep_hit(x,0,50,36)) action = i+1;
    }
    if (unread) {
        char label[8];
        if (unread >= 100) strcpy(label,"!");
        else snprintf(label,sizeof(label),"%d",unread);
        ep_rect(81,0,19,17,0x1f1f1fff);
        ep_text(82,0,14,label,0xffffffff);
    }
    if (width > 530) {
        float x=width-163;
        ep_ui_clip(x,1,156,23);
        ep_text(x,3,16,player,0xffffffff);
        ep_ui_unclip();
        ep_rect(x,29,156,3,0xe4ecf6ff);
        ep_rect(x,29,156*fmaxf(0,fminf(1,health)),3,health_color(health));
        if(ep_hit(x-7,0,170,36)) action=4;
    } else if(button(width-72,0,72,36,"Players",0)) action=4;
    return action;
}

int ep_hud_slot(float x, float y, float width, float height, int slot, int key, const char *label, int selected) {
    static const char *icons[] = {NULL,"2008/Rocket.png","2008/Sword128.png","2008/Slingshot.png",
        "2008/Superball.png","2008/Bomb.png","2008/PaintballIcon.png","2008/Wall.png",
        "2008/GameTool.png","2008/Clone.png","2008/Hammer.png",NULL,"epikcola/icon.png"};
    ep_rect(x,y,width,height,0x1f1f1f80);
    if (selected) {
        const float edge = fminf(width,height)*.1f;
        ep_rect(x,y,width,edge,0x5a8ee9ff);
        ep_rect(x,y+height-edge,width,edge,0x5a8ee9ff);
        ep_rect(x,y+edge,edge,height-edge*2,0x5a8ee9ff);
        ep_rect(x+width-edge,y+edge,edge,height-edge*2,0x5a8ee9ff);
    }
    if (slot > 0 && slot < (int)(sizeof(icons)/sizeof(icons[0])) && icons[slot]) {
        image(icons[slot], x+6, y+6, width-12, height-12);
    } else {
        ep_label(x+5,y+height*.4f,14,width-10,label,0xffffffff);
    }
    if (key >= 0) {
        char number[4];
        snprintf(number,sizeof(number),"%d",key%10);
        ep_text(x+4,y+2,15,number,0xffffffff);
    }
    return ep_hit(x,y,width,height);
}

float ep_hud_fade(float seconds, float delay) {
    return 1-fminf(1,fmaxf(0,(seconds-delay)/.8f));
}
static void choose_reportee(const HudPlayer *roster, int count, int direction) {
    if(count==0){report_id=0;return;}
    int start = direction>0 ? -1 : count;
    for(int i=0;i<count;i++) if(roster[i].player_id==report_id) {start=i;break;}
    for(int n=1;n<=count;n++) {
        int i=(start+direction*n+2*count)%count;
        if(!roster[i].local && roster[i].player_id) { report_id=roster[i].player_id; return; }
    }
    report_id=0;
}
int ep_hud_menu(float width,float height,const HudPlayer *roster,int count,int joined,
                int pending,const char *status,HudRequest *request) {
    // Return values dispatch authoritative reset/leave and filesystem capture in the host.
    const float w=fminf(800,width-24), x=(width-w)/2;
    const float y=fminf(height*.1f,65), footer=height-fmaxf(18,height*.08f)-46;
    ep_rect(0,0,width,height,0x292929cc);
    if (page==CONFIRM_RESET || page==CONFIRM_LEAVE) {
        bool reset=page==CONFIRM_RESET;
        ep_text(x+12,y+26,22,reset?"Are you sure you want to reset your character?":"Are you sure you want to leave the game?",0xffffffff);
        if(button(x+12,y+84,(w-36)/2,46,reset?"Reset":"Leave",0)) return reset?2:3;
        if(button(x+24+(w-36)/2,y+84,(w-36)/2,46,"Cancel",0)) page=PLAYERS;
        return 0;
    }
    const char *tabs[]={"Players","Settings","Report","Help","Capture"};
    for(int i=0;i<5;i++) if(button(x+i*w/5,y,w/5-1,48,tabs[i],page==(MenuPage)i)) page=(MenuPage)i;
    const float body=y+66;
    if(page==PLAYERS) {
        int visible=(int)fmaxf(1,floorf((footer-body-44)/42));
        int max_start=count>visible?count-visible:0;
        roster_start=(int)fminf((float)max_start,fmaxf(0,(float)roster_start-GetMouseWheelMove()));
        for(int i=roster_start;i<count && i<roster_start+visible;i++) {
            float row=body+42*(i-roster_start);
            ep_rect(x+8,row,w-16,40,0xffffff26);
            bool selectable=roster[i].player_id && !roster[i].local;
            ep_ui_clip(x+20,row+2,w-(selectable?235:44),36);
            ep_text(x+22,row+8,19,roster[i].name,0xffffffff);
            ep_ui_unclip();
            if(selectable) {
                if(button(x+w-217,row+2,112,36,"Add Friend",0) && !pending) {
                    request->target=roster[i].player_id;
                    return 5;
                }
                if(button(x+w-101,row+2,92,36,"Report",0)) {
                    report_id=roster[i].player_id;
                    report_note[0]=0;
                    page=REPORT;
                }
            }
        }
    } else if(page==SETTINGS) {
        ep_text(x+14,body+8,20,"Volume",0xffffffff);
        float left=x+fminf(130,w*.28f), step=(x+w-14-left)/10;
        for(int i=0;i<10;i++) {
            ep_rect(left+i*step,body+6,step-2,24,i<volume_step?0x5a8ee9ff:0x616368ff);
            if(ep_hit(left+i*step,body,step,36)) {
                volume_step=(i==0 && volume_step==1)?0:i+1;
                ep_audio_volume(volume_step/10.f);
            }
        }
        const char *levels[]={"Lighting: Low","Lighting: Balanced","Lighting: High"};
        int quality=ep_light_quality();
        if(button(x+14,body+118,210,36,levels[quality],0))ep_light_set_quality((quality+1)%3);
        if(button(x+14,body+60,180,42,volume_step?"Mute":"Unmute",0)) {
            static int before_mute=10;
            if(volume_step){before_mute=volume_step;volume_step=0;}else volume_step=before_mute;
            ep_audio_volume(volume_step/10.f);
        }
    } else if(page==REPORT) {
        const char *target=NULL;
        for(int i=0;i<count;i++) if(report_id && !roster[i].local && report_id==roster[i].player_id) target=roster[i].name;
        if(!target) {
            choose_reportee(roster,count,1);
            for(int i=0;i<count;i++) if(report_id && report_id==roster[i].player_id) target=roster[i].name;
        }
        if(target) {
            const int n=(int)(sizeof(reasons)/sizeof(reasons[0]));
            ep_text(x+12,body,17,"Which player?",0xffffffff);
            if(button(x+12,body+24,38,34,"<",0)) choose_reportee(roster,count,-1);
            if(button(x+w-50,body+24,38,34,">",0)) choose_reportee(roster,count,1);
            ep_label(x+66,body+31,18,w-132,target,0xffffffff);
            ep_text(x+12,body+73,17,"Type of abuse",0xffffffff);
            if(button(x+12,body+97,38,34,"<",0)) reason=(reason+n-1)%n;
            if(button(x+w-50,body+97,38,34,">",0)) reason=(reason+1)%n;
            ep_text(x+66,body+105,18,reasons[reason],0xffffffff);
            ep_text(x+12,body+146,17,"Short description",0xffffffff);
            ep_textbox(2600,x+12,body+169,w-24,48,report_note,sizeof(report_note),2);
            if(button(x+12,body+227,175,39,pending?"Sending…":"Submit report",0) && !pending) {
                request->target=report_id;
                request->reason=reasons[reason];
                request->note=report_note;
                return 6;
            }
        } else ep_text(x+12,body+8,18,"No other players to report.",0xffffffff);
    } else if(page==HELP) {
        const char *help[]={"Move     W A S D", "Jump     Space", "Rotate camera     Right mouse",
            "Zoom     Mouse wheel", "Equip / unequip     1–0", "Use tool     Left mouse",
            "Backpack     Backtick", "Player list     Tab", "Chat     / or Enter", "Show / hide GUI     F10"};
        const int rows=(int)(sizeof(help)/sizeof(help[0])+1)/2;
        for(int i=0;i<(int)(sizeof(help)/sizeof(help[0]));i++) {
            ep_label(x+14+(i/rows)*w/2,body+(i%rows)*34,17,w/2-24,help[i],0xffffffff);
        }
    } else if(page==CAPTURE) {
        if(button(x+14,body,210,46,"Take Screenshot",0)) return 4;
    }
    if(status && *status) ep_label(x+12,footer-33,15,w-24,status,0xffffffff);
    float cell=w/3;
    if ((button(x,footer,cell-3,46,"R   Reset Character",0) || (page!=REPORT && ep_key_pressed(KEY_R))) && joined) page=CONFIRM_RESET;
    if (button(x+cell,footer,cell-3,46,"L   Leave Game",0) || (page!=REPORT && ep_key_pressed(KEY_L))) page=CONFIRM_LEAVE;
    if (button(x+2*cell,footer,cell,46,"Esc   Resume Game",0)) return 1;
    return 0;
}
void ep_hud_volume_set(int value) {
    volume_step=value<0?0:value>10?10:value;
    ep_audio_volume(volume_step/10.f);
}
int ep_hud_volume_get(void) { return volume_step; }
