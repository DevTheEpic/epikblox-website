#include "script/ScriptEvent.h"

#include "script/ScriptContext.h"

#include <lua.h>
#include <G3D/System.h>

namespace RBX {
namespace Lua {

// FUNCTION: WEBSERVICE 0x100b5790
// FUNCTION: ROBLOX 0x00601f80
YieldingThreads::WaitingThread::WaitingThread(lua_State* L, double requestedDelay)
	: thread(new ThreadRef(L)), requestedDelay(requestedDelay), elapsedTime(0.0)
{
}

// FUNCTION: WEBSERVICE 0x100b5e00
// FUNCTION: ROBLOX 0x006025f0
YieldingThreads::YieldingThreads(ScriptContext* context) : context(context)
{
}

// FUNCTION: WEBSERVICE 0x100b5f80
// FUNCTION: ROBLOX 0x00602770
void YieldingThreads::queueWaiter(lua_State* L, double requestedDelay)
{
	ep_capture(L);

	if(waitingThreads.size()>=2048)luaL_error(L,"Pending task limit reached");
	waitingThreads.push_back(WaitingThread(L, requestedDelay));
}

// FUNCTION: WEBSERVICE 0x100b6030
// FUNCTION: ROBLOX 0x00602820
void YieldingThreads::resume(Heartbeat event)
{
	if (waitingThreads.size() == 0) {
		return;
	}

	ThreadRefs copy;copy.swap(waitingThreads);
	ThreadRefs deferred;
	const double start=G3D::System::getTick();

	for (ThreadRefs::iterator iter = copy.begin(); iter != copy.end(); ++iter) {
		if (!iter->thread->thread()) {
			continue;
		}

		iter->elapsedTime += event.step;
		if (iter->elapsedTime < iter->requestedDelay || G3D::System::getTick()-start>=.006) {
			deferred.push_back(*iter);
		}
		else {
			lua_State* thread = iter->thread->thread();

			const int oldTop = lua_gettop(thread);

			const bool interrupted=ep_preempted(thread)!=0;
			if(!interrupted)lua_pushnumber(thread,iter->elapsedTime);
			context->resume(thread,interrupted?0:1);

			if(!interrupted && !ep_preempted(thread))lua_settop(thread,oldTop);
		}
	}
	deferred.insert(deferred.end(),waitingThreads.begin(),waitingThreads.end());
	waitingThreads.swap(deferred);
}

// FUNCTION: WEBSERVICE 0x100b61d0
// FUNCTION: ROBLOX 0x006029c0
void YieldingThreads::queueWaiter(lua_State* L)
{
	queueWaiter(L, 0.0);
}

} // namespace Lua
} // namespace RBX
