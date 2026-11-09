#include "tool/ToolsArrow.h"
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

struct HandlePosition { Vector2 end, root, perStud; Vector3 direction; };

static bool placeHandle(Workspace* w,const G3D::Rect2D& vp,const CoordinateFrame& frame,const Vector3& half,int h,HandlePosition& p)
{
	int axis=h/2;
	Vector3 v=Vector3::zero(); v[axis]=(h%2) ? -1.f : 1.f;
	p.direction=frame.vectorToWorldSpace(v);
	Vector3 face=frame.translation+p.direction*half[axis];
	Vector2 unit;
	if (!project(w,vp,face,p.root) || !project(w,vp,face+p.direction,unit)) return false;
	p.perStud=unit-p.root;
	float pixels=p.perStud.length();
	if (pixels<0.4f) return false;
	p.end=p.root+p.perStud*(25.0f/pixels);
	return true;
}
} // namespace ClassicEdit

void ClassicHandlesTool::render2d(Adorn* adorn)
{
	using namespace ClassicEdit;
	Parts parts=selectedParts(workspace);
	if (parts.empty()) return;
	CoordinateFrame frame; Vector3 half;
	bounds(parts,frame,half,resizeMode);
	const G3D::Color4 colors[3]={G3D::Color4(1,.18f,.12f,1),G3D::Color4(.15f,.82f,.16f,1),G3D::Color4(.18f,.46f,1,1)};
	for (int h=0;h<6;++h) {
		HandlePosition p;
		if (!placeHandle(workspace,adorn->getViewport(),frame,half,h,p)) continue;
		const G3D::Color4 color=resizeMode ? G3D::Color4(.20f,.69f,1,1) : colors[h/2];
		Vector2 along=(p.end-p.root).direction(), normal(-along.y,along.x);
		for (int k=-1;k<=1;++k) adorn->line2d(p.root+normal*float(k),p.end+normal*float(k),color);
		if (resizeMode) {
			// Each face has a round, shaded resize knob, with the light above and to the left.
			for (int y=-7;y<=7;++y) for (int x=-7;x<=7;++x) {
				int z2=49-x*x-y*y;
				if (z2<0) continue;
				float light=.51f+.46f*std::max(0.f,(-.43f*x-.54f*y+.72f*sqrtf(float(z2)))/7.f);
				G3D::Color4 shade(color.r*light,color.g*light,color.b*light,1);
				adorn->line2d(p.end+Vector2(x,y),p.end+Vector2(x+1,y),shade);
			}
		} else {
			for (int k=-6;k<=6;++k) {
				float light=k<0 ? .77f : 1.f;
				adorn->line2d(p.end,p.end-along*13.f+normal*float(k),G3D::Color4(color.r*light,color.g*light,color.b*light,1));
			}
		}
	}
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
	float best=14.f*14.f; handle=-1;
	for (int h=0;h<6;++h) {
		HandlePosition p;
		if (!placeHandle(workspace,vp,frame,half,h,p)) continue;
		Vector2 offset=p.end-mouse;
		float distance=offset.dot(offset);
		if (distance<best) { best=distance;handle=h;direction=p.direction;pixelsPerStud=p.perStud; }
	}
	if (handle<0) return ArrowToolBase::onMouseDown(e);
	extent=std::max(0.01f,2*half[handle/2]); pivot=frame.translation-direction*(extent*.5f);
	increment=1.f;
	if (resizeMode && parts.size()==1 && handle/2==1) {
		if (parts[0]->getFormFactor()==PartInstance::BRICK) increment=1.2f;
		if (parts[0]->getFormFactor()==PartInstance::PLATE) increment=.4f;
	}
	originals.clear(); startMouse=mouse; lastDistance=0;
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
	Vector2 delta=Vector2(e.mousePosition.x,e.mousePosition.y)-startMouse;
	float distance=increment*floorf(delta.dot(pixelsPerStud)/(pixelsPerStud.dot(pixelsPerStud)*increment)+.5f);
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
