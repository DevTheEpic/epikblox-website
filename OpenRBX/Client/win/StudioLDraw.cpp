#include "StudioEdit.h"
#include "v8datamodel/Workspace.h"
#include "v8datamodel/ModelInstance.h"
#include "v8datamodel/PartInstance.h"
#include <fstream>
#include <sstream>
#include <map>
#include <set>
#include <vector>
#include <cmath>

namespace StudioEdit {
namespace {
using namespace RBX;
using G3D::CoordinateFrame;
using G3D::Matrix3;
using G3D::Vector3;
struct Entry {
    unsigned line;
    int color;
    std::string name;
    CoordinateFrame pose;
};
typedef std::map<std::string,std::vector<Entry> > Sections;
struct Brick { const char* id; int x,z; bool plate; };
const Brick bricks[]={
    {"3001.dat",4,2,false},{"3002.dat",3,2,false},{"3003.dat",2,2,false},
    {"3004.dat",2,1,false},{"3005.dat",1,1,false},{"3010.dat",4,1,false},
    {"3020.dat",4,2,true},{"3021.dat",3,2,true},{"3022.dat",2,2,true},
    {"3023.dat",2,1,true},{"3023a.dat",2,1,true},{"3023b.dat",2,1,true},{"3024.dat",1,1,true}
};
std::runtime_error problem(unsigned line,const std::string& reason)
{
    std::ostringstream s;s<<"LDraw line "<<line<<": "<<reason;return std::runtime_error(s.str());
}
std::string nameAfter(std::istream& row)
{
    std::string name;std::getline(row,name);
    const size_t first=name.find_first_not_of(" \t\r");
    if(first==std::string::npos)return "";
    name=name.substr(first,name.find_last_not_of(" \t\r")-first+1);
    for(size_t i=0;i<name.size();++i)if(name[i]>='A' && name[i]<='Z') name[i]=char(name[i]-'A'+'a');
    return name;
}
BrickColor colorFor(int code,const BrickColor& inherited,unsigned line)
{
    if(code==16)return inherited;
    static const int colors[][2]={{0,26},{1,23},{2,28},{3,107},{4,21},{5,124},{6,25},{7,2},{8,27},{9,102},{10,37},{11,116},{12,100},{13,9},{14,24},{15,1},{19,5},{25,106},{70,192},{71,194},{72,199}};
    for(size_t i=0;i<sizeof(colors)/sizeof(colors[0]);++i)if(colors[i][0]==code)return BrickColor(colors[i][1]);
    std::ostringstream message;message<<"colour "<<code<<" is not supported.";throw problem(line,message.str());
}
void readEntry(std::istream& row,Entry& item)
{
    float t[3],m[3][3];const float sign[]={1,-1,-1};
    if(!(row>>item.color))throw problem(item.line,"expected a numeric colour.");
    for(int i=0;i<3;++i)if(!(row>>t[i]) || !_finite(t[i]) || fabsf(t[i])>2000000.f)throw problem(item.line,"invalid position.");
    Matrix3 rotation;
    for(int i=0;i<3;++i)for(int j=0;j<3;++j){
        if(!(row>>m[i][j]) || !_finite(m[i][j]))throw problem(item.line,"invalid rotation.");
        rotation[i][j]=m[i][j]*sign[i]*sign[j];
    }
    for(int i=0;i<3;++i)for(int j=i;j<3;++j)
        if(fabsf(rotation.getColumn(i).dot(rotation.getColumn(j))-(i==j?1.f:0.f))>.002f)
            throw problem(item.line,"scaled or sheared brick transforms cannot be represented.");
    if(rotation.determinant()<0.f)throw problem(item.line,"mirrored brick transforms are not supported.");
    item.pose=CoordinateFrame(rotation,Vector3(t[0],-t[1],-t[2])*.05f);
    item.name=nameAfter(row);
    if(item.name.empty() || item.name.size()>200)throw problem(item.line,"expected a brick or submodel name.");
}
void expand(const Sections& all,const std::string& name,Instance* model,const CoordinateFrame& frame,const BrickColor& inherited,
            std::set<std::string>& stack,unsigned& objects,unsigned origin)
{
    if(stack.size()>=32 || !stack.insert(name).second)throw problem(origin,"cyclic or overly deep submodel reference to "+name+".");
    const std::vector<Entry>& entries=all.find(name)->second;
    for(size_t i=0;i<entries.size();++i){
        const Entry& item=entries[i];
        if(++objects>10000)throw problem(item.line,"this import exceeds 10,000 objects.");
        BrickColor color=colorFor(item.color,inherited,item.line);
        CoordinateFrame pose=frame*item.pose;
        if(all.count(item.name)){
            boost::shared_ptr<ModelInstance> group=Creatable<Instance>::create<ModelInstance>();
            group->setName(item.name);group->setParent(model);expand(all,item.name,group.get(),pose,color,stack,objects,item.line);continue;
        }
        const Brick* shape=NULL;
        for(size_t b=0;b<sizeof(bricks)/sizeof(bricks[0]);++b)if(item.name==bricks[b].id){shape=&bricks[b];break;}
        if(!shape)throw problem(item.line,"unsupported brick or missing embedded submodel "+item.name+".");
        boost::shared_ptr<PartInstance> part=Creatable<Instance>::create<PartInstance>();
        const float height=shape->plate?.4f:1.2f;
        part->setName(item.name);part->setFormFactorXml(shape->plate?PartInstance::PLATE:PartInstance::BRICK);
        part->setPartSizeXml(Vector3(float(shape->x),height,float(shape->z)));part->setColor(color);
        pose.translation=pose.pointToWorldSpace(Vector3(0,-height*.5f,0));
        part->setCoordinateFrame(pose);part->setParent(model);
    }
    stack.erase(name);
}
}
void importLDraw(RBX::DataModel* dm,const char* file)
{
    std::ifstream input(file,std::ios::binary);if(!input)throw std::runtime_error("The LDraw file could not be opened.");
    input.seekg(0,std::ios::end);if(input.tellg()>4*1024*1024)throw std::runtime_error("LDraw imports are limited to 4 MiB.");input.seekg(0);
    Sections sections;std::string root,current,raw;bool multipart=false,outside=false;unsigned line=0,entries=0;
    while(std::getline(input,raw)){
        ++line;if(raw.size()>8192)throw problem(line,"the line is longer than 8192 bytes.");
        if(line==1 && raw.compare(0,3,"\xef\xbb\xbf")==0)raw.erase(0,3);
        std::istringstream row(raw);row>>std::ws;if(row.eof())continue;int type;
        if(!(row>>type))throw problem(line,"expected a numeric line type.");
        if(type==0){
            std::string meta;row>>meta;
            if(meta=="FILE"){
                current=nameAfter(row);if(current.empty() || current.size()>200 || sections.count(current))throw problem(line,"empty or duplicate submodel name.");
                if(!multipart){if(entries)throw problem(line,"model geometry precedes the first FILE section.");root=current;}
                multipart=true;outside=false;sections[current];
            }else if(meta=="NOFILE"){outside=true;}
            else if(meta=="!TEXMAP" || meta=="!DATA" || meta=="!COLOUR" || meta=="!:")throw problem(line,meta+" is not supported by the brick importer.");
            continue;
        }
        if(outside)throw problem(line,"geometry is outside a FILE section.");
        if(type!=1)throw problem(line,"only brick and submodel references are supported; raw lines and polygon geometry cannot be imported.");
        if(++entries>10000)throw problem(line,"this import exceeds 10,000 references.");
        Entry item;item.line=line;readEntry(row,item);sections[current].push_back(item);
    }
    if(input.bad())throw std::runtime_error("The LDraw file could not be read completely.");
    if(!sections.count(root) || sections[root].empty())throw std::runtime_error("The main LDraw model has no brick references.");
    boost::shared_ptr<RBX::ModelInstance> model=RBX::Creatable<RBX::Instance>::create<RBX::ModelInstance>();model->setName(root.empty()?"LDraw model":root);
    std::set<std::string> stack;unsigned objects=0;expand(sections,root,model.get(),CoordinateFrame(),BrickColor::legoGray(),stack,objects,1);
    place(dm,model.get());insert(dm,dm->getWorkspace(),model);
}
}
