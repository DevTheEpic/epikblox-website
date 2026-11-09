#include "v8datamodel/Explosion.h"

#include "rbxgraphics/Adorn.h"
#include "reflection/signal.h"
#include "util/Extents.h"
#include "v8datamodel/ForceField.h"
#include "v8datamodel/PartInstance.h"
#include "v8datamodel/Workspace.h"
#include "v8kernel/Body.h"
#include "v8kernel/Constants.h"
#include "v8world/Primitive.h"
#include "v8world/SpatialHash.h"
#include "v8world/World.h"

#include <G3D/Sphere.h>
#include "humanoid/Humanoid.h"
#include <map>
#include <cmath>

namespace RBX {

char sExplosion[] = "Explosion";

static Reflection::PropDescriptor<Explosion, float> propBlastRadius(
	"BlastRadius", "Data", &Explosion::getBlastRadius, &Explosion::setBlastRadius
);

Reflection::BoundProp<float, 1> Explosion::propBlastPressure("BlastPressure", "Data", &Explosion::blastPressure);
Reflection::BoundProp<G3D::Vector3, 1> Explosion::propPosition("Position", "Data", &Explosion::position);
Reflection::SignalDesc<Explosion, void(boost::shared_ptr<Instance>, float)> signal_Hit("Hit", "part", "distance");

// FUNCTION: WEBSERVICE 0x100e1c60
// FUNCTION: ROBLOX 0x00624ea0
static float surfaceDistance(const Primitive* primitive, const Vector3& center)
{
	const Vector3 relative = primitive->getCoordinateFrame().pointToObjectSpace(center);
	if (primitive->getPrimitiveType() == Geometry::GEOMETRY_BALL)
		return std::max(0.0f, relative.magnitude() - primitive->getRadius());
	const Vector3 half = primitive->getGridSize() * 0.5f;
	return Vector3(std::max(0.0f, fabsf(relative.x) - half.x),
	               std::max(0.0f, fabsf(relative.y) - half.y),
	               std::max(0.0f, fabsf(relative.z) - half.z)).magnitude();
}

void Explosion::doBlast(const G3D::Array<Primitive*>& primitives)
{
	if (blastPressure <= 0.0f) return;
	World* world = Workspace::getMyWorldFast(this);
	std::map<boost::shared_ptr<Humanoid>, float> damage;
	for (int i = 0; i < primitives.size(); ++i) {
		PartInstance* part = PartInstance::fromPrimitive(primitives[i]);
		if (!part || part->getAnchored() || ForceField::partInForceField(part)) continue;
		Humanoid* humanoid = NULL;
		for (Instance* parent = part->getParent(); parent && !humanoid; parent = parent->getParent())
			humanoid = parent->findFirstChildOfType<Humanoid>();
		if (humanoid) {
			float& amount = damage[shared_from(humanoid)];
			amount = std::max(amount, 100.0f * (1.0f - surfaceDistance(primitives[i], position) / blastRadius));
		} else {
			part->destroyJoints();
		}
	}
	world->update();
	for (int i = 0; i < primitives.size(); ++i) {
		Primitive* primitive = primitives[i];
		PartInstance* part = PartInstance::fromPrimitive(primitive);
		if (!part || part->getAnchored() || ForceField::partInForceField(part) || Workspace::getWorldIfInWorkspace(part) != world) continue;
		Vector3 delta = primitive->getCoordinateFrame().translation - position;
		Vector3 direction = delta.squaredMagnitude() < 0.000001f ? Vector3::unitY() : delta.direction();
		float falloff = std::max(0.0f, 1.0f - surfaceDistance(primitive, position) / blastRadius);
		float radius = std::min(primitive->getRadius(), blastRadius);
		float impulse = std::min(blastPressure, 1000000.0f) * radius * radius * 0.00021929825f * falloff;
		Vector3 force = direction * impulse * Constants::kernelStepsPerSec();
		world->ticklePrimitive(primitive, false);
		primitive->getBody()->accumulateForce(force, primitive->getCoordinateFrame().translation);
		primitive->getBody()->accumulateTorque(force * 0.5f * radius);
		world->addedBodyForce();
	}
	for (std::map<boost::shared_ptr<Humanoid>, float>::const_iterator it = damage.begin(); it != damage.end(); ++it)
		it->first->takeDamage(it->second);
}

// FUNCTION: WEBSERVICE 0x100e1f70
// FUNCTION: ROBLOX 0x006251b0
void Explosion::render3dAdorn(Adorn* adorn)
{
	adorn->setObjectToWorldMatrix(CoordinateFrame(position));
	G3D::Sphere sphere(G3D::Vector3::zero(), blastRadius);

	const float fade = G3D::clamp((renderTime() - age) / 0.17f, 0.0f, 1.0f);
	adorn->explosion(sphere, G3D::Color4(1.0f, 0.035f, 0.012f, 0.55f * fade), G3D::Color4::clear());
}

// FUNCTION: WEBSERVICE 0x100e2ea0
// FUNCTION: ROBLOX 0x00625fb0
Explosion::Explosion() : age(0.0f), blastRadius(4.0f), blastPressure(500000.0f)
{
	setName("Explosion");
}

// FUNCTION: WEBSERVICE 0x100e3120
// FUNCTION: ROBLOX 0x00626230
void Explosion::onServiceProvider(const ServiceProvider* oldProvider, const ServiceProvider* newProvider)
{
	stopListening(oldProvider ? oldProvider->find<RunService>() : NULL, this);

	DescribedCreatable<Explosion, Instance, sExplosion>::onServiceProvider(oldProvider, newProvider);

	startListening(newProvider ? newProvider->find<RunService>() : NULL, this);
}

// FUNCTION: WEBSERVICE 0x100e3700
// FUNCTION: ROBLOX 0x00626810
void Explosion::setVisualOnly() { blastPressure = -1.0f; }

void Explosion::setBlastRadius(float _blastRadius)
{
	_blastRadius = G3D::clamp(_blastRadius, 0.0f, 100.0f);

	if (blastRadius != _blastRadius) {
		blastRadius = _blastRadius;
		raisePropertyChanged(propBlastRadius);
	}
}

// FUNCTION: WEBSERVICE 0x100e3750
// FUNCTION: ROBLOX 0x00626860
void Explosion::signalBlast(const G3D::Array<Primitive*>& primitives)
{
	if (!signal_Hit.empty(this)) {
		for (int i = 0; i < primitives.size(); i++) {
			Primitive* primitive = primitives[i];

			PartInstance* part = PartInstance::fromPrimitive(primitive);
			if (part) signal_Hit.fire(this, shared_from<Instance>(part), surfaceDistance(primitive, position));
		}
	}
}

// STUB: WEBSERVICE 0x100e3840
// STUB: ROBLOX 0x00626950
void Explosion::onEvent(const RunService* source, Stepped event)
{
	if (event.step <= 0.0f) return;
	const bool first = age == 0.0f;
	age += event.step;
	if (first && blastRadius > 0.0f && blastPressure >= 0.0f) {
		World* world = Workspace::getMyWorldFast(this);
		if (world) {
			Vector3 half(blastRadius, blastRadius, blastRadius);
			G3D::Array<Primitive*> candidates, hit;
			std::vector<boost::shared_ptr<PartInstance> > held;
			world->getContactManager().getPrimitivesTouchingExtents(Extents::fromCenterCorner(position, half), NULL, candidates);
			for (int i = 0; i < candidates.size(); ++i) {
				PartInstance* part = PartInstance::fromPrimitive(candidates[i]);
				if (part && surfaceDistance(candidates[i], position) <= blastRadius) {
					held.push_back(shared_from(part));
					hit.append(candidates[i]);
				}
			}
			doBlast(hit);
			signalBlast(hit);
		}
	}
	if (age >= renderTime()) setParent(NULL);
}

// FUNCTION: WEBSERVICE 0x100e44b0 FOLDED
// FUNCTION: ROBLOX 0x00633110 FOLDED
bool Explosion::askSetParent(const Instance* instance) const
{
	return true;
}

} // namespace RBX

template class RBX::FactoryProduct<RBX::Explosion, RBX::Instance, RBX::sExplosion>;
template class RBX::Reflection::
	Described<RBX::Explosion, RBX::sExplosion, RBX::FactoryProduct<RBX::Explosion, RBX::Instance, RBX::sExplosion> >;
template class RBX::DescribedCreatable<RBX::Explosion, RBX::Instance, RBX::sExplosion>;
