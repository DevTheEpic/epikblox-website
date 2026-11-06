#pragma once
struct HUD {
 struct Point{float x,y,u,v,r,g,b,a;};std::vector<Point>points;GLuint vao=0,buffer=0,program=0,font=0;json widths;
 HUD(const fs::path&assets){std::ifstream f(assets/"hud-font.json");f>>widths;font=texture(assets/"hud-font.png",false,false);
  program=gl::program(R"(#version 330 core
layout(location=0)in vec2 p;layout(location=1)in vec2 uv;layout(location=2)in vec4 color;uniform vec2 viewport;out vec2 t;out vec4 c;void main(){gl_Position=vec4(p.x/viewport.x*2.-1.,1.-p.y/viewport.y*2.,0,1);t=uv;c=color;})",R"(#version 330 core
in vec2 t;in vec4 c;uniform sampler2D font;out vec4 result;void main(){result=vec4(c.rgb,c.a*(t.x<0.?1.:texture(font,t).a));})");
  gl::GenVertexArrays(1,&vao);gl::BindVertexArray(vao);gl::GenBuffers(1,&buffer);gl::BindBuffer(GL_ARRAY_BUFFER,buffer);gl::BufferData(GL_ARRAY_BUFFER,131072*sizeof(Point),nullptr,GL_STREAM_DRAW);
  for(int i=0;i<3;i++){gl::EnableVertexAttribArray(i);gl::VertexAttribPointer(i,i==2?4:2,GL_FLOAT,GL_FALSE,sizeof(Point),(void*)(size_t(i*2*sizeof(float))));}points.reserve(16384);
 }
 void quad(float x,float y,float w,float h,float r,float g,float b,float a,float u=-1,float v=0,float du=0,float dv=0){if(points.size()>131060)return;Point p[]={ {x,y,u,v,r,g,b,a},{x+w,y,u+du,v,r,g,b,a},{x+w,y+h,u+du,v+dv,r,g,b,a},{x,y,u,v,r,g,b,a},{x+w,y+h,u+du,v+dv,r,g,b,a},{x,y+h,u,v+dv,r,g,b,a}};points.insert(points.end(),p,p+6);}
 void box(float x,float y,float w,float h,float alpha=.82f){quad(x,y,w,h,.035f,.045f,.065f,alpha);}
 void text(float x,float y,const std::string&s,float scale=.75f,float r=1,float g=1,float b=1){float start=x;size_t characters=0;for(size_t i=0;i<s.size()&&characters<220;i++,characters++){unsigned c=(unsigned char)s[i];if(c=='\n'){y+=28*scale;x=start;continue;}if(c>=192){unsigned count=c>=240?4:c>=224?3:2,value=c&((1<<(7-count))-1);for(unsigned j=1;j<count&&i+1<s.size();j++)value=(value<<6)|((unsigned char)s[++i]&63);c=value<256?value:'?';}if(c<32||c>255)c='?';float u=((c-32)%16*32)/512.f,v=((c-32)/16*32)/448.f;quad(x,y,32*scale,32*scale,r,g,b,1,u,v,32/512.f,32/448.f);x+=widths.value(std::to_string(c),12.f)*scale;}}
 void draw(int width,int height){glDisable(GL_DEPTH_TEST);glDepthMask(GL_FALSE);glEnable(GL_BLEND);glBlendFunc(GL_SRC_ALPHA,GL_ONE_MINUS_SRC_ALPHA);gl::UseProgram(program);gl::Uniform2f(gl::GetUniformLocation(program,"viewport"),float(width),float(height));gl::ActiveTexture(GL_TEXTURE0+7);glBindTexture(GL_TEXTURE_2D,font);gl::Uniform1i(gl::GetUniformLocation(program,"font"),7);gl::BindVertexArray(vao);gl::BindBuffer(GL_ARRAY_BUFFER,buffer);gl::BufferSubData(GL_ARRAY_BUFFER,0,points.size()*sizeof(Point),points.data());glDrawArrays(GL_TRIANGLES,0,(GLsizei)points.size());points.clear();glDepthMask(GL_TRUE);glEnable(GL_DEPTH_TEST);glDisable(GL_BLEND);}
 ~HUD(){glDeleteTextures(1,&font);gl::DeleteBuffers(1,&buffer);gl::DeleteVertexArrays(1,&vao);gl::DeleteProgram(program);}
};
