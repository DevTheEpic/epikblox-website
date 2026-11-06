#pragma once
#include <cmath>
#include <algorithm>
struct V3{float x=0,y=0,z=0;V3 operator+(V3 b)const{return{x+b.x,y+b.y,z+b.z};}V3 operator-(V3 b)const{return{x-b.x,y-b.y,z-b.z};}V3 operator*(float s)const{return{x*s,y*s,z*s};}};
inline float dot(V3 a,V3 b){return a.x*b.x+a.y*b.y+a.z*b.z;}inline V3 cross(V3 a,V3 b){return{a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}inline float length(V3 a){return std::sqrt(dot(a,a));}inline V3 unit(V3 a){return a*(1/std::max(length(a),0.00001f));}
struct M4{float v[16]{};static M4 identity(){M4 m;m.v[0]=m.v[5]=m.v[10]=m.v[15]=1;return m;}};
inline M4 operator*(const M4&a,const M4&b){M4 c;for(int i=0;i<4;i++)for(int j=0;j<4;j++)for(int k=0;k<4;k++)c.v[i*4+j]+=a.v[k*4+j]*b.v[i*4+k];return c;}
inline M4 perspective(float fov,float aspect,float zNear,float zFar){M4 m;float f=1/std::tan(fov/2);m.v[0]=f/aspect;m.v[5]=f;m.v[10]=(zFar+zNear)/(zNear-zFar);m.v[11]=-1;m.v[14]=2*zFar*zNear/(zNear-zFar);return m;}
inline M4 look(V3 eye,V3 forward){V3 f=unit(forward),r=unit(cross(f,{0,1,0})),u=cross(r,f);M4 m=M4::identity();m.v[0]=r.x;m.v[4]=r.y;m.v[8]=r.z;m.v[1]=u.x;m.v[5]=u.y;m.v[9]=u.z;m.v[2]=-f.x;m.v[6]=-f.y;m.v[10]=-f.z;m.v[12]=-dot(r,eye);m.v[13]=-dot(u,eye);m.v[14]=dot(f,eye);return m;}
inline M4 transform(V3 p,V3 s,float x,float y,float z,float w){float n=std::sqrt(x*x+y*y+z*z+w*w);if(n<.00001f){x=y=z=0;w=1;}else{x/=n;y/=n;z/=n;w/=n;}M4 m=M4::identity();m.v[0]=(1-2*y*y-2*z*z)*s.x;m.v[1]=(2*x*y+2*z*w)*s.x;m.v[2]=(2*x*z-2*y*w)*s.x;m.v[4]=(2*x*y-2*z*w)*s.y;m.v[5]=(1-2*x*x-2*z*z)*s.y;m.v[6]=(2*y*z+2*x*w)*s.y;m.v[8]=(2*x*z+2*y*w)*s.z;m.v[9]=(2*y*z-2*x*w)*s.z;m.v[10]=(1-2*x*x-2*y*y)*s.z;m.v[12]=p.x;m.v[13]=p.y;m.v[14]=p.z;return m;}
struct Frustum{float planes[6][4];explicit Frustum(const M4&m){for(int a=0;a<3;a++)for(int sign=0;sign<2;sign++){auto&p=planes[a*2+sign];float s=sign?-1.f:1.f;for(int k=0;k<4;k++)p[k]=m.v[k*4+3]+s*m.v[k*4+a];float n=std::sqrt(p[0]*p[0]+p[1]*p[1]+p[2]*p[2]);for(float&v:p)v/=n;}}bool visible(V3 p,float radius)const{for(auto&n:planes)if(p.x*n[0]+p.y*n[1]+p.z*n[2]+n[3]<-radius)return false;return true;}};
