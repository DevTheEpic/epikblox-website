#pragma once
#include "humanoid/Humanoid.h"
#include "v8datamodel/JointInstance.h"
#include "util/NormalId.h"

namespace RBX {
namespace RigJoint {
enum Index { RightShoulder,LeftShoulder,RightHip,LeftHip,Neck,Count };
inline const char* name(int i){
	static const char* names[Count]={"Right Shoulder","Left Shoulder","Right Hip","Left Hip","Neck"};
	return names[i];
}
inline PartInstance* limb(Humanoid* h,int i){
	switch(i){case RightShoulder:return h->getRightArm();case LeftShoulder:return h->getLeftArm();
		case RightHip:return h->getRightLeg();case LeftHip:return h->getLeftLeg();default:return h->getHead();}
}
inline void frames(int i,G3D::CoordinateFrame& c0,G3D::CoordinateFrame& c1){
	const bool right=i==RightShoulder||i==RightHip;
	const G3D::Matrix3 axes=normalIdToMatrix3(i==Neck?NORM_Y:right?NORM_X:NORM_X_NEG);
	const float sign=right?1.f:-1.f;
	if(i==Neck){c0=G3D::CoordinateFrame(axes,G3D::Vector3(0,1,0));c1=G3D::CoordinateFrame(axes,G3D::Vector3(0,-.5f,0));}
	else if(i==RightHip||i==LeftHip){c0=G3D::CoordinateFrame(axes,G3D::Vector3(sign,-1,0));c1=G3D::CoordinateFrame(axes,G3D::Vector3(sign*.5f,1,0));}
	else{c0=G3D::CoordinateFrame(axes,G3D::Vector3(sign,.5f,0));c1=G3D::CoordinateFrame(axes,G3D::Vector3(-sign*.5f,.5f,0));}
}
}
}
