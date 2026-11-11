#include "script/LuaInstanceBridge.h"

#include "lua/LuaBridge.h"
#include "lua/lua.hpp"
#include "reflection/function.h"
#include "reflection/object.h"
#include "reflection/property.h"
#include "script/LuaArguments.h"
#include "script/ThreadRef.h"
#include "security/SecurityContext.h"
#include "util/Name.h"
#include "util/Sound.h"
#include "util/TextureId.h"
#include "util/object.h"
#include "v8datamodel/BrickColor.h"
#include "v8datamodel/Decal.h"
#include "v8tree/Instance.h"
#include "network/Players.h"
#include "v8datamodel/ModelInstance.h"

#include <G3D/Color3.h>
#include <G3D/CoordinateFrame.h>
#include <G3D/Vector3.h>
#include <G3D/format.h>
#include <lua.h>
#include <stdexcept>
#include "util/MeshId.h"
#include <float.h>
#include <ctype.h>
#include <string.h>

namespace RBX {
namespace Lua {

const luaL_Reg ObjectBridge::classLibrary[] = {
	{"new", newInstance},
	{NULL, NULL},
};

// FUNCTION: WEBSERVICE 0x100aaf70
// FUNCTION: ROBLOX 0x005fc5d0
void newweaktable(lua_State* L, const char* mode)
{
	lua_newtable(L);
	lua_pushvalue(L, -1);
	lua_setmetatable(L, -2);
	lua_pushliteral(L, "__mode");
	lua_pushstring(L, mode);
	lua_settable(L, -3);
}

} // namespace Lua
} // namespace RBX

// FUNCTION: WEBSERVICE 0x100abd50
// FUNCTION: ROBLOX 0x005fcd10
static void pushLuaValue(RBX::Reflection::ConstProperty p, lua_State* L)
{
	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<int>()) {
		lua_pushinteger(L, p.getValue<int>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<bool>()) {
		lua_pushboolean(L, p.getValue<bool>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<float>()) {
		lua_pushnumber(L, p.getValue<float>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<double>()) {
		lua_pushnumber(L, p.getValue<double>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<std::string>()) {
		lua_pushstring(L, p.getStringValue().c_str());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<boost::shared_ptr<RBX::Instance> >()) {
		RBX::Lua::SharedPtrBridge<RBX::Reflection::DescribedBase>::push(
			L, p.getValue<boost::shared_ptr<RBX::Instance> >()
		);
		return;
	}

	if (p.getDescriptor().type ==
		RBX::Reflection::Type::singleton<boost::shared_ptr<RBX::Reflection::DescribedBase> >()) {
		RBX::Lua::SharedPtrBridge<RBX::Reflection::DescribedBase>::push(
			L, p.getValue<boost::shared_ptr<RBX::Reflection::DescribedBase> >()
		);
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<G3D::Vector3>()) {
		RBX::Lua::Vector3Bridge::pushVector3(L, p.getValue<G3D::Vector3>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<G3D::CoordinateFrame>()) {
		RBX::Lua::CoordinateFrameBridge::pushCoordinateFrame(L, p.getValue<G3D::CoordinateFrame>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<G3D::Color3>()) {
		RBX::Lua::Color3Bridge::pushColor3(L, p.getValue<G3D::Color3>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<RBX::BrickColor>()) {
		RBX::Lua::Bridge<RBX::BrickColor, 1>::pushNewObject(L, p.getValue<RBX::BrickColor>());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<RBX::ContentId>()) {
		lua_pushstring(L, p.getStringValue().c_str());
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<RBX::Lua::FunctionRef>()) {
		RBX::Lua::lua_pushfunction(L, p.getValue<RBX::Lua::FunctionRef>());
		return;
	}

	if (p.getDescriptor().type ==
		RBX::Reflection::Type::singleton<boost::shared_ptr<const std::vector<boost::shared_ptr<RBX::Instance> > > >()) {
		boost::shared_ptr<const std::vector<boost::shared_ptr<RBX::Instance> > > objects =
			p.getValue<boost::shared_ptr<const std::vector<boost::shared_ptr<RBX::Instance> > > >();
		if (objects) {
			std::vector<boost::shared_ptr<RBX::Instance> >::const_iterator iter = objects->begin();
			std::vector<boost::shared_ptr<RBX::Instance> >::const_iterator end = objects->end();
			lua_createtable(L, end - iter, 0);
			int index = 1;
			while (iter != end) {
				if (!RBX::Lua::clientCanSee(L,iter->get())) { ++iter; continue; }
				RBX::Lua::SharedPtrBridge<RBX::Reflection::DescribedBase>::push(L, *iter);
				lua_rawseti(L, -2, index);
				++iter;
				++index;
			}
		}
		else {
			lua_newtable(L);
		}
		return;
	}

	const RBX::Reflection::EnumPropertyDescriptor* enumDescriptor =
		dynamic_cast<const RBX::Reflection::EnumPropertyDescriptor*>(&p.getDescriptor());
	if (enumDescriptor) {
		lua_pushinteger(L, enumDescriptor->getEnumValue(p.getInstance()));
		return;
	}

	const RBX::Reflection::RefPropertyDescriptor* refDescriptor =
		dynamic_cast<const RBX::Reflection::RefPropertyDescriptor*>(&p.getDescriptor());
	if (refDescriptor) {
		RBX::Reflection::DescribedBase* value = refDescriptor->getRefValue(p.getInstance());
		if (value) {
			RBX::Lua::SharedPtrBridge<RBX::Reflection::DescribedBase>::push(
				L, static_cast<RBX::Instance*>(value)->shared_from_this()
			);
		}
		else {
			RBX::Lua::SharedPtrBridge<RBX::Reflection::DescribedBase>::push(L, boost::shared_ptr<RBX::Instance>());
		}
		return;
	}

	throw std::runtime_error(
		G3D::format("Unable to get property %s, type %s", p.getName().c_str(), p.getDescriptor().type.name.name.c_str())
	);
}

namespace RBX {
namespace Lua {

// FUNCTION: WEBSERVICE 0x100ac300
// FUNCTION: ROBLOX 0x005fd2c0
bool isServerOnly(const Instance* object)
{
	for(const Instance* p=object;p;p=p->getParent())
		if(p->getClassName().name=="ServerStorage" || p->getClassName().name=="ServerScriptService")return true;
	return false;
}
bool clientCanSee(lua_State* L,const Reflection::DescribedBase* object)
{
	return !ep_isclient(L) || !isServerOnly(dynamic_cast<const Instance*>(object));
}

boost::shared_ptr<Instance> ObjectBridge::getInstance(lua_State* L, unsigned int index)
{
	boost::shared_ptr<Reflection::DescribedBase> object = SharedPtrBridge<Reflection::DescribedBase>::getPtr(L, index);
	if (object && !clientCanSee(L,object.get())) throw std::runtime_error("This object is visible to server Scripts only");
	if (object && !dynamic_cast<Instance*>(object.get())) {
		throw std::runtime_error(
			G3D::format("Object %s is not an Instance", Reflection::ClassDescriptor::rootDescriptor().name.name.c_str())
		);
	}
	return shared_from(static_cast<Instance*>(object.get()));
}

} // namespace Lua
} // namespace RBX

// FUNCTION: WEBSERVICE 0x100ac420
// FUNCTION: ROBLOX 0x005fd3e0

namespace {
bool gameCode(lua_State* L)
{
	return ep_getidentity(L) == RBX::Security::GameScript;
}

bool listed(const char* name, const char* words)
{
	if (!name || !*name || strchr(name, ' ')) return false;
	return std::string(words).find(std::string(" ") + name + " ") != std::string::npos;
}

const char* const editable = " Part WedgePart SpawnLocation Seat Model Folder Humanoid Tool HopperBin Hat Accoutrement SpecialMesh BlockMesh CylinderMesh Decal Texture Sound Snap Weld ManualWeld Glue Motor Rotate RotateP RotateV StringValue IntValue NumberValue BoolValue ObjectValue CFrameValue Vector3Value Color3Value BrickColorValue BodyVelocity BodyPosition BodyForce BodyGyro BodyAngularVelocity Explosion ForceField Message Hint Team Shirt Pants ShirtGraphic Skin Sky ";
const char* const services = " Workspace Players Lighting SoundService Soundscape RunService RunServiceInstance Debris StarterPack Teams JointsService ServerScriptService ReplicatedStorage ServerStorage ";
const char* const localTypes = " Sound Decal Texture Message Hint StringValue IntValue NumberValue BoolValue ";
const char* const queryMethods = " GetChildren getChildren children FindFirstChild findFirstChild IsA isA IsAncestorOf IsDescendantOf IsDescendentOf GetFullName GetPlayers getPlayers GetPlayerFromCharacter playerFromCharacter PlayerFromCharacter FindService GetService service Service GetMouse GetModelCFrame ";
const char* const changeMethods = " Clone clone Remove remove Destroy ClearAllChildren BreakJoints breakJoints MakeJoints makeJoints MoveTo SetPrimaryPartCFrame TakeDamage takeDamage Play play Stop stop Pause pause AddItem addItem ";
char localObjectKey;

void accessible(RBX::Instance* instance)
{
	if (!instance) throw std::runtime_error("Expected a game object");
	const char* cls = instance->getClassName().c_str();
	if (!(listed(cls, editable) || listed(cls, services) || listed(cls, " DataModel Player Backpack Camera Mouse PlayerMouse PluginMouse Script LocalScript ")))
		throw std::runtime_error(G3D::format("%s is unavailable to game scripts", cls));
}

bool localObject(lua_State* L, int index, bool add)
{
	lua_pushlightuserdata(L, &localObjectKey);
	lua_rawget(L, LUA_REGISTRYINDEX);
	if (lua_isnil(L, -1)) {
		lua_pop(L, 1);
		lua_newtable(L);
		lua_pushlightuserdata(L, &localObjectKey);
		lua_pushvalue(L, -2);
		lua_rawset(L, LUA_REGISTRYINDEX);
	}
	lua_pushvalue(L, index);
	if (add) {
		lua_pushboolean(L, true);
		lua_rawset(L, -3);
		lua_pop(L, 1);
		return true;
	}
	lua_rawget(L, -2);
	const bool present = lua_toboolean(L, -1) != 0;
	lua_pop(L, 2);
	return present;
}

void checkParent(lua_State* L,RBX::Instance* child, RBX::Instance* parent)
{
	if (!parent) return;
	accessible(parent);
	unsigned depth = 0;
	for (RBX::Instance* p = parent; p; p = p->getParent()) {
		if(ep_isclient(L) && listed(p->getClassName().c_str()," ReplicatedStorage ServerStorage ServerScriptService "))
			throw std::runtime_error("Changing storage contents requires a server Script");
		if (p == child || ++depth > 56) throw std::runtime_error("Invalid or too deeply nested Parent");
	}
	if (!child->canSetParent(parent)) throw std::runtime_error("This class cannot be parented here");
}

void chargeClone(lua_State* L, RBX::Instance* instance, unsigned depth)
{
	if (depth > 56 || !ep_charge(L, 0)) throw std::runtime_error("Instance creation limit exceeded");
	for (unsigned i = 0; i < instance->numChildren(); ++i) chargeClone(L, instance->getChild(i), depth + 1);
}

std::string safeContent(lua_State* L, int index)
{
	size_t size;
	const char* text = luaL_checklstring(L, index, &size);
	std::string uri(text, size);
	if (!gameCode(L) || uri.empty() || RBX::ContentId(uri).isRegisteredAsset()) return uri;
	std::replace(uri.begin(), uri.end(), '\\', '/');
	if (uri.size() > 240 || uri.compare(0, 11, "rbxasset://") != 0 ||
	    uri.find("..") != std::string::npos || uri.find("//", 11) != std::string::npos ||
	    uri.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-./", 11) != std::string::npos)
		throw std::runtime_error("Upload the media at /assets/upload and use its Epikblox asset ID");
	size_t slash = uri.find('/', 11);
	if (slash == std::string::npos || !listed(uri.substr(11, slash-11).c_str(), " textures sounds fonts meshes accessories legacy "))
		throw std::runtime_error("Unknown Epikblox asset directory");
	return uri;
}

double checkedNumber(lua_State* L, int index)
{
	double n = luaL_checknumber(L, index);
	if (!_finite(n) || fabs(n) > 100000000) throw std::runtime_error("Expected a finite game property value");
	return n;
}
}

static void assignLuaValue(RBX::Reflection::Property p, lua_State* L, int index)
{
	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<int>()) {
		p.setValue<int>(static_cast<int>(checkedNumber(L, index)));
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<bool>()) {
		p.setValue<bool>(lua_toboolean(L, index) != 0);
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<float>()) {
		p.setValue<float>(static_cast<float>(checkedNumber(L, index)));
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<std::string>()) {
		size_t size;
		const char* text = luaL_checklstring(L, index, &size);
		if (size > 16384) throw std::runtime_error("String property exceeds 16 KiB");
		p.setValue<std::string>(std::string(text, size));
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<RBX::Lua::FunctionRef>()) {
		p.setValue<RBX::Lua::FunctionRef>(RBX::Lua::FunctionRef(L, index));
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<boost::shared_ptr<RBX::Instance> >()) {
		p.setValue<boost::shared_ptr<RBX::Instance> >(RBX::Lua::ObjectBridge::getInstance(L, index));
		return;
	}

	if (p.getDescriptor().type ==
		RBX::Reflection::Type::singleton<boost::shared_ptr<RBX::Reflection::DescribedBase> >()) {
		p.setValue<boost::shared_ptr<RBX::Reflection::DescribedBase> >(
			RBX::Lua::SharedPtrBridge<RBX::Reflection::DescribedBase>::getPtr(L, index)
		);
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<G3D::Vector3>()) {
		const G3D::Vector3& v = RBX::Lua::Bridge<G3D::Vector3, 1>::getObject(L, index);
		if (!v.isFinite() || v.squaredMagnitude() > 1e16f) throw std::runtime_error("Invalid Vector3 property");
		p.setValue<G3D::Vector3>(v);
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<G3D::CoordinateFrame>()) {
		const G3D::CoordinateFrame& cf=RBX::Lua::Bridge<G3D::CoordinateFrame, 1>::getObject(L,index);
		if(!cf.translation.isFinite() || cf.translation.squaredMagnitude()>1e16f)throw std::runtime_error("Invalid CFrame position");
		for(int k=0;k<3;++k){
			G3D::Vector3 row=cf.rotation.getColumn(k);
			if(!row.isFinite() || fabsf(row.squaredMagnitude()-1.f)>.02f)throw std::runtime_error("Invalid CFrame rotation");
		}
		if(fabsf(cf.rotation.determinant()-1.f)>.035f)throw std::runtime_error("Invalid CFrame rotation");
		p.setValue<G3D::CoordinateFrame>(cf);
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<G3D::Color3>()) {
		p.setValue<G3D::Color3>(RBX::Lua::Bridge<G3D::Color3, 1>::getObject(L, index));
		return;
	}

	if (p.getDescriptor().type == RBX::Reflection::Type::singleton<RBX::BrickColor>()) {
		p.setValue<RBX::BrickColor>(RBX::Lua::Bridge<RBX::BrickColor, 1>::getObject(L, index));
		return;
	}

	if (dynamic_cast<const RBX::Reflection::TypedPropertyDescriptor<RBX::MeshId>*>(&p.getDescriptor())) {
		p.setValue<RBX::MeshId>(RBX::MeshId(safeContent(L,index)));
		return;
	}
	const RBX::Reflection::TypedPropertyDescriptor<RBX::Soundscape::SoundId>* soundDescriptor =
		dynamic_cast<const RBX::Reflection::TypedPropertyDescriptor<RBX::Soundscape::SoundId>*>(&p.getDescriptor());
	if (soundDescriptor) {
		p.setValue<RBX::Soundscape::SoundId>(RBX::ContentId(safeContent(L, index)));
		return;
	}

	const RBX::Reflection::TypedPropertyDescriptor<RBX::TextureId>* textureDescriptor =
		dynamic_cast<const RBX::Reflection::TypedPropertyDescriptor<RBX::TextureId>*>(&p.getDescriptor());
	if (textureDescriptor) {
		p.setValue<RBX::TextureId>(RBX::ContentId(safeContent(L, index)));
		return;
	}

	const RBX::Reflection::EnumPropertyDescriptor* enumDescriptor =
		dynamic_cast<const RBX::Reflection::EnumPropertyDescriptor*>(&p.getDescriptor());
	if (enumDescriptor) {
		enumDescriptor->setEnumValue(p.getInstance(), static_cast<int>(checkedNumber(L, index)));
		return;
	}

	const RBX::Reflection::RefPropertyDescriptor* refDescriptor =
		dynamic_cast<const RBX::Reflection::RefPropertyDescriptor*>(&p.getDescriptor());
	if (refDescriptor) {
		boost::shared_ptr<RBX::Instance> value = RBX::Lua::ObjectBridge::getInstance(L, index);
		refDescriptor->setRefValue(p.getInstance(), value.get());
		return;
	}

	throw std::runtime_error(
		G3D::format("Unable to set property %s, type %s", p.getName().c_str(), p.getDescriptor().type.name.name.c_str())
	);
}

namespace RBX {
namespace Lua {

// FUNCTION: WEBSERVICE 0x100ac9b0
// FUNCTION: ROBLOX 0x005fd970
template <>
void Bridge<boost::shared_ptr<Reflection::DescribedBase>, 0>::on_newindex(
	boost::shared_ptr<Reflection::DescribedBase>& object, const char* name, lua_State* L
)
{
	if (!object) {
		throw std::runtime_error("The object has been deleted");
	}

	if (gameCode(L)) {
		Instance* target = dynamic_cast<Instance*>(object.get());
		accessible(target);
		if(!clientCanSee(L,target))throw std::runtime_error("This object is visible to server Scripts only");
		const char* cls=target->getClassName().c_str();
		if (strcmp(cls,"Player")==0 && !listed(name, " TeamColor Neutral "))
			throw std::runtime_error(G3D::format("Player.%s is read-only for game scripts",name));
		if ((listed(cls,services) || strcmp(cls,"DataModel")==0) &&
		    !(strcmp(cls,"Lighting")==0 && listed(name," TimeOfDay Brightness Ambient OutdoorAmbient ShadowColor FogColor FogStart FogEnd GeographicLatitude ")))
			throw std::runtime_error(G3D::format("%s.%s is protected",cls,name));
		if (listed(name, " Source LinkedSource Character CharacterAppearance LocalPlayer UserId userId PlayerId ClassName "))
			throw std::runtime_error(G3D::format("Scripts cannot set %s", name));
		const bool mouseIcon = target->getClassName().name == "Mouse" && strcmp(name, "Icon") == 0;
		const bool motorPose = ep_isclient(L) && target->getClassName().name == "Motor" &&
		    listed(name, " DesiredAngle MaxVelocity ") && Network::Players::findLocalCharacter(target) &&
		    target->isDescendentOf(Network::Players::findLocalCharacter(target));
		if (ep_isclient(L) && !localObject(L, 1, false) && target->getClassName().name != "Camera" && !mouseIcon && !motorPose)
			throw std::runtime_error(G3D::format("%s.%s requires a server Script", target->getClassName().c_str(), name));
		if (!ep_isclient(L) && listed(name, " Parent ") && !listed(target->getClassName().c_str(), editable) &&
		    !listed(target->getClassName().c_str(), " Script LocalScript "))
			throw std::runtime_error("Cannot reparent this game service or player");
	}
	const Name& propName = Name::lookup(name);

	Reflection::MemberDescriptorContainer<Reflection::PropertyDescriptor>::Iterator iter =
		object->findProperty(propName);
	if (iter != object->properties_end()) {
		if ((*iter).getDescriptor() == Instance::propParent) {
			Instance* instance = dynamic_cast<Instance*>(object.get());
			if (!instance) {
				throw std::runtime_error(
					G3D::format(
						"%s is not a valid member of %s",
						name,
						Reflection::ClassDescriptor::rootDescriptor().name.name.c_str()
					)
				);
			}

			boost::shared_ptr<Instance> parent = ObjectBridge::getInstance(L, 3);
			if (instance->getParent() != parent.get()) {
				if (gameCode(L)) checkParent(L,instance, parent.get());
				if (!instance->canSetParent(parent.get())) {
					StandardOut::singleton()->print(
						MESSAGE_WARNING,
						"%s should not be a child of %s",
						instance->getName().c_str(),
						parent->getName().c_str()
					);
				}
				instance->setParent2(parent);
			}
		}
		else {
			assignLuaValue(*iter, L, 3);
		}
	}
	else {
		throw std::runtime_error(
			G3D::format(
				"%s is not a valid member of %s", name, Reflection::ClassDescriptor::rootDescriptor().name.name.c_str()
			)
		);
	}
}

// FUNCTION: WEBSERVICE 0x100ad180
// FUNCTION: ROBLOX 0x005fdc60
int ObjectBridge::newInstance(lua_State* thread)
{
	const char* type = luaL_checkstring(thread, 1);
	if (gameCode(thread)) {
		if (!listed(type, ep_isclient(thread) ? localTypes : editable))
			return luaL_error(thread, "Instance.new(%s) is unavailable in this scripting environment", type);
		if (!ep_charge(thread, 0)) return luaL_error(thread, "Instance creation limit exceeded");
	}
	const Name& className = Name::lookup(type);

	boost::shared_ptr<Instance> instance = Instance::create(className);
	if (!instance) return luaL_error(thread,"Unknown or non-creatable class: %s", luaL_checkstring(thread,1));
	if (lua_gettop(thread) >= 2) {
		boost::shared_ptr<Instance> parent = getInstance(thread, 2);
		if (parent) {
			if (gameCode(thread)) checkParent(thread,instance.get(), parent.get());
			instance->setParent(parent.get());
		}
	}

	push(thread, instance);
	if (gameCode(thread) && ep_isclient(thread)) localObject(thread, lua_gettop(thread), true);
	return 1;
}

// FUNCTION: WEBSERVICE 0x100ad2e0
// FUNCTION: ROBLOX 0x005fddc0
int ObjectBridge::callMemberFunction(lua_State* L)
{
	const Reflection::FunctionDescriptor* desc =
		static_cast<const Reflection::FunctionDescriptor*>(lua_touserdata(L, lua_upvalueindex(1)));

	if (desc->security == Reflection::FunctionDescriptor::NeedTrustedCaller) {
		Security::Context::current().requirePermission(Security::Administrator, desc->name.name.c_str());
	}

	boost::shared_ptr<Reflection::DescribedBase> instance;

	if (!getPtr(L, 1, instance) || !instance) {
		throw std::runtime_error(
			G3D::format(
				"Did you forget a semicolon?  The first argument of member function %s must be an Object",
				desc->name.name.c_str()
			)
		);
	}

	if (!desc->isMemberOf(instance.get())) {
		throw std::runtime_error(
			G3D::format(
				"The function %s is not a member of \"%s\"",
				desc->name.name.c_str(),
				Reflection::ClassDescriptor::rootDescriptor().name.name.c_str()
			)
		);
	}

	if (gameCode(L)) {
		Instance* target = dynamic_cast<Instance*>(instance.get());
		accessible(target);
		if(!clientCanSee(L,target))throw std::runtime_error("This object is visible to server Scripts only");
		const char* name = desc->name.name.c_str();
		if (!listed(name, queryMethods) && !listed(name, changeMethods))
			throw std::runtime_error(G3D::format("%s.%s is unavailable to game scripts", target->getClassName().c_str(), name));
		if (listed(name, " GetService FindService service Service ")) {
			const char* service = luaL_checkstring(L, 2);
			if (!listed(service, services) || (ep_isclient(L) && listed(service, " ServerStorage ServerScriptService ")))
				throw std::runtime_error(G3D::format("Service %s is unavailable in this scripting environment", service));
		}
		if (listed(name, changeMethods)) {
			if (ep_isclient(L) && !localObject(L, 1, false) &&
			    !(target->getClassName().name == "Sound" && listed(name, " Play play Stop stop Pause pause ")))
				throw std::runtime_error(G3D::format("%s requires a server Script", name));
			if (listed(name, " Destroy Remove remove Clone clone ClearAllChildren ") && !listed(target->getClassName().c_str(), editable) &&
			    !(listed(name, " Clone clone ") && listed(target->getClassName().c_str(), " Script LocalScript ")))
				throw std::runtime_error("Cannot remove or clone this protected object");
			if (listed(name, " Clone clone ")) chargeClone(L, target, 0);
		}
	}
	LuaArguments args(L, 1);
	desc->execute(instance.get(), args);
	return args.pushReturnValue();
}

// FUNCTION: WEBSERVICE 0x100ad4b0
// FUNCTION: ROBLOX 0x005fdf90
template <>
int Bridge<boost::shared_ptr<Reflection::DescribedBase>, 0>::on_index(
	const boost::shared_ptr<Reflection::DescribedBase>& object, const char* name, lua_State* L
)
{
	if (!object) {
		throw std::runtime_error("The object has been deleted");
	}

	if (!name || !*name) throw std::runtime_error("Empty member name");
	if (strcmp(name,"ClassName")==0 || strcmp(name,"className")==0) {
		if(!clientCanSee(L,object.get()))return luaL_error(L,"This object is visible to server Scripts only");
		lua_pushstring(L,object->getDescriptor().name.c_str());return 1;
	}
	if (gameCode(L)) {
		Instance* target = dynamic_cast<Instance*>(object.get());
		accessible(target);
		if(!clientCanSee(L,target))throw std::runtime_error("This object is visible to server Scripts only");
		if (listed(name, " Source LinkedSource ")) throw std::runtime_error("Script source is private");
		if (!ep_isclient(L) && strcmp(name, "LocalPlayer") == 0) { lua_pushnil(L); return 1; }
	}
	const Name& memberName = Name::lookup(name);

	{
		Reflection::MemberDescriptorContainer<Reflection::PropertyDescriptor>::Iterator iter =
			object->findProperty(memberName);
		if (iter != object->properties_end()) {
			pushLuaValue(*iter, L);
			return 1;
		}
	}

	{
		Reflection::MemberDescriptorContainer<Reflection::FunctionDescriptor>::ConstIterator iter =
			object->findFunction(memberName);
		if (iter != object->functions_end()) {
			const Reflection::FunctionDescriptor* descriptor = (*iter).getDescriptor();

			lua_pushlightuserdata(L, (void*)descriptor);
			lua_pushcclosure(L, ObjectBridge::callMemberFunction, 1);
			return 1;
		}
	}

	{
		Reflection::MemberDescriptorContainer<Reflection::SignalDescriptor>::Iterator iter =
			object->findSignal(memberName);
		if (iter != object->signals_end()) {
			Reflection::Signal s = *iter;
			SharedPtrBridge<Reflection::SignalInstance>::push(L, s.getSignalInstance());
			return 1;
		}
	}

	Instance* instance = dynamic_cast<Instance*>(object.get());
	if (instance) {
		Instance* child = instance->findFirstChildByName(name);
		if (!child && listed(name,services)) {
			ServiceProvider* provider=dynamic_cast<ServiceProvider*>(instance);
			if(provider)child=provider->findExistingService(name).get();
		}
		if (child) {
			SharedPtrBridge<Reflection::DescribedBase>::push(L, shared_from(child));
			return 1;
		}
	}

	if (&Name::getNullName() == &memberName) {
		std::string name2 = name;
		name2[0] = toupper(name[0]);
		if (name2[0] != name[0] && !Name::lookup(name2).empty()) {
			return on_index(object, name2.c_str(), L);
		}
	}

	throw std::runtime_error(G3D::format("%s is not a valid member of %s", name, instance->getClassName().c_str()));
}

} // namespace Lua
} // namespace RBX

template bool RBX::Lua::Bridge<boost::shared_ptr<RBX::Reflection::DescribedBase>, 0>::getValue<
	boost::shared_ptr<RBX::Reflection::DescribedBase> >(
	lua_State* L, unsigned int index, boost::shared_ptr<RBX::Reflection::DescribedBase>& value
);

template boost::shared_ptr<RBX::Reflection::DescribedBase> RBX::Lua::SharedPtrBridge<
	RBX::Reflection::DescribedBase>::getPtr(lua_State* L, unsigned int index);

template const RBX::Name& RBX::Name::doDeclare<RBX::sDecal>();
template const RBX::Name& RBX::Name::doDeclare<RBX::sTexture>();
template void RBX::Name::callDoDeclare<RBX::sDecal>();
template void RBX::Name::callDoDeclare<RBX::sTexture>();

template bool RBX::Reflection::ConstProperty::getValue<bool>() const;
template float RBX::Reflection::ConstProperty::getValue<float>() const;
template int RBX::Reflection::ConstProperty::getValue<int>() const;
template double RBX::Reflection::ConstProperty::getValue<double>() const;
template G3D::Vector3 RBX::Reflection::ConstProperty::getValue<G3D::Vector3>() const;
template G3D::CoordinateFrame RBX::Reflection::ConstProperty::getValue<G3D::CoordinateFrame>() const;
template G3D::Color3 RBX::Reflection::ConstProperty::getValue<G3D::Color3>() const;
template RBX::BrickColor RBX::Reflection::ConstProperty::getValue<RBX::BrickColor>() const;

template void RBX::Reflection::Property::setValue<bool>(const bool& value);
template void RBX::Reflection::Property::setValue<float>(const float& value);
template void RBX::Reflection::Property::setValue<int>(const int& value);
template void RBX::Reflection::Property::setValue<G3D::Vector3>(const G3D::Vector3& value);
template void RBX::Reflection::Property::setValue<G3D::CoordinateFrame>(const G3D::CoordinateFrame& value);
template void RBX::Reflection::Property::setValue<G3D::Color3>(const G3D::Color3& value);
template void RBX::Reflection::Property::setValue<RBX::BrickColor>(const RBX::BrickColor& value);

template void RBX::Reflection::Property::setValue<RBX::TextureId>(const RBX::TextureId& value);

template void RBX::Reflection::Property::setValue<RBX::Soundscape::SoundId>(const RBX::Soundscape::SoundId& value);
