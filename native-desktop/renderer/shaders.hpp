#pragma once
const char* vertexShader=R"GLSL(#version 330 core
layout(location=0) in vec3 position;layout(location=1) in vec3 normal;
layout(location=2) in vec4 uv0;layout(location=3) in vec4 uv1;layout(location=4) in vec4 uv2;layout(location=5) in vec3 weights;
layout(location=6) in mat4 model;layout(location=10) in vec4 color;layout(location=11) in vec4 extent;
uniform mat4 viewProjection;uniform float seconds;uniform int material;
out vec3 N;out vec3 P;out vec3 local;out vec4 tint;out vec4 T0;out vec4 T1;out vec4 T2;out vec3 W;out vec3 localNormal;
void main(){vec3 p=position;if(material==3)p.y+=sin(p.x*.1+seconds)*.08+cos(p.z*.13+seconds*.7)*.06;vec4 world=model*vec4(p,1);P=world.xyz;N=normalize(mat3(model)*(normal/max(extent.xyz*extent.xyz,vec3(.00001))));local=position*extent.xyz;localNormal=normal;tint=color;T0=uv0;T1=uv1;T2=uv2;W=weights;gl_Position=viewProjection*world;})GLSL";
const char* fragmentShader=R"GLSL(#version 330 core
in vec3 N;in vec3 P;in vec3 local;in vec3 localNormal;in vec4 tint;in vec4 T0;in vec4 T1;in vec4 T2;in vec3 W;
uniform sampler2D toolTexture;uniform sampler2D surfaces;uniform sampler2D grass;uniform sampler2D rock;uniform sampler2D sand;uniform sampler2D water;
uniform vec3 camera;uniform float seconds;uniform int material;uniform bool underwater;uniform bool night;out vec4 result;
vec3 terrain(vec4 uv){if(uv.w<.3)return texture(grass,uv.xy).rgb;if(uv.z>.6)return texture(rock,uv.xy).rgb;return texture(sand,uv.xy).rgb;}
void main(){vec3 n=normalize(N),c=tint.rgb;float alpha=tint.a;
 if(material==1&&abs(localNormal.y)>.9){vec2 uv=vec2(fract(local.x/2.+.5),(localNormal.y>0.?0.:.1)+fract(local.z/4.+.5)*.1);c*=texture(surfaces,uv).rgb*2.;vec3 bump=texture(surfaces,uv+vec2(0,.5)).rgb*2.-1.;vec3 t=normalize(dFdx(P)),b=normalize(cross(n,t));n=normalize(n*max(.25,bump.z)+t*bump.x*.55+b*bump.y*.55);}
 if(material==4)c*=W;
 if(material==2)c*=terrain(T0)*W.x+terrain(T1)*W.y+terrain(T2)*W.z;
 if(material==3){c=texture(water,T0.xy+vec2(seconds*.007,seconds*.004)).rgb;alpha=.72;}
 vec3 light=normalize(vec3(-.5,.69,.45));float diffuse=max(dot(n,light),0.);c*=night?(.24+.2*diffuse):(.66+.34*diffuse);
 float fog=smoothstep(450.,1400.,length(P-camera));c=mix(c,night?vec3(.04,.06,.15):vec3(.66,.8,.91),fog);if(underwater)c=mix(c,vec3(.04,.3,.5),.5+min(.4,length(P-camera)*.008));result=vec4(c,alpha);})GLSL";
const char* skyVertex=R"GLSL(#version 330 core
out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p*2.-1.;gl_Position=vec4(uv,1,1);})GLSL";
const char* skyFragment=R"GLSL(#version 330 core
in vec2 uv;out vec4 result;uniform sampler2D day;uniform sampler2D nightSky;uniform vec3 forward;uniform vec3 right;uniform vec3 up;uniform vec2 scale;uniform bool night;uniform bool underwater;
vec2 atlas(vec3 d){vec3 a=abs(d);vec2 f,c;if(a.x>=a.y&&a.x>=a.z){if(d.x>0.){f=vec2(-d.z,-d.y)/a.x;c=vec2(3,1);}else{f=vec2(d.z,-d.y)/a.x;c=vec2(1,1);}}else if(a.y>=a.z){if(d.y>0.){f=vec2(d.x,d.z)/a.y;c=vec2(2,0);}else{f=vec2(d.x,-d.z)/a.y;c=vec2(2,2);}}else{if(d.z>0.){f=vec2(d.x,-d.y)/a.z;c=vec2(2,1);}else{f=vec2(-d.x,-d.y)/a.z;c=vec2(0,1);}}return(c+clamp(f*.5+.5,vec2(.002),vec2(.998)))/vec2(4,3);}
void main(){vec3 d=normalize(forward+right*uv.x*scale.x+up*uv.y*scale.y);vec3 c=night?texture(nightSky,atlas(d)).rgb:texture(day,atlas(d)).rgb;if(!night)c=mix(c,vec3(1,.93,.73),smoothstep(.9955,.996,dot(d,normalize(vec3(-.5,.69,.45)))));if(underwater)c=mix(c,vec3(.04,.3,.5),.8);result=vec4(c,1);})GLSL";
