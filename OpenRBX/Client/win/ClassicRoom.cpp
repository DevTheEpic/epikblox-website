#include "StdAfx.h"
#include "Workspace.h"
#include "ClassicRig.h"
#include "ClassicStorage.h"
#include "humanoid/Humanoid.h"
#include "humanoid/RigJoint.h"
#include "network/Player.h"
#include "network/Players.h"
#include "security/SecurityContext.h"
#include "script/ScriptContext.h"
#include "util/ContentProvider.h"
#include "util/RunStateOwner.h"
#include "v8datamodel/Backpack.h"
#include "v8datamodel/Explosion.h"
#include "v8datamodel/ForceField.h"
#include "v8datamodel/Tool.h"
#include "v8datamodel/Value.h"
#include "v8datamodel/factoryregistration.h"

#include <G3D/Quat.h>
#include <float.h>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <map>
#include <set>
#include <sstream>

namespace {
using namespace RBX;
typedef Value<int, sIntValue> IndexValue;

struct SeatState
{
	boost::shared_ptr<Network::Player> player;
	Vector3 walk;
	bool jump;
	float previousY;
	std::string reportedTool;
	SeatState() : walk(Vector3::zero()), jump(false), previousY(0) {}
};

Vector3 readVector(std::istream& input)
{
	float x, y, z;
	if (!(input >> x >> y >> z) || !_finite(x) || !_finite(y) || !_finite(z) || fabs(x) > 1e7 || fabs(y) > 1e7 ||
		fabs(z) > 1e7) {
		throw std::runtime_error("Invalid room vector");
	}
	return Vector3(x, y, z);
}

void appendVector(std::ostream& output, const Vector3& value)
{
	output << ' ' << value.x << ' ' << value.y << ' ' << value.z;
}

void writePipe(const std::string& data)
{
	DWORD sent = 0;
	size_t offset = 0;
	while (offset < data.size()) {
		if (!WriteFile(
				GetStdHandle(STD_OUTPUT_HANDLE), data.data() + offset, (DWORD) (data.size() - offset), &sent, NULL
			) ||
			!sent) {
			throw std::runtime_error("Room transport closed");
		}
		offset += sent;
	}
}

Tool* authoredTool(Instance* container, const std::string& key)
{
	if (!container) {
		return NULL;
	}
	for (unsigned i = 0; i < container->numChildren(); ++i) {
		Tool* tool = dynamic_cast<Tool*>(container->getChild(i));
		Value<std::string, sStringValue>* tag =
			tool ? dynamic_cast<Value<std::string, sStringValue>*>(tool->findFirstChildByName("__EpikbloxToolId"))
				 : NULL;
		if (tag && tag->getValue() == key) {
			return tool;
		}
	}
	return NULL;
}

struct Appearance
{
	Vector3 size;
	int shape, color;
	bool solid, anchored;
	float alpha;
	std::string name;
	Appearance(PartInstance* part)
		: size(part->getPartSizeXml()), shape(part->getPartType()), solid(part->getCanCollide()),
		  anchored(part->getAnchored()), alpha(1 - part->getTransparencyUi()), name(part->getName())
	{
		G3D::Color3 rgb = part->getColor3();
		color = (int(rgb.r * 255 + .5f) << 16) | (int(rgb.g * 255 + .5f) << 8) | int(rgb.b * 255 + .5f);
	}
	bool operator==(const Appearance& o) const
	{
		return size == o.size && shape == o.shape && color == o.color && solid == o.solid && anchored == o.anchored &&
			   alpha == o.alpha && name == o.name;
	}
};
std::string hexName(const std::string& name)
{
	const char* digits = "0123456789abcdef";
	std::string result;
	for (size_t i = 0; i < name.size() && i < 200; ++i) {
		unsigned ch = (unsigned char) name[i];
		result += digits[ch >> 4];
		result += digits[ch & 15];
	}
	return result.empty() ? "00" : result;
}

class Room : public Listener<Instance, DescendentAdded>
{
	DataModel* dm;
	RBX::Workspace* workspace;
	Network::Players* players;
	ClassicStorage::Writer storage;
	std::map<unsigned, SeatState> seats;
	std::map<int, boost::shared_ptr<PartInstance> > parts;
	std::map<int, CoordinateFrame> previous;
	std::map<int, Appearance> appearance;
	std::set<PartInstance*> indexed;
	std::set<int> freeIds;
	std::set<int> platformMoves;
	std::map<int,Vector3> platformVelocities;
	int nextPart, firstNew;
	bool loading;
	virtual void onEvent(const Instance*, DescendentAdded e)
	{
		PartInstance* p = dynamic_cast<PartInstance*>(e.instance.get());
		if (loading || !p || indexed.count(p)) {
			return;
		}
		for (Instance* node = e.parent.get(); node && node != workspace; node = node->getParent()) {
			if (Network::Players::getPlayerFromCharacter(node)) {
				return;
			}
		}
		if (freeIds.empty() && nextPart >= firstNew + 2048) {
			throw std::runtime_error("Native room exceeds 2048 additional parts");
		}
		int id = nextPart;
		if (freeIds.empty()) {
			++nextPart;
		}
		else {
			id = *freeIds.begin();
			freeIds.erase(freeIds.begin());
		}
		parts[id] = shared_from(p);
		indexed.insert(p);
	}
	std::vector<boost::shared_ptr<Explosion> > pendingBlasts;

	Humanoid* humanoid(const SeatState& seat) const
	{
		ModelInstance* character = seat.player ? seat.player->getCharacter() : NULL;
		return character ? character->findFirstChildOfType<Humanoid>() : NULL;
	}

	void readParts(Instance* parent)
	{
		for (unsigned i = 0; i < parent->numChildren(); ++i) {
			Instance* child = parent->getChild(i);
			PartInstance* part = dynamic_cast<PartInstance*>(child);
			IndexValue* index = part ? dynamic_cast<IndexValue*>(part->findFirstChildByName("__EpikbloxNetId")) : NULL;
			if (index && index->getValue() >= 0 && index->getValue() < 100000) {
				int id = index->getValue();
				parts[id] = shared_from(part);
				indexed.insert(part);
				nextPart = std::max(nextPart, id + 1);
				appearance.insert(std::make_pair(id, Appearance(part)));
				previous[id] = part->getCoordinateFrame();
			}
			if (child->numChildren()) {
				readParts(child);
			}
		}
	}

	void place(SeatState& seat, const Vector3& feet)
	{
		Humanoid* h = humanoid(seat);
		if (!h || !h->getTorso()) {
			return;
		}
		PartInstance* torso = h->getTorso();
		CoordinateFrame frame = torso->getCoordinateFrame();
		frame.translation = feet + Vector3(0, ClassicRig::floorToTorso(h), 0);
		torso->setCoordinateFrame(frame);
		torso->setLinearVelocity(Vector3::zero());
		torso->setRotationalVelocity(Vector3::zero());
		seat.previousY = feet.y;
	}

	void report(std::ostream& out, unsigned tick)
	{
		for (std::map<unsigned, SeatState>::iterator i = seats.begin(); i != seats.end(); ++i) {
			Humanoid* h = humanoid(i->second);
			ModelInstance* character = i->second.player->getCharacter();
			PartInstance* torso = character ? dynamic_cast<PartInstance*>(character->findFirstChildByName("Torso")) : NULL;
			if (!h || !torso) {
				continue;
			}
			if (tick % 3 == 0) {
				Tool* tool = character->findFirstChildOfType<Tool>();
				typedef Value<std::string, sStringValue> ToolId;
				ToolId* tag = tool ? dynamic_cast<ToolId*>(tool->findFirstChildByName("__EpikbloxToolId")) : NULL;
				std::string key = tag ? tag->getValue() : "";
				if (key.size() > 96 || key.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_{}:-") != std::string::npos) key.clear();
				if (key != i->second.reportedTool) {
					out << "@H " << i->first << ' ' << (key.empty() ? "-" : key) << '\n';
					i->second.reportedTool = key;
				}
				if (h->getHealth() <= 0) {
					const char* names[] = {"Torso", "Head", "Right Arm", "Left Arm", "Right Leg", "Left Leg"};
					std::ostringstream pose;
					for (int limb = 0; limb < 6; ++limb) {
						PartInstance* part = dynamic_cast<PartInstance*>(character->findFirstChildByName(names[limb]));
						if (!part) break;
						const CoordinateFrame& frame = part->getCoordinateFrame();
						appendVector(pose, frame.translation);
						G3D::Quat q(frame.rotation);
						pose << ' ' << q.x << ' ' << q.y << ' ' << q.z << ' ' << q.w;
						if (limb == 5) out << "@R " << i->first << pose.str() << '\n';
					}
				}
			}
			const CoordinateFrame& cf = torso->getCoordinateFrame();
			const Vector3 feet = cf.translation - Vector3(0, ClassicRig::floorToTorso(h), 0);
			const Vector3 speed = torso->getLinearVelocity();
			const Vector3 look = cf.lookVector();
			out << "@A " << i->first;
			appendVector(out, feet);
			appendVector(out, speed);
			out << ' ' << atan2f(look.x, look.z) << ' ' << h->getHealth() << ' '
				<< (fabs(speed.y) < 1.5f && fabs(feet.y - i->second.previousY) < 0.09f ? 1 : 0);
			if(tick%3==0){
				for(int j=0;j<RigJoint::Neck;++j){
					Motor* motor=dynamic_cast<Motor*>(torso->findFirstChildByName(RigJoint::name(j)));
					out<<' '<<(motor?motor->getCurrentAngle():0.f);
				}
			}
			out<<'\n';
			i->second.previousY = feet.y;
		}
		for (std::map<int, boost::shared_ptr<PartInstance> >::iterator i = parts.begin(); i != parts.end();) {
			PartInstance* part = i->second.get();
			if (!RBX::Workspace::getWorkspaceIfInWorkspace(part)) {
				out << "@G " << i->first << '\n';
				previous.erase(i->first);
				appearance.erase(i->first);
				indexed.erase(part);
				if (i->first >= firstNew) {
					freeIds.insert(i->first);
				}
				parts.erase(i++);
				continue;
			}
			const CoordinateFrame& cf = part->getCoordinateFrame();
			if (appearance.find(i->first) == appearance.end() || tick % 6 == 0) {
				Appearance state(part);
				std::map<int, Appearance>::iterator before = appearance.find(i->first);
				if (before == appearance.end() || !(before->second == state)) {
					G3D::Quat rot(cf.rotation);
					out << "@D " << i->first << ' ' << state.shape << ' ' << state.solid << ' ' << state.anchored << ' '
						<< state.alpha << ' ' << state.color;
					appendVector(out, state.size);
					appendVector(out, cf.translation);
					out << ' ' << rot.x << ' ' << rot.y << ' ' << rot.z << ' ' << rot.w << ' ' << hexName(state.name)
						<< '\n';
					if (before == appearance.end()) {
						appearance.insert(std::make_pair(i->first, state));
					}
					else {
						before->second = state;
					}
				}
			}
			if (previous.find(i->first) == previous.end() || previous[i->first] != cf) {
				G3D::Quat q(cf.rotation);
				out << "@P " << i->first;
				appendVector(out, cf.translation);
				out << ' ' << q.x << ' ' << q.y << ' ' << q.z << ' ' << q.w << '\n';
				previous[i->first] = cf;
			}
			++i;
		}
		storage.flush(out);
		out << "@T " << tick << '\n';
	}

public:
	Room(DataModel* model,const PlaceReferents& authored)
		: dm(model), workspace(dm->getWorkspace()), players(dm->create<Network::Players>()), storage(dm,authored), nextPart(0), firstNew(0),
		  loading(true)
	{
		readParts(workspace);
		firstNew = nextPart;
		static_cast<Notifier<Instance, DescendentAdded>*>(workspace)->addListener(this);
		loading = false;
		dm->create<RunService>()->run();
	}
	~Room()
	{
		static_cast<Notifier<Instance, DescendentAdded>*>(workspace)->removeListener(this);
		dm->create<RunService>()->pause();
	}

	void command(std::istringstream& input)
	{
		std::string op;
		unsigned id = 0;
		if (!(input >> op >> id)) {
			throw std::runtime_error("Malformed room instruction");
		}
		if (op == "T") {
			for (std::map<unsigned, SeatState>::iterator i = seats.begin(); i != seats.end(); ++i) {
				Humanoid* h = humanoid(i->second);
				if (h) {
					h->setWalkDirection(i->second.walk);
					if (i->second.jump) {
						h->setJump(true);
					}
				}
				i->second.jump = false;
			}
			for (std::map<int,Vector3>::iterator v=platformVelocities.begin();v!=platformVelocities.end();) {
				if(!platformMoves.count(v->first)){
					if(parts.count(v->first))parts[v->first]->setLinearVelocity(v->second);
					platformVelocities.erase(v++);
				}else ++v;
			}
			platformMoves.clear();
			dm->step(1.0f / 60.0f);
			pendingBlasts.clear();
			std::ostringstream output;
			output << std::setprecision(8);
			report(output, id);
			writePipe(output.str());
			return;
		}
		if (op == "BLAST") {
			Vector3 position = readVector(input);
			float radius;
			if (!(input >> radius) || !_finite(radius) || radius <= 0 || radius > 100) {
				throw std::runtime_error("Invalid blast radius");
			}
			boost::shared_ptr<Explosion> blast = Creatable<Instance>::create<Explosion>();
			Explosion::propPosition.setValue(blast.get(), position);
			blast->setBlastRadius(radius);
			blast->setParent(workspace);
			pendingBlasts.push_back(blast);
			std::ostringstream output;
			output << std::setprecision(8) << "@E " << id;
			appendVector(output, position);
			output << ' ' << radius << '\n';
			writePipe(output.str());
			return;
		}
		if (op == "JOIN") {
			std::string name;
			int account;
			if (seats.size() >= 32 || seats.count(id) || !(input >> account >> name) || name.empty() ||
				name.size() > 32) {
				throw std::runtime_error("Invalid player");
			}
			Vector3 spawn = readVector(input);
			SeatState& seat = seats[id];
			seat.player = Creatable<Instance>::create<Network::Player>();
			seat.player->setName(name);
			Network::Player::prop_userId.setValue(seat.player.get(), account);
			seat.player->setParent(players);
			seat.player->loadCharacter();
			place(seat, spawn);
			return;
		}
		if (op == "PART") {
			if (!parts.count(id)) {
				return;
			}
			Vector3 position = readVector(input);
			float x, y, z, w;
			if (!(input >> x >> y >> z >> w) || !_finite(x + y + z + w) ||
				fabs(x * x + y * y + z * z + w * w - 1) > .05f) {
				throw std::runtime_error("Invalid rotation");
			}
			if(parts[id]->getAnchored()){
				if(!platformVelocities.count(id))platformVelocities[id]=parts[id]->getLinearVelocity();
				Vector3 speed=(position-parts[id]->getCoordinateFrame().translation)*60.0f;
				parts[id]->setLinearVelocity(speed.magnitude()>160.0f?Vector3::zero():speed);
				platformMoves.insert(id);
			}
			parts[id]->setCoordinateFrame(CoordinateFrame(G3D::Quat(x, y, z, w).toRotationMatrix(), position));
			return;
		}
		if (op == "HIDE") {
			if (parts.count(id)) {
				parts[id]->setParent(NULL);
			}
			return;
		}
		if (!seats.count(id)) {
			return;
		}
		SeatState& seat = seats[id];
		if (op == "LEAVE") {
			seat.player->setParent(NULL);
			seats.erase(id);
			return;
		}
		Humanoid* h = humanoid(seat);
		if (op == "SPAWN") {
			Vector3 feet = readVector(input);
			seat.player->loadCharacter();
			place(seat, feet);
			return;
		}
		if (!h) {
			return;
		}
		if (op == "TOOL") {
			std::string action, key;
			if (!(input >> action >> key) || key.size() > 96 || h->getHealth() <= 0) {
				return;
			}
			ModelInstance* character = seat.player->getCharacter();
			Backpack* bag = seat.player->getPlayerBackpack();
			if (!character || !bag) {
				return;
			}
			if (action == "equip") {
				Tool* current = character->findFirstChildOfType<Tool>();
				Tool* next = authoredTool(bag, key);
				if (next || key == "-") {
					if (current) {
						current->setParent(bag);
					}
					if (next) {
						next->setParent(character);
					}
				}
			}
			else if (Tool* current = authoredTool(character, key)) {
				if (action == "down") {
					current->activate();
				}
				else if (action == "up") {
					current->deactivate();
				}
			}
			return;
		}
		if (op == "MOVE") {
			float x, z;
			int jump;
			if (!(input >> x >> z >> jump) || !_finite(x + z)) {
				throw std::runtime_error("Invalid movement");
			}
			seat.walk = Vector3(x, 0, z);
			if (seat.walk.magnitude() > 1) {
				seat.walk = seat.walk.direction();
			}
			seat.jump = seat.jump || jump != 0;
		}
		else if (op == "VELOCITY") {
			Vector3 velocity = readVector(input);
			if (h->getTorso()) {
				h->getTorso()->setLinearVelocity(velocity);
			}
		}
		else if (op == "HEALTH") {
			float health;
			if (input >> health && _finite(health)) {
				h->setHealth(std::max(0.0f, std::min(h->getMaxHealth(), health)));
			}
		}
		else {
			throw std::runtime_error("Unknown room instruction");
		}
	}
};
} // namespace

int runClassicRoom(const char* filename)
{
	try {
		RBX::FactoryRegistrator registrations;
		RBX::Security::Impersonator identity(RBX::Security::TrustedWebService);
		CComObject<CWorkspace>* raw = NULL;
		if (FAILED(CComObject<CWorkspace>::CreateInstance(&raw)) || !raw) {
			throw std::runtime_error("Cannot initialize the native room");
		}
		CComPtr<IWorkspace> document(raw);
		std::ifstream input(filename, std::ios::binary);
		if (!input) {
			throw std::runtime_error("Cannot open the room place");
		}
		{ RBX::DataModel::Lock guard(raw->FUN_0046edc0()); raw->FUN_0046edc0()->ensurePlaceServices(true); }
		RBX::PlaceReferents ids;
		RBX::DataModel* dm = raw->FUN_0046edc0().get();
		RBX::DataModel::Lock lock(dm);
		dm->create<RBX::ScriptContext>()->setNetworkServer();
		if(input.peek()=='R')raw->FUN_0046ef00(input);
		else{RBX::readNetworkPlace(input,dm,ids);dm->getWorkspace()->joinAllHack();}
		Room room(dm,ids);
		writePipe("@READY openrbx-2007 1\n");
		std::string line;
		char buf[4096];
		DWORD count = 0;
		while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), buf, sizeof(buf), &count, NULL) && count) {
			line.append(buf, count);
			size_t next;
			while ((next = line.find('\n')) != std::string::npos) {
				std::istringstream command(line.substr(0, next));
				line.erase(0, next + 1);
				room.command(command);
			}
			if (line.size() > 8192) {
				throw std::runtime_error("Overlong room instruction");
			}
		}
		return 0;
	}
	catch (const std::exception& e) {
		try {
			writePipe(std::string("@ERROR ") + e.what() + "\n");
		}
		catch (...) {
		}
		return 1;
	}
}
