#define GL_GLEXT_PROTOTYPES
#include <GL/gl.h>
#include <GL/glext.h>
#include "raylib.h"
#include "paired_gl.h"
#include <assert.h>
#include <string.h>
#include <stdio.h>
extern void force_fault(int kind,int only_default);
static int get(GLenum name) { GLint result=0; glGetIntegerv(name,&result);return result;}
static void eq4(GLenum name,GLint a,GLint b,GLint c,GLint d){GLint values[4];glGetIntegerv(name,values);assert(values[0]==a&&values[1]==b&&values[2]==c&&values[3]==d);}
static void verify_marker(EpPairGL *r, unsigned token) {
    // Validate every pixel independently, top-down physical coordinates.
    for(int y=16;y<28;++y) for(int x=16;x<232;++x){
        unsigned col=(x-16)/6,row=(y-16)/6;
        int bit=col<4 ? ((0xdu>>col)&1u) : ((token>>(col-4))&1u);
        int byte=(bit^row)?255:0;
        const unsigned char *rgba=r->rgba+(4u*((r->fb_h-1-y)*r->fb_w+x));
        assert(rgba[0]==byte && rgba[1]==byte && rgba[2]==byte);
    }
}
int main(void) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(640,480,"EpikBlox GL state probe"); assert(IsWindowReady());
    ep_pair_gl_init();
    assert(ep_pair_driver(0)[0] && ep_pair_driver(1)[0] && ep_pair_driver(2)[0] && !ep_pair_driver(3)[0]);
    glDrawBuffer(GL_BACK);glViewport(0,0,640,480);glClearColor(1.0f,.25f,.0f,1.0f);glClear(GL_COLOR_BUFFER_BIT);
    // Preserve selectors on the default object even when it was not the current target.
    glDrawBuffer(GL_FRONT);glReadBuffer(GL_FRONT);
    GLuint targets[2];glGenFramebuffers(2,targets);
    glBindFramebuffer(GL_READ_FRAMEBUFFER,targets[0]);glReadBuffer(GL_COLOR_ATTACHMENT1);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER,targets[1]);
    GLenum render_slots[2]={GL_COLOR_ATTACHMENT2,GL_COLOR_ATTACHMENT3};glDrawBuffers(2,render_slots);
    GLuint pbo; glGenBuffers(1,&pbo);glBindBuffer(GL_PIXEL_PACK_BUFFER,pbo);glBufferData(GL_PIXEL_PACK_BUFFER,8,NULL,GL_STREAM_READ);
    glColorMaski(0,0,1,0,1);glColorMaski(1,1,0,1,0);
    glEnable(GL_RASTERIZER_DISCARD);glViewport(11,12,374,162);glScissor(13,14,85,86);glEnable(GL_SCISSOR_TEST);
    glPixelStorei(GL_PACK_ALIGNMENT,8);glPixelStorei(GL_PACK_ROW_LENGTH,1881);glPixelStorei(GL_PACK_SKIP_PIXELS,250);glPixelStorei(GL_PACK_SKIP_ROWS,14);glPixelStorei(GL_PACK_IMAGE_HEIGHT,1777);glPixelStorei(GL_PACK_SKIP_IMAGES,7);glPixelStorei(GL_PACK_LSB_FIRST,1);glPixelStorei(GL_PACK_SWAP_BYTES,1);
    glClearColor(.5f,.25f,.125f,.75f);
    assert(glGetError()==GL_NO_ERROR);
    EpPairGL r;
    assert(ep_pair_stamp(0x12345678u,0,&r)==1&&r.marker_drawn&&!r.readback&&!r.rgba);
    const uint32_t ids[]={0x12345678u,0xabcdef23u,0x80102041u};
    for(int i=0;i<3;i++){
        // Frame 2 deliberately rejects a direct default read once. The readback
        // must come from the original back via a blit despite hostile prior GL state.
        force_fault(i==1 ? 2 : 0, 1);
        int observed=ep_pair_stamp(ids[i],1,&r); assert(observed==(i==1?3:2));
        if(i==1) assert(r.direct_status==-6 && r.error_read==GL_INVALID_ENUM);
        assert(r.rgba && r.marker_matched && r.readback);
        assert(r.byte_count==(uint32_t)(r.fb_w*r.fb_h*4)&&r.fb_w==640&&r.fb_h==480);
        assert(r.qpc_done>=r.qpc&&r.frequency>0&&r.current_glfw&&r.expected_glfw==r.current_glfw);
        assert(r.viewport[0]==11&&r.viewport[1]==12&&r.viewport[2]==374&&r.viewport[3]==162&&r.scissor_on&&r.scissor[0]==13&&r.scissor[1]==14&&r.scissor[2]==85 &&r.scissor[3]==86);
        assert((unsigned)r.read_fbo==targets[0] && (unsigned)r.draw_fbo==targets[1] && r.read_buffer==GL_COLOR_ATTACHMENT1 && r.draw_buffer==GL_COLOR_ATTACHMENT2);
        assert(r.default_read_buffer==GL_FRONT&&r.default_draw_buffer==GL_FRONT);
        assert((unsigned)r.pack_pbo==pbo&&r.pack_alignment==8);
        assert(r.gl_doublebuffer==1 && r.hwnd && r.dpi_x>0 && r.dpi_y>0);
        verify_marker(&r,ids[i]);
        assert(r.rgba[0]==255 && (r.rgba[1]==63 || r.rgba[1]==64) && r.rgba[2]==0);
        assert(glGetError()==GL_NO_ERROR);
        assert((unsigned)get(GL_READ_FRAMEBUFFER_BINDING)==targets[0]&&(unsigned)get(GL_DRAW_FRAMEBUFFER_BINDING)==targets[1]&&get(GL_READ_BUFFER)==GL_COLOR_ATTACHMENT1&&get(GL_DRAW_BUFFER0)==GL_COLOR_ATTACHMENT2&&get(GL_DRAW_BUFFER1)==GL_COLOR_ATTACHMENT3);
        eq4(GL_VIEWPORT,11,12,374,162);eq4(GL_SCISSOR_BOX,13,14,85,86);assert(glIsEnabled(GL_SCISSOR_TEST)&&glIsEnabled(GL_RASTERIZER_DISCARD));
        GLboolean mask[4];glGetBooleani_v(GL_COLOR_WRITEMASK,0,mask);assert(!mask[0]&&mask[1]&&!mask[2]&&mask[3]);glGetBooleani_v(GL_COLOR_WRITEMASK,1,mask);assert(mask[0]&&!mask[1]&&mask[2]&&!mask[3]);
        GLfloat clear[4];glGetFloatv(GL_COLOR_CLEAR_VALUE,clear);assert(clear[0]==.5f&&clear[1]==.25f&&clear[2]==.125f&&clear[3]==.75f);
        assert((unsigned)get(GL_PIXEL_PACK_BUFFER_BINDING)==pbo && get(GL_PACK_ALIGNMENT)==8 && get(GL_PACK_ROW_LENGTH)==1881 && get(GL_PACK_SKIP_ROWS)==14 && get(GL_PACK_SKIP_PIXELS)==250&&get(GL_PACK_IMAGE_HEIGHT)==1777&&get(GL_PACK_SKIP_IMAGES)==7&&get(GL_PACK_SWAP_BYTES)&&get(GL_PACK_LSB_FIRST));
        glBindFramebuffer(GL_FRAMEBUFFER,0);assert(get(GL_READ_BUFFER)==GL_FRONT && get(GL_DRAW_BUFFER0)==GL_FRONT);
        glBindFramebuffer(GL_READ_FRAMEBUFFER,targets[0]);glBindFramebuffer(GL_DRAW_FRAMEBUFFER,targets[1]);
    }
    // On a sampled capture, earlier errors are logged separately from read errors.
    force_fault(0,0);
    glEnable(0xaabbccdd);
    EpPairGL err_sample;
    assert(ep_pair_stamp(0x24681234u,1,&err_sample)==2 && err_sample.marker_matched);
    assert(err_sample.error_before==GL_INVALID_ENUM && err_sample.error_read==GL_NO_ERROR && glGetError()==GL_NO_ERROR);
    // An absent context must never make the marker operate on another surface.
    typedef struct GLFWwindow GLFWwindow;
    extern GLFWwindow *glfwGetCurrentContext(void);
    extern void glfwMakeContextCurrent(GLFWwindow *);
    GLFWwindow *owner=glfwGetCurrentContext();glfwMakeContextCurrent(NULL);
    assert(ep_pair_stamp(0x9182u,1,&err_sample)==-1&&!err_sample.marker_drawn&&!err_sample.rgba&&err_sample.expected_glfw&&err_sample.current_glfw==0);
    glfwMakeContextCurrent(owner);
    assert(ep_pair_stamp(0x24681234u,1,&err_sample)==2&&err_sample.marker_matched);
    glBindFramebuffer(GL_FRAMEBUFFER,0);glBindBuffer(GL_PIXEL_PACK_BUFFER,0);glDeleteBuffers(1,&pbo);glDeleteFramebuffers(2,targets);
    ep_pair_gl_close(); CloseWindow();
    puts("PASS: blit fallback uses the original back buffer under hostile prior state; restores read/draw FBO+selectors, scissor, two channel masks, PBO/packing, viewport and discard. Prior GL error separately attributed; detached context rejected.");
}
