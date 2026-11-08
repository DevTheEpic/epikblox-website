#include "world-effects.h"
#include "platform.h"
#include "raylib.h"
#include "raymath.h"
#include <stddef.h>
#include <math.h>
#include <stdint.h>

// rlgl exposes these alongside raylib. Transparent fire/smoke should not
// write depth and occlude the other particles in the same burst.
extern void rlDrawRenderBatchActive(void);
extern void rlDisableDepthMask(void);
extern void rlEnableDepthMask(void);

static Texture2D white_pixel;
static Shader fire;
static int age_uniform;
static int fire_ready;
static const char *fire_shader =
    "#version 330\n"
    "in vec2 fragTexCoord; in vec4 fragColor; uniform float age; out vec4 finalColor;\n"
    "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7))+fragColor.r*47.)*43758.5453);}\n"
    "float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);"
    "return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}\n"
    "void main(){vec2 p=fragTexCoord-.5;float n=noise(fragTexCoord*6.+vec2(age*.2,-age*.45));"
    "float edge=1.-smoothstep(.22,.5,length(p)+(n-.5)*.16);"
    "float alpha=edge*(1.-smoothstep(.2,1.15,age))*.82;"
    "vec3 flame=mix(vec3(1.,.2,.025),vec3(1.,.82,.28),n);"
    "vec3 c=mix(flame,vec3(.28,.27,.26)+n*.13,smoothstep(.08,.55,age));"
    "if(alpha<.015)discard;finalColor=vec4(c,alpha);}\n";

static Vector3 vec(const float *p) { return (Vector3){p[0], p[1], p[2]}; }

extern void ep_style(int style);

static void shape_matrix(float *m, Vector3 p, float x, float y, float z) {
    m[0] = x; m[5] = y; m[10] = z; m[15] = 1;
    m[12] = p.x; m[13] = p.y; m[14] = p.z;
}

// combat-view.js shapes and physics-quality.js no-bank rocket orientation.
void ep_world_projectile(int kind, const float *position, const float *velocity, uint32_t color) {
    Vector3 p = vec(position);
    if (kind != 1) {
        float side = kind == 6 ? 1.0f : 2.0f;
        float matrix[16] = {0};
        shape_matrix(matrix, p, side, side, side);
        ep_style(0);
        ep_instances(0, matrix, 1, color);
        return;
    }
    Vector3 forward = Vector3Normalize(vec(velocity));
    if (Vector3LengthSqr(forward) < 0.5f) forward = (Vector3){0,0,1};
    Vector3 axis = fabsf(forward.y) > 0.9999f ? (Vector3){0,0,1} : (Vector3){0,1,0};
    Vector3 right = Vector3Normalize(Vector3CrossProduct(axis, forward));
    Vector3 up = Vector3CrossProduct(forward, right);
    // Column-major instance pose. A rocket is one stud wide and four long.
    float matrix[16] = {right.x,right.y,right.z,0, up.x,up.y,up.z,0,
                        4*forward.x,4*forward.y,4*forward.z,0, p.x,p.y,p.z,1};
    ep_style(0);
    ep_instances(1, matrix, 1, color);
}

// Direct port of game-effects-72.js' twelve-sprite fire to smoke burst.
// All twelve quads share one shader and their seeds travel as vertex colors.
void ep_world_burst(const float *position, const float *eye, const float *target, float age, float radius) {
    if (age < 0 || age >= 1.15f) return;
    if (!fire_ready) {
        Image image = GenImageColor(1, 1, WHITE);
        white_pixel = LoadTextureFromImage(image);
        UnloadImage(image);
        fire = LoadShaderFromMemory(NULL, fire_shader);
        age_uniform = GetShaderLocation(fire, "age");
        fire_ready = 1;
    }
    if (!white_pixel.id || age_uniform < 0) return;
    Camera3D camera = {.position=vec(eye), .target=vec(target), .up={0,1,0}, .fovy=65.0f};
    const float burst = 1.0f - expf(-age * 13.0f);
    SetShaderValue(fire, age_uniform, &age, SHADER_UNIFORM_FLOAT);
    rlDrawRenderBatchActive();
    rlDisableDepthMask();
    BeginShaderMode(fire);
    for (int i = 0; i < 12; ++i) {
        float seed = (i + .5f) / 12.0f, z = 1.0f - 2.0f*seed;
        float ring = sqrtf(fmaxf(0, 1.0f-z*z)), angle = i * 2.39996323f;
        float spread = radius * 0.5f * burst;
        Vector3 center = {position[0] + cosf(angle)*ring*spread,
                          position[1] + z*spread + radius*age*.25f,
                          position[2] + sinf(angle)*ring*spread};
        float side = 2.0f * radius * (.22f + age*.2f) * (1.0f + seed*.3f);
        DrawBillboard(camera, white_pixel, center, side, (Color){(unsigned char)(255*seed),255,255,255});
    }
    EndShaderMode();
    rlDrawRenderBatchActive();
    rlEnableDepthMask();
}

static float random_unit(uint32_t *seed) {
    *seed = *seed * 1664525u + 1013904223u;
    return (float)(*seed >> 8) / 16777216.0f;
}
void ep_world_paint(const float *position, uint32_t color, uint32_t seed) {
    // Three persistent 1 x .4 x 1 paint marks per impact, as in combat-view.
    float matrices[48] = {0};
    for (int i = 0; i < 3; ++i) {
        float dx = random_unit(&seed)*2.0f - 1.0f;
        float dy = random_unit(&seed);
        float dz = random_unit(&seed)*2.0f - 1.0f;
        Vector3 p = {position[0]+dx,position[1]+dy,position[2]+dz};
        shape_matrix(matrices + i*16, p, 1, .4f, 1);
    }
    ep_style(0);
    ep_instances(1, matrices, 3, color);
}
// The browser's spawn effect uses a glow and two counter-rotating vortex layers.
static Texture2D shield_layers[2];
static Shader shield_shader;
static int shield_loaded;

void ep_world_shield_load(const char *glow, const char *vortex) {
    if (shield_loaded) return;
    shield_layers[0] = LoadTexture(glow);
    shield_layers[1] = LoadTexture(vortex);
    for (int i = 0; i < 2; i++) {
        if (shield_layers[i].id) SetTextureFilter(shield_layers[i], TEXTURE_FILTER_BILINEAR);
    }
    shield_shader = LoadShaderFromMemory(NULL,
        "#version 330\n"
        "in vec2 fragTexCoord;in vec4 fragColor;uniform sampler2D texture0;out vec4 finalColor;"
        "void main(){vec4 t=texture(texture0,fragTexCoord);float l=max(t.r,max(t.g,t.b));"
        "vec3 c=fragColor.r<.5?t.rgb*vec3(.3,.5,1.)*2.8:l*mix(vec3(.12,.25,1.),vec3(.78,.86,1.),pow(l,3.));"
        "float a=t.a*fragColor.a;if(a<.003)discard;finalColor=vec4(c,a);}");
    shield_loaded = 1;
}

void ep_world_shield(const float *feet, const float *eye, const float *target) {
    if (!shield_loaded || !shield_layers[0].id || !shield_layers[1].id) return;
    const float time = (float)GetTime();
    const float radius = 3.6f;
    Vector3 center = {feet[0], feet[1] + 2.5f, feet[2]};
    Camera3D camera = {.position=vec(eye), .target=vec(target), .up={0,1,0}, .fovy=65};
    Matrix view = MatrixLookAt(camera.position, camera.target, camera.up);
    Vector3 up = {view.m1, view.m5, view.m9};
    rlDrawRenderBatchActive();
    rlDisableDepthMask();
    BeginBlendMode(BLEND_ADDITIVE);
    BeginShaderMode(shield_shader);
    for (int i = 0; i < 3; i++) {
        Texture2D tex = shield_layers[i != 0];
        float size = 2.f * radius * (i == 0 ? 1.06f : 1.f + .025f*sinf(time*.8f + i));
        float rotation = i == 0 ? 0.f : (time*(i == 1 ? .23f : -.19f) + i*2.1f)*RAD2DEG;
        float opacity = i == 0 ? 1.f : .55f + .25f*sinf((time*.32f + i*.37f)*2.f*PI);
        Color layer = {i == 0 ? 0 : 255, 255, 255, (unsigned char)(opacity*255.f)};
        DrawBillboardPro(camera,tex,(Rectangle){0,0,(float)tex.width,(float)tex.height},
                         center,up,(Vector2){size,size},(Vector2){size/2,size/2},rotation,layer);
    }
    EndShaderMode();
    EndBlendMode();
    rlDrawRenderBatchActive();
    rlEnableDepthMask();
}
void ep_world_effects_close(void) {
    if (shield_loaded) {
        if (shield_shader.id) UnloadShader(shield_shader);
        for (int i = 0; i < 2; i++) {
            if (shield_layers[i].id) UnloadTexture(shield_layers[i]);
        }
        shield_loaded = 0;
    }
    if (!fire_ready) return;
    if (white_pixel.id) UnloadTexture(white_pixel);
    if (age_uniform >= 0) UnloadShader(fire);
    fire_ready = 0;
}
