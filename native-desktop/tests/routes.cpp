#include "../src/routes.hpp"
#include <cassert>
#include <iostream>
int main(){using namespace epik;unsigned checks=0;auto ok=[&](bool b){assert(b);checks++;};
 ok(!own(site+".evil.test/"));ok(!own("https://epikblox-website.justusguy421.workers.dev@evil.test/"));
 for(auto id:games){auto r=launch("epikblox://play?game="+id);ok(r&&gameRoute(*r)->id==id);}
 ok(gameRoute(*launch("epikblox://play?game=test"))->id=="crossroads");
 ok(launch("epikblox://play?game=community%3A123")==site+"/play/community/123/");
 ok(launch("epikblox://build")==site+"/build");
 for(auto u:{"epikblox://play?game=crossroads&game=fencing","epikblox://play?game=../test","epikblox://play?game=crossroads&serverId=no","epikblox://play?game=crossroads&token=secret","epikblox://play@evil/?game=crossroads","epikblox://build?game=123"})ok(!launch(u));
 for(auto p:{"/%2e%2e/private","/foo/../a","/foo/%5csecret","/assets/%00x","/C:/Windows","/assets/%252e%252e/a"})ok(!asset(site+p));
 ok(asset(site+"/assets/terrain111/grass.png?v=1")=="/assets/terrain111/grass.png");
 ok(range("bytes=2-4",10)->length==3);ok(range("bytes=-3",10)->start==7);ok(range("bytes=7-",10)->length==3);ok(!range("bytes=10-20",10));ok(!range("bytes=-0",10));ok(!range("bytes=0-2,4-5",10));ok(!range("bytes=999999999999999999999999-",10));ok(range("",0)->length==0);
 for(auto p:{"/build","/build/","/build/index.html","/new/build/","/new/build/index.html"})ok(gameLocation(site+p));
 ok(!gameLocation(site+"/new/games/"));
 ok(ticket("abc.def"));ok(ticket(std::string(16382,'a')+".b"));ok(!ticket(std::string(16383,'a')+".b"));for(auto v:{"a.b.c",".a","a.","a.b\n","a/b.c"})ok(!ticket(v));
 std::cout<<checks<<" route, origin, traversal, range checks passed\n";
}
