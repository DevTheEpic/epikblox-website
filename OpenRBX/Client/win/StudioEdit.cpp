#include "StudioEdit.h"
#include "tool/Dragger.h"
#include "humanoid/Humanoid.h"
#include "util/ContentProvider.h"
#include "util/RunStateOwner.h"
#include "v8datamodel/Camera.h"
#include "v8datamodel/Commands.h"
#include "v8datamodel/ModelInstance.h"
#include "v8datamodel/Selection.h"
#include "v8datamodel/PartInstance.h"
#include "v8world/SpatialHash.h"
#include "v8world/World.h"
#include "v8world/Primitive.h"
#include <cmath>
namespace StudioEdit {
using namespace RBX;
typedef std::vector<boost::shared_ptr<Instance> > Items;
static void geometry(Instance* item,std::vector<PartInstance*>& parts,Extents& bounds)
{
    if(PartInstance* part=dynamic_cast<PartInstance*>(item)){parts.push_back(part);bounds.unionWith(part->getExtentsWorld());}
    for(unsigned i=0;i<item->numChildren();++i)geometry(item->getChild(i),parts,bounds);
}
static float gridAbove(float y,float grid){
    return ceilf((y-.00001f)/grid)*grid;
}
void place(DataModel* dm,Instance* object)
{
    std::vector<PartInstance*> parts;Extents bounds;geometry(object,parts,bounds);
    if(parts.empty())return;
    Workspace* world=dm->getWorkspace();
    const G3D::CoordinateFrame view=world->getCamera()->getCameraCoordinateFrame();
    ContactManager& contacts=world->getWorld()->getContactManager();
    const G3D::Vector3 half=(bounds.max()-bounds.min())*.5f;
    const G3D::Vector3 aim=view.translation+view.lookVector()*5.f;
    G3D::Vector3 center=Dragger::toGrid(aim), best;
    const G3D::Vector3 grid=Dragger::dragSnap();
    float bestDistance=FLT_MAX;
    const float sx=std::max(grid.x,ceilf(half.x*2/grid.x)*grid.x);
    const float sz=std::max(grid.z,ceilf(half.z*2/grid.z)*grid.z);
    const int offsets[][2]={{0,0},{1,0},{-1,0},{0,1},{0,-1},{1,1},{1,-1},{-1,1},{-1,-1}};
    for(unsigned n=0;n<sizeof(offsets)/sizeof(offsets[0]);++n){
        G3D::Vector3 at=center+G3D::Vector3(offsets[n][0]*sx,0,offsets[n][1]*sz),hit;
        float distance;
        G3D::Vector3 origin(at.x,std::max(at.y,view.translation.y)+.02f,at.z);
        if(contacts.getHitLegacy(G3D::Ray::fromOriginAndDirection(origin,-G3D::Vector3::unitY()),NULL,NULL,hit,distance,origin.y-at.y+std::max(6.f,half.y)))
            at.y=gridAbove(hit.y+half.y,grid.y);
        for(unsigned layer=0;layer<1024;++layer){
            G3D::Array<Primitive*> nearby;
            Extents box(at-half,at+half);contacts.getPrimitivesTouchingExtents(box,NULL,nearby);
            float top=at.y;
            for(int j=0;j<nearby.size();++j){
                Extents other=nearby[j]->getExtentsWorld();
                G3D::Vector3 overlap=box.max().min(other.max())-box.min().max(other.min());
                if(overlap.x>.0001f && overlap.y>.0001f && overlap.z>.0001f)
                    top=std::max(top,gridAbove(other.max().y+half.y,grid.y));
            }
            if(top<=at.y){
                float score=(at-aim).squaredMagnitude();
                if(score<bestDistance){best=at;bestDistance=score;}
                break;
            }
            at.y=top;
        }
    }
    if(bestDistance==FLT_MAX)throw std::runtime_error("There is no clear spot near the camera. Aim at an open area and try again.");
    const G3D::Vector3 delta=best-(bounds.min()+bounds.max())*.5f;
    for(size_t i=0;i<parts.size();++i){G3D::CoordinateFrame pose=parts[i]->getCoordinateFrame();pose.translation+=delta;parts[i]->setCoordinateFrame(pose);}
}
void insert(DataModel* dm,Instance* parent,const boost::shared_ptr<Instance>& object)
{
    if(!object || !parent || !object->canSetParent(parent))throw std::runtime_error("Choose a compatible parent in Explorer.");
    std::auto_ptr<UndoState> undo(new UndoState);std::auto_ptr<RedoState> redo(new RedoState);
    undo->addParentProperty(*object);object->setParent(parent);redo->addParentProperty(*object);
    dm->pushState("Insert "+object->getClassName().toString(),undo.release(),redo.release());
    dm->create<Selection>()->setSelection(object.get());dm->setDirty(true);
}
void insertPart(DataModel* dm,Instance* parent)
{
    boost::shared_ptr<PartInstance> part=Creatable<Instance>::create<PartInstance>();
    place(dm,part.get());insert(dm,parent,part);
}
void insertNpc(DataModel* dm,Instance* parent)
{
    boost::shared_ptr<ModelInstance> model=Humanoid::loadDefaultCharacter();
    Humanoid* actor=Humanoid::modelIsCharacter(model.get());
    if(!actor->getTorso())throw std::runtime_error("The NPC template is missing its Torso.");
    model->setName("Noob");place(dm,model.get());actor->buildJoints();
    insert(dm,parent,model);
}
static void checkMove(DataModel* dm,Instance* target,Items& roots,Items& parents)
{
    if(dm->create<RunService>()->getRunState()!=RS_NORMAL)throw std::runtime_error("Stop the playtest before moving objects in Explorer.");
    if(!target || target->getRootAncestor()!=dm)throw std::runtime_error("Drop on a container in this place.");
    Selection* selection=dm->create<Selection>();
    for(Items::const_iterator it=selection->begin();it!=selection->end();++it){
        Instance* obj=it->get();
        if(dynamic_cast<Service*>(obj))throw std::runtime_error("Services stay at the top of the place. You can move their contents.");
        bool nested=false;
        for(Instance* p=obj->getParent();p && !nested;p=p->getParent())nested=selection->isSelected(p);
        if(nested || obj->getParent()==target)continue;
        if(obj==target || target->isDescendentOf(obj))throw std::runtime_error("An object cannot be moved inside itself or one of its children.");
        if(!obj->canSetParent(target))throw std::runtime_error(target->getClassName().toString()+" cannot contain "+obj->getClassName().toString()+". Choose a different container.");
        roots.push_back(*it);parents.push_back(shared_from(obj->getParent()));
    }
}
bool canMoveSelection(DataModel* dm,Instance* target)
{
    Items roots,parents;
    try{checkMove(dm,target,roots,parents);return !roots.empty();}
    catch(const std::exception&){return false;}
}
void moveSelection(DataModel* dm,Instance* target)
{
    Items roots,parents;checkMove(dm,target,roots,parents);
    if(roots.empty())return;
    std::auto_ptr<UndoState> before(new UndoState);std::auto_ptr<RedoState> after(new RedoState);
    for(size_t i=0;i<roots.size();++i)before->addParentProperty(*roots[i]);
    try{for(size_t i=0;i<roots.size();++i){roots[i]->setParent(target);after->addParentProperty(*roots[i]);}}
    catch(...){for(size_t i=roots.size();i>0;--i)if(roots[i-1]->getParent()!=parents[i-1].get())roots[i-1]->setParent(parents[i-1].get());throw;}
    dm->pushState("Move in Explorer",before.release(),after.release());dm->setDirty(true);
}
}
