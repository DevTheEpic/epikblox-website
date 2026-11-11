#include "v8datamodel/factoryregistration.h"

#include "humanoid/Humanoid.h"
#include "script/Script.h"
#include "script/ScriptContext.h"
#include "v8datamodel/Workspace.h"
#include "util/Name.h"
#include "util/Sound.h"
#include "v8datamodel/Accoutrement.h"
#include "v8datamodel/Backpack.h"
#include "v8datamodel/CharacterAppearance.h"
#include "v8datamodel/DebrisService.h"
#include "v8datamodel/Explosion.h"
#include "v8datamodel/Feature.h"
#include "v8datamodel/Flag.h"
#include "v8datamodel/FlagStand.h"
#include "v8datamodel/ForceField.h"
#include "v8datamodel/Decal.h"
#include "v8datamodel/custommesh.h"
#include "v8datamodel/GameSettings.h"
#include "v8datamodel/GeometryService.h"
#include "v8datamodel/GlobalSettings.h"
#include "v8datamodel/Gyro.h"
#include "v8datamodel/Hopper.h"
#include "v8datamodel/JointInstance.h"
#include "v8datamodel/LegacyGeometry.h"
#include "v8datamodel/LocalBackpack.h"
#include "v8datamodel/Message.h"
#include "v8datamodel/Seat.h"
#include "v8datamodel/Selection.h"
#include "v8datamodel/SpawnLocation.h"
#include "v8datamodel/Stats.h"
#include "v8datamodel/TimerService.h"
#include "v8datamodel/UserController.h"
#include "v8datamodel/Value.h"
#include "v8datamodel/Visit.h"

namespace RBX {

extern const char sFolder[] = "Folder";
extern const char sServerScripts[] = "ServerScriptService";
extern const char sServerStorage[] = "ServerStorage";
extern const char sReplicatedStorage[] = "ReplicatedStorage";
char sWedgePart[] = "WedgePart";
char sCylinderMesh[] = "CylinderMesh";
extern const char sManualWeld[] = "ManualWeld";

class ManualWeld : public DescribedCreatable<ManualWeld, Weld, sManualWeld>
{
public:
	int surface0, surface1;
	ManualWeld() : surface0(0), surface1(0) { setName(sManualWeld); }
};

static Reflection::BoundProp<int, 1> wedgeMaterial("Material", "Appearance", &WedgePart::material);
static Reflection::BoundProp<int, 1> surface0("Surface0", "Joint", &ManualWeld::surface0);
static Reflection::BoundProp<int, 1> surface1("Surface1", "Joint", &ManualWeld::surface1);
static Reflection::BoundProp<G3D::Vector3, 1> cylinderOffset("Offset", "Data", &CylinderMesh::offset);
static Reflection::BoundProp<float, 1> cylinderBevel("Bevel", "Data", &CylinderMesh::bevel);
static Reflection::BoundProp<float, 1> cylinderRoundness("Bevel Roundness", "Data", &CylinderMesh::bevelRoundness);
static Reflection::BoundProp<float, 1> cylinderBulge("Bulge", "Data", &CylinderMesh::bulge);
static Reflection::BoundProp<int, 1> cylinderLodX("LODX", "Data", &CylinderMesh::lodX);
static Reflection::BoundProp<int, 1> cylinderLodY("LODY", "Data", &CylinderMesh::lodY);

class Folder : public DescribedCreatable<Folder, Instance, sFolder> {
public:
	Folder() { setName(sFolder); }
	virtual bool askAddChild(const Instance* child) const { return dynamic_cast<const Service*>(child) == NULL; }
	virtual bool askSetParent(const Instance* parent) const { return parent != NULL && !dynamic_cast<const ServiceProvider*>(parent); }
};

template<const char* Name>
class PlaceStorage : public DescribedCreatable<PlaceStorage<Name>, Instance, Name>, public Service {
public:
	PlaceStorage() { setName(Name); }
	virtual bool askAddChild(const Instance* child) const { return !dynamic_cast<const Service*>(child); }
};

class ServerScriptService : public DescribedCreatable<ServerScriptService, Instance, sServerScripts>, public Service, public IScriptOwner {
public:
	ServerScriptService() { setName(sServerScripts); }
	virtual bool askAddChild(const Instance* child) const { return !dynamic_cast<const Service*>(child); }
	virtual IScriptOwner* scriptShouldRun(Script* script) { return dynamic_cast<LocalScript*>(script) ? NULL : this; }
	virtual void runScript(Script* script, ScriptContext* context) {
		Workspace* workspace = ServiceProvider::find<Workspace>(this);
		if (workspace) workspace->runScript(script, context);
	}
	virtual void releaseScript(Script* script) {
		Workspace* workspace = ServiceProvider::find<Workspace>(this);
		if (workspace) workspace->releaseScript(script);
	}
};

// FUNCTION: WEBSERVICE 0x1008e6c0
// FUNCTION: ROBLOX 0x005cdf40
FactoryRegistrator::FactoryRegistrator()
{
	Folder::classDescriptor();
	PlaceStorage<sServerStorage>::classDescriptor();
	PlaceStorage<sReplicatedStorage>::classDescriptor();
	ServerScriptService::classDescriptor();
	Accoutrement::classDescriptor();
	Backpack::classDescriptor();
	BodyColors::classDescriptor();
	ControllerService::classDescriptor();
	Explosion::classDescriptor();
	Flag::classDescriptor();
	FlagStand::classDescriptor();
	FlagStandService::classDescriptor();
	ForceField::classDescriptor();
	GameSettings::classDescriptor();
	GeometryService::classDescriptor();
	GlobalSettings::classDescriptor();
	Hat::classDescriptor();
	Hint::classDescriptor();
	Humanoid::classDescriptor();
	Instance::classDescriptor();
	LegacyHopperService::classDescriptor();
	LocalBackpack::classDescriptor();
	LocalBackpackItem::classDescriptor();
	LocalScript::classDescriptor();
	Message::classDescriptor();
	Selection::classDescriptor();
	ShirtGraphic::classDescriptor();
	StarterPackService::classDescriptor();
	Stats::StatsService::classDescriptor();
	Visit::classDescriptor();
	Seat::classDescriptor();
	DebrisService::classDescriptor();
	TimerService::classDescriptor();
	SpawnerService::classDescriptor();
	SpawnLocation::classDescriptor();
	Decal::classDescriptor();
	SpecialShape::classDescriptor();
	WedgePart::classDescriptor();
	CylinderMesh::classDescriptor();
	ManualWeld::classDescriptor();

	Glue::classDescriptor();
	Motor::classDescriptor();
	Rotate::classDescriptor();
	RotateP::classDescriptor();
	RotateV::classDescriptor();
	Snap::classDescriptor();
	Weld::classDescriptor();

	MotorFeature::classDescriptor();
	Hole::classDescriptor();

	registerSound();
	registerBodyMovers();

	registerValueClasses();
}

template class FactoryProduct<Folder, Instance, sFolder>;
template class FactoryProduct<WedgePart, PartInstance, sWedgePart>;
template class FactoryProduct<CylinderMesh, SpecialShape, sCylinderMesh>;
template class FactoryProduct<ManualWeld, Weld, sManualWeld>;
template class FactoryProduct<ServerScriptService, Instance, sServerScripts>;
template class FactoryProduct<PlaceStorage<sServerStorage>, Instance, sServerStorage>;
template class FactoryProduct<PlaceStorage<sReplicatedStorage>, Instance, sReplicatedStorage>;

} // namespace RBX

template const RBX::Name& RBX::Name::doDeclare<RBX::sShirtGraphic>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sShirt>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sBodyColors>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sSkin>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sExplosion>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sMotorFeature>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sHole>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sVelocityMotor>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sFlagStand>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sFlagStandService>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sForceField>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sGeometryService>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sBodyGyro>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sBodyForce>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sBodyThrust>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sBodyPosition>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sBodyVelocity>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sRocket>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sMessage>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sHint>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sObjectValue>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sVisit>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sDebrisService>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sTimerService>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sSeat>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sSpawnLocation>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sSpawnerService>();
template void RBX::Name::callDoDeclare<RBX::sShirtGraphic>();
template void RBX::Name::callDoDeclare<RBX::sShirt>();
template void RBX::Name::callDoDeclare<RBX::sBodyColors>();
template void RBX::Name::callDoDeclare<RBX::sSkin>();
template void RBX::Name::callDoDeclare<RBX::sExplosion>();
template void RBX::Name::callDoDeclare<RBX::sMotorFeature>();
template void RBX::Name::callDoDeclare<RBX::sHole>();
template void RBX::Name::callDoDeclare<RBX::sVelocityMotor>();
template void RBX::Name::callDoDeclare<RBX::sFlagStand>();
template void RBX::Name::callDoDeclare<RBX::sFlagStandService>();
template void RBX::Name::callDoDeclare<RBX::sForceField>();
template void RBX::Name::callDoDeclare<RBX::sGeometryService>();
template void RBX::Name::callDoDeclare<RBX::sBodyGyro>();
template void RBX::Name::callDoDeclare<RBX::sBodyForce>();
template void RBX::Name::callDoDeclare<RBX::sBodyThrust>();
template void RBX::Name::callDoDeclare<RBX::sBodyPosition>();
template void RBX::Name::callDoDeclare<RBX::sBodyVelocity>();
template void RBX::Name::callDoDeclare<RBX::sRocket>();
template void RBX::Name::callDoDeclare<RBX::sMessage>();
template void RBX::Name::callDoDeclare<RBX::sHint>();
template void RBX::Name::callDoDeclare<RBX::sObjectValue>();
template void RBX::Name::callDoDeclare<RBX::sVisit>();
template void RBX::Name::callDoDeclare<RBX::sDebrisService>();
template void RBX::Name::callDoDeclare<RBX::sTimerService>();
template void RBX::Name::callDoDeclare<RBX::sSeat>();
template void RBX::Name::callDoDeclare<RBX::sSpawnLocation>();
template void RBX::Name::callDoDeclare<RBX::sSpawnerService>();
