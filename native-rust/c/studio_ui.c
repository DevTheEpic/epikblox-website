#include "raylib.h"

static void stroke(float x,float y,float s,float x1,float y1,float x2,float y2,Color c) {
    DrawLineEx((Vector2){x+x1*s,y+y1*s},(Vector2){x+x2*s,y+y2*s},s*.085f,c);
}
void ep_studio_glyph(int kind,float x,float y,float s,unsigned int color) {
    Color c=GetColor(color);
    #define LINE(a,b,d,e) stroke(x,y,s,a,b,d,e,c)
    #define BOX(a,b,d,e) DrawRectangleLinesEx((Rectangle){x+(a)*s,y+(b)*s,(d)*s,(e)*s},s*.078f,c)
    #define TRI(a,b,d,e,f,g) DrawTriangle((Vector2){x+(a)*s,y+(b)*s},(Vector2){x+(d)*s,y+(e)*s},(Vector2){x+(f)*s,y+(g)*s},c)
    switch(kind){
        case 0: TRI(.16,.04,.20,.86,.76,.60);LINE(.40,.50,.68,.91);break;
        case 1: case 6: LINE(.08,.30,.50,.08);LINE(.50,.08,.92,.30);LINE(.92,.30,.50,.54);LINE(.50,.54,.08,.30);LINE(.08,.30,.08,.72);LINE(.08,.72,.50,.94);LINE(.50,.94,.92,.72);LINE(.92,.72,.92,.30);LINE(.50,.54,.50,.94);break;
        case 2: case 3:{float a=kind==2?.18f:.82f,b=1-a;LINE(a,.38,b,.38);LINE(a,.38,.43,.12);LINE(a,.38,.43,.62);LINE(b,.38,b,.77);break;}
        case 4:TRI(.20,.04,.20,.96,.90,.50);break;
        case 5:LINE(.5,.10,.5,.72);LINE(.2,.40,.5,.10);LINE(.5,.10,.8,.40);LINE(.12,.85,.88,.85);break;
        case 7:BOX(.20,.20,.60,.60);LINE(.5,.05,.5,.33);LINE(.5,.67,.5,.95);LINE(.05,.5,.33,.5);LINE(.67,.5,.95,.5);break;
        case 8:BOX(.08,.08,.6,.62);BOX(.33,.33,.59,.60);break;
        case 9:BOX(.25,.28,.50,.59);LINE(.15,.25,.85,.25);LINE(.37,.12,.63,.12);break;
        case 10:TRI(.02,.86,.50,.10,.97,.86); LINE(.02,.90,.97,.90);break;
        case 11:BOX(.18,.06,.65,.88);LINE(.29,.35,.69,.35);LINE(.29,.56,.60,.56);break;
        case 12:BOX(.09,.10,.80,.80);LINE(.22,.28,.72,.28);LINE(.32,.48,.74,.48);LINE(.32,.67,.74,.67);break;
        case 13:for(int i=0;i<3;++i){float yy=.20f+i*.29f,xx=i==1?.36f:.62f;LINE(.10,yy,.90,yy);DrawCircleV((Vector2){x+xx*s,y+yy*s},s*.11f,c);}break;
        case 14:LINE(.18,.18,.82,.82);LINE(.18,.82,.82,.18);break;
        case 16: LINE(.10,.50,.90,.5);LINE(.50,.1,.5,.9);LINE(.9,.50,.73,.34);LINE(.90,.50,.73,.66);break;
        case 17:DrawRing((Vector2){x+s*.5f,y+s*.5f},s*.30f,s*.40f,20,320,20,c);break;
        case 18:BOX(.12,.60,.28,.27);BOX(.58,.12,.28,.27);LINE(.38,.63,.62,.37);break;
        case 19:for(int n=1;n<5;n++){float v=n*.2f;LINE(.1,v,.9,v);LINE(v,.1,v,.9);}break;
        case 15:BOX(.12,.08,.76,.84);BOX(.24,.10,.45,.30);BOX(.25,.56,.50,.34);break;
    }
    #undef LINE
    #undef BOX
    #undef TRI
}

void ep_studio_segment(float x,float y,float bx,float by,float width,unsigned int color){ DrawLineEx((Vector2){x,y},(Vector2){bx,by},width,GetColor(color)); }
