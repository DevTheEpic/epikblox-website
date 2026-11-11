#include "script/Script.h"

#include "network/Player.h"
#include "script/ScriptContext.h"
#include "util/ContentProvider.h"
#include "util/Name.h"
#include "v8datamodel/Team.h"

#include <boost/thread/once.hpp>

namespace RBX {

char sScript[] = "Script";

char sLocalScript[] = "LocalScript";

const Reflection::PropDescriptor<Script, std::string> Script::prop_EmbeddedSourceCode(
	"Source", "Data", &Script::getEmbeddedCode, &Script::setEmbeddedCode
);

const Reflection::PropDescriptor<Script, ContentId> Script::prop_SourceCodeId(
	"LinkedSource", "Data", &Script::getScriptId, &Script::setScriptId
);

Reflection::BoundProp<bool, 1> Script::prop_Disabled("Disabled", "Behavior", &Script::disabled);

} // namespace RBX

static boost::shared_ptr<const std::string> helloWorld;
static boost::once_flag flagInitScriptCpp = BOOST_ONCE_INIT;

namespace RBX {

// FUNCTION: WEBSERVICE 0x10068bf0
// FUNCTION: ROBLOX 0x00575380
Script::~Script()
{
}

// FUNCTION: WEBSERVICE 0x10068d50
// FUNCTION: ROBLOX 0x005754e0
boost::shared_ptr<const std::string> Script::requestCode()
{
	if (scriptId.isNull()) {
		return embeddedSource;
	}

	std::string id = scriptId.toString();
	std::replace(id.begin(), id.end(), '\\', '/');
	const char* roots[] = {"rbxasset://legacy/", "rbxassetid://", "http://www.roblox.com/asset/?id=", "https://www.roblox.com/asset/?id="};
	const char* bundled = " 1014475 1014476 1014609 1014610 1014611 1014616 1014617 1014618 1014631 1014650 1014651 1014652 1014653 1014654 1014655 ";
	for (unsigned i = 0; i < sizeof(roots) / sizeof(*roots); ++i) {
		if (id.compare(0, strlen(roots[i]), roots[i])) continue;
		std::string number = id.substr(strlen(roots[i]));
		if (i == 0 && number.size() > 4 && number.substr(number.size()-4) == ".lua") number.resize(number.size()-4);
		if (number.size() == 7 && number.find_first_not_of("0123456789") == std::string::npos &&
		    std::string(bundled).find(" " + number + " ") != std::string::npos)
			return ContentProvider::singleton().requestContentString(ContentId::fromAssets("legacy/" + number + ".lua"));
	}
	throw std::runtime_error("Unsupported LinkedSource on " + getName() + ". Use bundled code or embed the script Source.");
}

} // namespace RBX

// FUNCTION: WEBSERVICE 0x10069000
// FUNCTION: ROBLOX 0x00575800
static void initScriptCpp()
{
	helloWorld.reset(new std::string("print(\"Hello world!\")\r\n"));
}

namespace RBX {

// FUNCTION: WEBSERVICE 0x100699a0
// FUNCTION: ROBLOX 0x00575cf0
Script::Script() : DescribedCreatable<Script, Instance, sScript>("Script"), disabled(false), owner(NULL)
{
	boost::call_once(initScriptCpp, flagInitScriptCpp);

	embeddedSource = helloWorld;
}

// FUNCTION: WEBSERVICE 0x10069aa0
// FUNCTION: ROBLOX 0x00575df0
void Script::onAncestorChanged(const AncestorChanged& event)
{
	Instance::onAncestorChanged(event);

	IScriptOwner* newOwner = NULL;

	for (Instance* i = getParent(); i != NULL; i = i->getParent()) {
		IScriptOwner* scriptOwner = dynamic_cast<IScriptOwner*>(i);

		const std::string& cls=i->getClassName().name;
		if (cls=="ServerStorage" || cls=="ReplicatedStorage") { newOwner=NULL; break; }
		if (cls=="ServerScriptService") { newOwner=scriptOwner->scriptShouldRun(this); break; }
		if (!newOwner && scriptOwner) newOwner=scriptOwner->scriptShouldRun(this);
	}

	if (newOwner != owner) {
		if (owner) {
			owner->releaseScript(this);
		}

		owner = newOwner;

		if (ScriptContext* scriptContext = ServiceProvider::find<ScriptContext>(this)) {
			scriptContext->removeScript(this);

			if (owner) {
				owner->runScript(this, scriptContext);
			}
		}
	}
}

// FUNCTION: WEBSERVICE 0x10069b40
// FUNCTION: ROBLOX 0x00575e90
void Script::onServiceProvider(const ServiceProvider* oldProvider, const ServiceProvider* newProvider)
{
	if (ScriptContext* scriptContext = oldProvider ? oldProvider->find<ScriptContext>() : NULL) {
		scriptContext->removeScript(this);
	}

	Instance::onServiceProvider(oldProvider, newProvider);
}

// FUNCTION: WEBSERVICE 0x10069cd0
// FUNCTION: ROBLOX 0x00576020
LocalScript::LocalScript()
{
	setName("LocalScript");
}

// FUNCTION: WEBSERVICE 0x10069e80
// FUNCTION: ROBLOX 0x005761d0
void Script::setEmbeddedCode(const std::string& value)
{
	if (*embeddedSource != value) {
		embeddedSource.reset(new std::string(value));
		raisePropertyChanged(prop_EmbeddedSourceCode);
	}
}

// FUNCTION: WEBSERVICE 0x10069f10
// FUNCTION: ROBLOX 0x00576260
void Script::setScriptId(const ContentId& value)
{
	if (scriptId != value) {
		scriptId = value;
		requestCode();
		raisePropertyChanged(prop_SourceCodeId);
	}
}

} // namespace RBX

template const RBX::Name& RBX::Name::doDeclare<RBX::sTeam>();
template const RBX::Name& RBX::Name::doDeclare<RBX::Network::sPlayer>();
template void RBX::Name::callDoDeclare<RBX::sTeam>();
template void RBX::Name::callDoDeclare<RBX::Network::sPlayer>();

template const RBX::FactoryProduct<RBX::Network::Player, RBX::Instance, RBX::Network::sPlayer>::Creator
	RBX::FactoryProduct<RBX::Network::Player, RBX::Instance, RBX::Network::sPlayer>::creator;

template class RBX::FactoryProduct<RBX::Script, RBX::Instance, RBX::sScript>;
template class RBX::Reflection::
	Described<RBX::Script, RBX::sScript, RBX::FactoryProduct<RBX::Script, RBX::Instance, RBX::sScript> >;
template class RBX::DescribedCreatable<RBX::Script, RBX::Instance, RBX::sScript>;

template class RBX::FactoryProduct<RBX::LocalScript, RBX::Script, RBX::sLocalScript>;
template class RBX::Reflection::Described<
	RBX::LocalScript,
	RBX::sLocalScript,
	RBX::FactoryProduct<RBX::LocalScript, RBX::Script, RBX::sLocalScript> >;
template class RBX::DescribedCreatable<RBX::LocalScript, RBX::Script, RBX::sLocalScript>;
