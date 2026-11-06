#pragma once
#define SDL_MAIN_HANDLED
#include "../vendor/SDL2/SDL.h"
#include "../vendor/SDL2/SDL_opengl.h"
#include <stdexcept>
namespace gl {
#define EPIK_GL(F) \
 F(PFNGLGENVERTEXARRAYSPROC,GenVertexArrays) F(PFNGLBINDVERTEXARRAYPROC,BindVertexArray) F(PFNGLDELETEVERTEXARRAYSPROC,DeleteVertexArrays) \
 F(PFNGLGENBUFFERSPROC,GenBuffers) F(PFNGLBINDBUFFERPROC,BindBuffer) F(PFNGLBUFFERDATAPROC,BufferData) F(PFNGLBUFFERSUBDATAPROC,BufferSubData) F(PFNGLDELETEBUFFERSPROC,DeleteBuffers) \
 F(PFNGLVERTEXATTRIBPOINTERPROC,VertexAttribPointer) F(PFNGLENABLEVERTEXATTRIBARRAYPROC,EnableVertexAttribArray) F(PFNGLVERTEXATTRIBDIVISORPROC,VertexAttribDivisor) \
 F(PFNGLCREATESHADERPROC,CreateShader) F(PFNGLSHADERSOURCEPROC,ShaderSource) F(PFNGLCOMPILESHADERPROC,CompileShader) F(PFNGLGETSHADERIVPROC,GetShaderiv) F(PFNGLGETSHADERINFOLOGPROC,GetShaderInfoLog) F(PFNGLDELETESHADERPROC,DeleteShader) \
 F(PFNGLCREATEPROGRAMPROC,CreateProgram) F(PFNGLATTACHSHADERPROC,AttachShader) F(PFNGLLINKPROGRAMPROC,LinkProgram) F(PFNGLGETPROGRAMIVPROC,GetProgramiv) F(PFNGLGETPROGRAMINFOLOGPROC,GetProgramInfoLog) F(PFNGLUSEPROGRAMPROC,UseProgram) F(PFNGLDELETEPROGRAMPROC,DeleteProgram) \
 F(PFNGLGETUNIFORMLOCATIONPROC,GetUniformLocation) F(PFNGLUNIFORMMATRIX4FVPROC,UniformMatrix4fv) F(PFNGLUNIFORM1IPROC,Uniform1i) F(PFNGLUNIFORM1FPROC,Uniform1f) F(PFNGLUNIFORM2FPROC,Uniform2f) F(PFNGLUNIFORM3FPROC,Uniform3f) \
 F(PFNGLDRAWELEMENTSINSTANCEDPROC,DrawElementsInstanced) F(PFNGLDRAWARRAYSINSTANCEDPROC,DrawArraysInstanced) F(PFNGLGENERATEMIPMAPPROC,GenerateMipmap) F(PFNGLACTIVETEXTUREPROC,ActiveTexture)
#define DECLARE(T,N) inline T N=nullptr;
 EPIK_GL(DECLARE)
#undef DECLARE
inline void load(){
#define LOAD(T,N) N=reinterpret_cast<T>(SDL_GL_GetProcAddress("gl" #N));if(!N)throw std::runtime_error("OpenGL 3.3 function unavailable: " #N);
 EPIK_GL(LOAD)
#undef LOAD
}
inline GLuint program(const char*vs,const char*ps){auto shader=[](GLenum type,const char*source){auto id=CreateShader(type);ShaderSource(id,1,&source,nullptr);CompileShader(id);GLint ok=0;GetShaderiv(id,GL_COMPILE_STATUS,&ok);if(!ok){char log[4096];GetShaderInfoLog(id,4096,nullptr,log);DeleteShader(id);throw std::runtime_error(log);}return id;};auto v=shader(GL_VERTEX_SHADER,vs),p=shader(GL_FRAGMENT_SHADER,ps),id=CreateProgram();AttachShader(id,v);AttachShader(id,p);LinkProgram(id);DeleteShader(v);DeleteShader(p);GLint ok;GetProgramiv(id,GL_LINK_STATUS,&ok);if(!ok){char log[4096];GetProgramInfoLog(id,4096,nullptr,log);DeleteProgram(id);throw std::runtime_error(log);}return id;}
}
