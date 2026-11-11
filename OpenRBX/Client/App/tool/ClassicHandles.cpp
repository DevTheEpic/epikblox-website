#include "tool/ToolsArrow.h"
#include "tool/Dragger.h"
#include <G3D/Ray.h>
#include "rbxgraphics/Adorn.h"
#include "util/UIEvent.h"
#include "v8datamodel/Camera.h"
#include "v8datamodel/Commands.h"
#include "v8datamodel/DataModel.h"
#include "v8datamodel/PartInstance.h"
#include "v8datamodel/Selection.h"
#include <cmath>
#include <set>

namespace RBX {
using G3D::CoordinateFrame;
using G3D::Vector2;
using G3D::Vector3;
namespace ClassicEdit {

Items selectedRoots(Workspace* workspace)
{
	Selection* selection = ServiceProvider::create<Selection>(workspace);
	Items result;
	for (Items::const_iterator it = selection->begin(); it != selection->end(); ++it) {
		if (dynamic_cast<Service*>(it->get())) continue;
		Instance* p = (*it)->getParent();
		while (p && !selection->isSelected(p)) p = p->getParent();
		if (!p) result.push_back(*it);
	}
	return result;
}

static void collectParts(const boost::shared_ptr<Instance>& object, Parts& parts)
{
	boost::shared_ptr<PartInstance> part = boost::dynamic_pointer_cast<PartInstance>(object);
	if (part) parts.push_back(part);
	for (unsigned i=0; i<object->numChildren(); ++i) collectParts(shared_from(object->getChild(i)), parts);
}

Parts selectedParts(Workspace* workspace)
{
	Parts parts;
	Items roots = selectedRoots(workspace);
	for (Items::iterator it=roots.begin(); it!=roots.end(); ++it)
		if (workspace->contains(it->get())) collectParts(*it, parts);
	return parts;
}

static Vector3 corner(const CoordinateFrame& frame, const Vector3& half, int i)
{
	return frame.pointToWorldSpace(Vector3(i&1 ? half.x : -half.x, i&2 ? half.y : -half.y, i&4 ? half.z : -half.z));
}

static void bounds(const Parts& parts, CoordinateFrame& frame, Vector3& half, bool local)
{
	if (local && parts.size()==1) {
		frame = parts[0]->getCoordinateFrame();
		half = parts[0]->getPartSizeXml()*0.5f;
		return;
	}
	Vector3 low = parts[0]->getCoordinateFrame().translation, high = low;
	for (size_t i=0;i<parts.size();++i) {
		Vector3 size = parts[i]->getPartSizeXml()*0.5f;
		for (int j=0;j<8;++j) {
			Vector3 v=corner(parts[i]->getCoordinateFrame(),size,j);
			for (int k=0;k<3;++k) { low[k]=std::min(low[k],v[k]); high[k]=std::max(high[k],v[k]); }
		}
	}
	frame = CoordinateFrame((high+low)*0.5f);
	half = (high-low)*0.5f;
}

static bool project(Workspace* w, const G3D::Rect2D& vp, const Vector3& world, Vector2& screen)
{
	const G3D::GCamera& camera=w->getGCamera();
	if (camera.getCoordinateFrame().pointToObjectSpace(world).z >= -0.1f) return false;
	screen = camera.project(world,vp).xy();
	return true;
}

void drawSelection(Workspace* w, Adorn* adorn)
{
	const G3D::Rect2D vp=adorn->getViewport();
	const Vector3 eye=w->getGCamera().getCoordinateFrame().translation;
	const G3D::Color4 blue(.10f,.60f,1.f,1.f);
	Parts parts=selectedParts(w);
	adorn->setObjectToWorldMatrix(CoordinateFrame());
	for (size_t n=0;n<parts.size();++n) {
		Vector3 half=parts[n]->getPartSizeXml()*.5f+Vector3(.009f,.009f,.009f);
		const CoordinateFrame& pose=parts[n]->getCoordinateFrame();
		const Vector3 localEye=pose.pointToObjectSpace(eye);
		const int faceCorners[3][4]={{0,2,6,4},{0,4,5,1},{0,1,3,2}};
		for(int axis=0;axis<3;++axis){
			const int sign=localEye[axis]>0 ? 1<<axis : 0;
			if(fabsf(localEye[axis])<=half[axis]) continue;
			const int* c=faceCorners[axis];
			adorn->quad(corner(pose,half,c[0]|sign),corner(pose,half,c[1]|sign),corner(pose,half,c[2]|sign),corner(pose,half,c[3]|sign),G3D::Color4(.48f,.78f,1.f,.055f));
		}
		for (int j=0;j<8;++j) for (int bit=1;bit<=4;bit*=2) {
			if (j&bit) continue;
			Vector3 a=corner(pose,half,j),b=corner(pose,half,j|bit);
			Vector3 mid=(a+b)*.5f, side=(b-a).cross(mid-eye);
			if (side.squaredMagnitude()<1e-8f) continue;
			side.unitize();
			Vector2 p,q;
			if (!project(w,vp,mid,p) || !project(w,vp,mid+side,q)) continue;
			float pixels=(q-p).length();
			if (pixels<.001f) continue;
			Vector3 up=side*(1.80f/pixels);
			adorn->quad(a-up,b-up,b+up,a+up,blue);
		}
	}
}

static void recordGeometry(XmlState& state, PartInstance* part, bool size)
{
	state.addProperty(Reflection::Property(PartInstance::prop_CFrame,part));
	if (size) state.addProperty(Reflection::Property(PartInstance::prop_Size,part));
}

void rotateSelection(Workspace* w, bool tilt)
{
	Parts parts=selectedParts(w);
	if (parts.empty()) return;
	CoordinateFrame frame; Vector3 half;
	bounds(parts,frame,half,false);
	G3D::Matrix3 turn=G3D::Matrix3::fromAxisAngle(tilt?Vector3::unitX():Vector3::unitY(),1.57079632679f);
	std::auto_ptr<UndoState> before(new UndoState);
	std::auto_ptr<RedoState> after(new RedoState);
	for (size_t i=0;i<parts.size();++i) {
		PartInstance* part=parts[i].get();
		recordGeometry(*before,part,false);
		CoordinateFrame pose=part->getCoordinateFrame();
		pose.translation=frame.translation+turn*(pose.translation-frame.translation);
		pose.rotation=turn*pose.rotation;
		part->setCoordinateFrame(pose);
		recordGeometry(*after,part,false);
	}
	w->getDataState().pushState(tilt?"Tilt":"Rotate", before.release(),after.release());
	w->getDataState().setDirty(true);
}

struct HandlePosition {
	Vector2 root, end, along;
	Vector3 face, direction, tip;
	float size, depth, unitsPerPixel;
};
static const float moveLength = 75.f;
static const float headLength = 39.f;
static const float shaftRadius = 6.f;
static const float headRadius = 18.f;
static const float ballRadius = 28.f;
static const float ballOffset = 40.f;

static bool placeHandle(Workspace* w,const G3D::Rect2D& vp,const CoordinateFrame& frame,const Vector3& half,int h,bool resize,HandlePosition& p)
{
	const int axis = h/2;
	Vector3 v = Vector3::zero();
	v[axis] = (h%2) ? -1.f : 1.f;
	p.direction = frame.vectorToWorldSpace(v);
	p.face = frame.translation+p.direction*half[axis];
	const G3D::GCamera& camera = w->getGCamera();
	const CoordinateFrame& view = camera.getCoordinateFrame();
	p.depth = -view.pointToObjectSpace(p.face).z;
	if(p.depth < .15f) return false;
	Vector2 offset, right;
	if(!project(w,vp,p.face,p.root) || !project(w,vp,p.face+p.direction*.1f,offset) ||
	   !project(w,vp,p.face+view.rightVector(),right)) return false;
	const Vector2 projected = offset-p.root;
	float pixelsPerStud = (right-p.root).length();
	if(projected.squaredLength()<.000001f || pixelsPerStud<.0001f) return false;
	const Vector3 sight = (p.face-view.translation).direction();
	if(fabsf(sight.dot(p.direction))>.9985f) return false;
	const float beyond = std::max(0.f,(frame.translation-view.translation).length()-16.f);
	p.size = 1.f+.25f*beyond/(beyond+70.f);
	p.along = projected.direction();
	const float length = (resize ? ballOffset : moveLength)*p.size;
	p.end = p.root+p.along*length;
	const float depthRate = p.direction.dot(view.lookVector());
	const float initialPixels = projected.length()*10.f*(1.f+.1f*depthRate/p.depth);
	const float divisor = initialPixels-length*depthRate/p.depth;
	float depth = divisor>.0001f ? p.depth+depthRate*length/divisor : 1.5f*p.depth;
	depth = std::max(p.depth*.55f,std::min(p.depth*1.5f,depth));
	const G3D::Ray ray = camera.worldRay(p.end.x,p.end.y,vp);
	p.tip = ray.origin+ray.direction*((depth-view.lookVector().dot(ray.origin-view.translation))/view.lookVector().dot(ray.direction));
	p.unitsPerPixel = depth/(p.depth*pixelsPerStud);
	return true;
}

static int hitHandle(Workspace* w,const G3D::Rect2D& vp,const CoordinateFrame& frame,const Vector3& half,
	bool resize,const Vector2& mouse,HandlePosition& hit)
{
	int best=-1; float bestScore=1e20f,nearest=1e20f;
	for(int h=0;h<6;++h) {
		HandlePosition p;
		if(!placeHandle(w,vp,frame,half,h,resize,p)) continue;
		float score;
		if(resize) {
			score=(mouse-p.end).length()/(ballRadius*p.size+2.f);
		} else {
			const Vector2 off=mouse-p.root;
			const float along=off.dot(p.along);
			const float length=moveLength*p.size;
			const float shaft=length-headLength*p.size;
			const float clamped=std::max(0.f,std::min(along,length));
			const float width=clamped<shaft?shaftRadius*p.size:headRadius*(length-clamped)/headLength;
			score=(off-p.along*clamped).length()/(width+3.f*p.size);
		}
		if(score<=1.f && (score<bestScore-.001f || (fabsf(score-bestScore)<=.001f && p.depth<nearest))) {
			best=h;bestScore=score;nearest=p.depth;hit=p;
		}
	}
	return best;
}

static bool axisPosition(const G3D::GCamera& camera,const G3D::Rect2D& vp,const Vector2& mouse,
	const Vector3& face,const Vector3& axis,float& position)
{
	const G3D::Ray ray=camera.worldRay(mouse.x,mouse.y,vp);
	const Vector3 sight=ray.direction.direction();
	const float cosine=axis.dot(sight);
	const float denominator=1.f-cosine*cosine;
	if(denominator<.0001f) return false;
	const Vector3 delta=face-ray.origin;
	position=(cosine*sight.dot(delta)-axis.dot(delta))/denominator;
	return true;
}

static G3D::Color4 litColor(const G3D::Color4& base,const Vector3& normal,const Vector3& light,const Vector3& view,bool hover)
{
	const float diffuse=.48f+.48f*std::max(0.f,normal.dot(light));
	const float shine=.48f*powf(std::max(0.f,normal.dot((light+view).direction())),18.f)+(hover?.12f:0.f);
	return G3D::Color4(std::min(1.f,base.r*diffuse+shine),std::min(1.f,base.g*diffuse+shine),std::min(1.f,base.b*diffuse+shine),1);
}

static void drawBall(Adorn* adorn,const HandlePosition& p,const CoordinateFrame& camera,const Vector3& light,bool hover)
{
	const int slices=24, rings=8;
	const float pi=3.14159265f,radius=ballRadius*p.size*p.unitsPerPixel;
	const float depth=-camera.pointToObjectSpace(p.tip).z;
	const G3D::Color4 base(.09f,.50f,1.f,1);
	Vector3 lower[slices+1],upper[slices+1],normals[slices+1],next[slices+1];
	float cosine[slices+1],sine[slices+1];
	for(int i=0;i<=slices;++i){
		const float theta=i*(2*pi/slices);
		cosine[i]=cosf(theta);sine[i]=sinf(theta);
		normals[i]=camera.rightVector()*cosine[i]+camera.upVector()*sine[i];
		lower[i]=p.tip+normals[i]*radius;
	}
	for(int j=1;j<=rings;++j){
		const float latitude=pi*.5f*j/rings,ring=cosf(latitude),front=sinf(latitude);
		for(int i=0;i<=slices;++i){
			const Vector3 radial=(camera.rightVector()*cosine[i]+camera.upVector()*sine[i])*ring;
			next[i]=radial-camera.lookVector()*front;
			upper[i]=camera.translation+(p.tip-camera.translation+radial*radius)*(1.f-front*radius/depth);
		}
		for(int i=0;i<slices;++i){
			const Vector3 normal=(normals[i]+normals[i+1]+next[i]+next[i+1]).direction();
			adorn->quad(lower[i],lower[i+1],upper[i+1],upper[i],litColor(base,normal,light,-camera.lookVector(),hover));
		}
		std::copy(upper,upper+slices+1,lower);std::copy(next,next+slices+1,normals);
	}
}

static void drawArrow(Adorn* adorn,const HandlePosition& p,const Vector3& eye,const Vector3& light,const G3D::Color4& color,bool hover)
{
	const Vector3 axis=(p.tip-p.face).direction();
	const Vector3 first=axis.cross(fabsf(axis.y)<.8f?Vector3::unitY():Vector3::unitX()).direction();
	const Vector3 second=axis.cross(first);
	const Vector3 shoulder=p.face+(p.tip-p.face)*(1.f-headLength/moveLength);
	const float unit=p.unitsPerPixel*p.size;
	const int sides=16;
	for(int i=0;i<sides;++i){
		float a=i*(6.28318531f/sides),b=(i+1)*(6.28318531f/sides);
		Vector3 n=first*cosf(a)+second*sinf(a),m=first*cosf(b)+second*sinf(b);
		Vector3 outward=(n+m).direction();
		Vector3 foot=p.face+n*(shaftRadius*unit),footNext=p.face+m*(shaftRadius*unit);
		Vector3 rim=shoulder+n*(headRadius*unit),rimNext=shoulder+m*(headRadius*unit);
		Vector3 view=(eye-((p.face+shoulder)*.5f+outward*(shaftRadius*unit))).direction();
		if(outward.dot(view)>0) adorn->quad(foot,footNext,shoulder+m*(shaftRadius*unit),shoulder+n*(shaftRadius*unit),litColor(color,outward,light,view,hover));
		view=(eye-shoulder).direction();
		if(axis.dot(view)<0) adorn->quad(shoulder+n*(shaftRadius*unit),shoulder+m*(shaftRadius*unit),rimNext,rim,litColor(color,-axis,light,view,hover));
		Vector3 normal=(outward*(p.tip-shoulder).length()+axis*(headRadius*unit)).direction();
		view=(eye-(rim+rimNext+p.tip)/3.f).direction();
		if(normal.dot(view)>0) adorn->quad(rim,rimNext,p.tip,p.tip,litColor(color,normal,light,view,hover));
	}
}
}

void ClassicHandlesTool::render3dAdorn(Adorn* adorn)
{
	using namespace ClassicEdit;
	Parts parts=selectedParts(workspace);
	if(parts.empty()) return;
	CoordinateFrame frame;
	Vector3 half;
	bounds(parts,frame,half,resizeMode);
	const CoordinateFrame& camera=workspace->getGCamera().getCoordinateFrame();
	const Vector3 key=(-camera.rightVector()+camera.upVector()*1.6f-camera.lookVector()*1.5f).direction();
	const G3D::Color4 colors[3]={G3D::Color4(1.f,.19f,.14f,1),G3D::Color4(.19f,.91f,.15f,1),G3D::Color4(.14f,.46f,1.f,1)};
	adorn->setObjectToWorldMatrix(CoordinateFrame());
	HandlePosition handles[6];
	std::vector<std::pair<float,int> > order;
	for(int h=0;h<6;++h){
		if(placeHandle(workspace,adorn->getViewport(),frame,half,h,resizeMode,handles[h]))
			order.push_back(std::make_pair(-handles[h].depth,h));
	}
	std::sort(order.begin(),order.end());
	for(size_t i=0;i<order.size();++i){
		const int h=order[i].second;
		const bool hover=(captured()?handle:hoverHandle)==h;
		if(resizeMode) drawBall(adorn,handles[h],camera,key,hover);
		else drawArrow(adorn,handles[h],camera.translation,key,colors[h/2],hover);
	}
}

void ClassicHandlesTool::onMouseIdle(const UIEvent& e)
{
	using namespace ClassicEdit;
	ArrowToolBase::onMouseIdle(e);
	if(captured()) return;
	Parts parts=selectedParts(workspace);
	int next=-1;
	if(!parts.empty()) {
		CoordinateFrame frame;Vector3 half;HandlePosition hit;
		bounds(parts,frame,half,resizeMode);
		next=hitHandle(workspace,G3D::Rect2D::xywh(0,0,e.windowSize.x,e.windowSize.y),frame,half,resizeMode,
			Vector2(e.mousePosition.x,e.mousePosition.y),hit);
	}
	if(next!=hoverHandle){hoverHandle=next;workspace->raiseDrawChanged();}
}

MouseCommand* ClassicHandlesTool::onMouseDown(const UIEvent& e)
{
	using namespace ClassicEdit;
	Parts parts=selectedParts(workspace);
	if (parts.empty()) return ArrowToolBase::onMouseDown(e);
	CoordinateFrame frame; Vector3 half;
	bounds(parts,frame,half,resizeMode);
	G3D::Rect2D vp=G3D::Rect2D::xywh(0,0,e.windowSize.x,e.windowSize.y);
	Vector2 mouse(e.mousePosition.x,e.mousePosition.y);
	HandlePosition hit;
	handle=hitHandle(workspace,vp,frame,half,resizeMode,mouse,hit);
	if(handle<0) return ArrowToolBase::onMouseDown(e);
	direction=hit.direction;dragFace=hit.face;dragCamera=workspace->getGCamera();
	dragWindow=Vector2(e.windowSize.x,e.windowSize.y);
	if(!axisPosition(dragCamera,vp,mouse,dragFace,direction,dragStart)){handle=-1;return this;}
	extent=std::max(0.01f,2*half[handle/2]); pivot=frame.translation-direction*(extent*.5f);
	increment=resizeMode?1.f:Dragger::dragSnap()[handle/2];
	if (resizeMode && parts.size()==1 && handle/2==1) {
		if (parts[0]->getFormFactor()==PartInstance::BRICK) increment=1.2f;
		if (parts[0]->getFormFactor()==PartInstance::PLATE) increment=.4f;
	}
	originals.clear(); lastDistance=0;
	undoState.reset(new UndoState());
	for (size_t i=0;i<parts.size();++i) {
		Original initial={parts[i],parts[i]->getCoordinateFrame(),parts[i]->getPartSizeXml()};
		originals.push_back(initial); recordGeometry(*undoState,parts[i].get(),resizeMode);
	}
	capture();
	return this;
}

void ClassicHandlesTool::onMouseMove(const UIEvent& e)
{
	if (handle<0 || !captured()) return;
	float current;
	const G3D::Rect2D vp=G3D::Rect2D::xywh(0,0,dragWindow.x,dragWindow.y);
	if(!ClassicEdit::axisPosition(dragCamera,vp,Vector2(e.mousePosition.x,e.mousePosition.y),dragFace,direction,current))return;
	const float distanceOnAxis=current-dragStart;
	float distance=increment*floorf(distanceOnAxis/increment+.5f);
	if (resizeMode) distance=std::max(distance,increment-extent);
	if (distance==lastDistance) return;
	lastDistance=distance;
	float factor=(extent+distance)/extent;
	for (size_t i=0;i<originals.size();++i) {
		const Original& original=originals[i];
		if (!workspace->contains(original.part.get())) continue;
		CoordinateFrame pose=original.frame;
		if (resizeMode) {
			Vector3 local=pose.vectorToObjectSpace(direction);
			Vector3 size=original.size;
			for (int k=0;k<3;++k) size[k]*=sqrtf(1.f+(factor*factor-1.f)*local[k]*local[k]);
			original.part->setPartSizeXml(size);
			pose.translation+=direction*((pose.translation-pivot).dot(direction)*(factor-1.f));
		} else pose.translation+=direction*distance;
		original.part->setCoordinateFrame(pose);
	}
	workspace->raiseDrawChanged();
}

MouseCommand* ClassicHandlesTool::onMouseUp(const UIEvent& e)
{
	if (captured() && handle>=0) {
		onMouseMove(e);
		if (lastDistance!=0) {
			std::auto_ptr<RedoState> after(new RedoState());
			for (size_t i=0;i<originals.size();++i) ClassicEdit::recordGeometry(*after,originals[i].part.get(),resizeMode);
			workspace->getDataState().pushState(resizeMode?"Resize":"Move",undoState.release(),after.release());
			workspace->getDataState().setDirty(true);
		}
	}
	originals.clear(); undoState.reset(); handle=-1; releaseCapture();
	return this;
}

void ClassicHandlesTool::cancel()
{
	if (handle>=0 && captured()) for (size_t i=0;i<originals.size();++i) {
		Original& start=originals[i];
		if (workspace->contains(start.part.get())) {
			if (resizeMode) start.part->setPartSizeXml(start.size);
			start.part->setCoordinateFrame(start.frame);
		}
	}
	originals.clear(); undoState.reset(); handle=-1; releaseCapture();
}
} // namespace RBX
