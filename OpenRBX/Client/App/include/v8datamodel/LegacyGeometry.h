#ifndef V8DATAMODEL_LEGACYGEOMETRY_H
#define V8DATAMODEL_LEGACYGEOMETRY_H

#include "v8datamodel/custommesh.h"
#include "v8datamodel/PartInstance.h"

namespace RBX {
extern char sWedgePart[];
extern char sCylinderMesh[];

class WedgePart : public DescribedCreatable<WedgePart, PartInstance, sWedgePart>
{
public:
	int material;
	WedgePart() : material(256) { setName(sWedgePart); setFormFactorXml(PartInstance::CUSTOM); }
};

class CylinderMesh : public DescribedCreatable<CylinderMesh, SpecialShape, sCylinderMesh>
{
public:
	G3D::Vector3 offset;
	float bevel, bevelRoundness, bulge;
	int lodX, lodY;

	CylinderMesh() : offset(G3D::Vector3::zero()), bevel(0), bevelRoundness(0), bulge(0), lodX(2), lodY(2)
	{
		setMeshType(CYLINDER_MESH);
	}

	G3D::Vector3 renderSize(const G3D::Vector3& size) const
	{
		const float diameter = std::min(size.x, size.z);
		const G3D::Vector3& scale = getScale();
		return G3D::Vector3(size.y * scale.y, diameter * scale.x, diameter * scale.z);
	}

	G3D::CoordinateFrame renderFrame(const G3D::CoordinateFrame& frame) const
	{
		static const G3D::Matrix3 turn = G3D::Matrix3::fromAxisAngle(G3D::Vector3::unitZ(), 1.57079632679f);
		return G3D::CoordinateFrame(frame.rotation * turn, frame.pointToWorldSpace(offset));
	}

	static NormalId meshFace(NormalId face)
	{
		static const NormalId faces[] = { NORM_Y_NEG, NORM_X, NORM_Z, NORM_Y, NORM_X_NEG, NORM_Z_NEG };
		return faces[face];
	}
};
}

#endif
