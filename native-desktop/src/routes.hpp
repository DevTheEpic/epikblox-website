#pragma once
#include <string>
#include <map>
#include <set>
#include <regex>
#include <optional>
#include <cstdint>
namespace epik {
inline const std::string site="https://epikblox-website.justusguy421.workers.dev";
inline const std::set<std::string> games={"crossroads","doomspire","fencing","midnight-sword-fight","speeding-wall","moon-falling","terrian-test","teapots-of-doom"};
inline bool own(const std::string& u){return u==site||u.rfind(site+"/",0)==0;}
inline std::optional<std::string> decode(const std::string& text){
 std::string out;for(size_t i=0;i<text.size();i++){unsigned char c=text[i];if(c=='%'){if(i+2>=text.size())return {};auto hex=[](char x){return x>='0'&&x<='9'?x-'0':x>='a'&&x<='f'?x-'a'+10:x>='A'&&x<='F'?x-'A'+10:-1;};int a=hex(text[++i]),b=hex(text[++i]);if(a<0||b<0)return {};c=(a<<4)|b;}if(c<32||c==127||c=='\\')return {};out+=c;}return out;
}
inline bool ticket(const std::string& value){if(value.size()<3||value.size()>16384)return false;size_t dot=value.find('.');if(dot==0||dot==std::string::npos||dot+1==value.size())return false;for(size_t i=0;i<value.size();i++){unsigned char c=value[i];if(i==dot)continue;if(!((c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9')||c=='_'||c=='-'))return false;}return true;}
inline bool uuid(const std::string& v){return std::regex_match(v,std::regex("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}"));}
inline std::string path(const std::string& u){if(!own(u))return {};auto p=u.substr(site.size());p=p.substr(0,p.find_first_of("?#"));return p.empty()?"/":p;}
inline std::optional<std::string> asset(const std::string& u){auto p=decode(path(u));if(!p||p->empty()||p->find('%')!=std::string::npos||p->find(':')!=std::string::npos)return {};for(size_t i=0;i<p->size();){auto n=p->find('/',i);auto part=p->substr(i,n-i);if(part==".."||part==".")return {};if(n==std::string::npos)break;i=n+1;}return p;}
struct Route{std::string attribute,id;};
inline std::optional<Route> gameRoute(const std::string& u){auto p=path(u);if(p.rfind("/new/",0)==0)p=p.substr(4);std::smatch m;
 if(std::regex_match(p,m,std::regex("/play/community/([1-9][0-9]{0,14})(/[^/]+)?/?")))return Route{"data-community",m[1]};
 if(!std::regex_match(p,m,std::regex("/play/([^/]+)/?")))return {};std::string id=m[1];if(id=="test")id="crossroads";if(!games.count(id))return {};return Route{"data-game",id};
}
inline bool gameLocation(const std::string& u){auto p=path(u);return gameRoute(u).has_value()||p=="/build"||p=="/build/"||p=="/build/index.html"||p=="/new/build"||p=="/new/build/"||p=="/new/build/index.html";}
inline std::optional<std::string> launch(const std::string& u){
 if(u.size()>512||u.find('#')!=std::string::npos)return {};
 if(own(u)&&gameLocation(u))return u;
 auto q=u.find('?');auto base=u.substr(0,q);bool build=base=="epikblox://build"||base=="epikblox://build/";if(!build&&base!="epikblox://play"&&base!="epikblox://play/")return {};
 std::map<std::string,std::string> args;if(q!=std::string::npos){size_t at=q+1;while(at<u.size()){auto end=u.find('&',at);auto pair=u.substr(at,end-at);auto eq=pair.find('=');if(eq==std::string::npos)return {};auto k=decode(pair.substr(0,eq)),v=decode(pair.substr(eq+1));if(!k||!v||args.count(*k))return {};args[*k]=*v;if(end==std::string::npos)break;at=end+1;}}
 for(auto&a:args)if(a.first!="game"&&(a.first!="serverId"||build))return {};
 if(build){if(args.count("game")&&!uuid(args["game"]))return {};return site+"/build"+(args.count("game")?"?game="+args["game"]:"");}
 if(!args.count("game"))return {};auto id=args["game"];if(id=="test")id="crossroads";std::string p;
 if(games.count(id))p="/play/"+id+"/";else if(std::regex_match(id,std::regex("community:[1-9][0-9]{0,14}")))p="/play/community/"+id.substr(10)+"/";else return {};
 if(args.count("serverId")){if(!uuid(args["serverId"]))return {};p+="?serverId="+args["serverId"];}return site+p;
}
struct Range{uint64_t start=0,length=0;bool partial=false;};
inline std::optional<Range> range(const std::string& value,uint64_t size){if(value.empty())return Range{0,size,false};std::smatch m;if(!size||!std::regex_match(value,m,std::regex("bytes=([0-9]*)-([0-9]*)"))||(m[1].str().empty()&&m[2].str().empty()))return {};try{uint64_t a=0,b=size-1;if(m[1].str().empty()){auto n=std::stoull(m[2]);if(!n)return {};a=n>size?0:size-n;}else{a=std::stoull(m[1]);if(!m[2].str().empty())b=std::min<uint64_t>(b,std::stoull(m[2]));}if(a>=size||a>b)return {};return Range{a,b-a+1,true};}catch(...){return {};}}
}
