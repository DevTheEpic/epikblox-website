#include "Luau/Compiler.h"
#include "lua.h"
#include "lualib.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdarg>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <new>
#include <string>

#define API extern "C" __declspec(dllexport)
static int idx(int i)
{
	if (i > -10000) {
		return i;
	}
	if (i == -10000) {
		return LUA_REGISTRYINDEX;
	}
	if (i == -10001) {
		return LUA_ENVIRONINDEX;
	}
	return i == -10002 ? LUA_GLOBALSINDEX : lua_upvalueindex(-10001 - i);
}
API int ep_gettop(lua_State* L)
{
	return lua_gettop(L);
}
API int ep_preempted(lua_State* L);
API void ep_settop(lua_State* L, int i)
{
	lua_settop(L, i);
}
API void ep_pushvalue(lua_State* L, int i)
{
	lua_pushvalue(L, idx(i));
}
API void ep_remove(lua_State* L, int i)
{
	lua_remove(L, idx(i));
}
API void ep_insert(lua_State* L, int i)
{
	lua_insert(L, idx(i));
}
API void ep_replace(lua_State* L, int i)
{
	lua_replace(L, idx(i));
}
API void ep_pushnil(lua_State* L)
{
	lua_pushnil(L);
}
API void ep_pushboolean(lua_State* L, int n)
{
	lua_pushboolean(L, n);
}
API void ep_pushnumber(lua_State* L, double n)
{
	lua_pushnumber(L, n);
}
API void ep_pushinteger(lua_State* L, int n)
{
	lua_pushinteger(L, n);
}
API void ep_pushstring(lua_State* L, const char* s)
{
	lua_pushstring(L, s);
}
API void ep_pushlightuserdata(lua_State* L, void* p)
{
	lua_pushlightuserdata(L, p);
}
API int ep_pushthread(lua_State* L)
{
	return lua_pushthread(L);
}
static int dispatch(lua_State* L);
API void ep_pushcclosure(lua_State* L, lua_CFunction f, int n)
{
	lua_pushlightuserdata(L, reinterpret_cast<void*>(f));
	lua_insert(L, -1 - n);
	lua_pushcclosurek(L, dispatch, "Epikblox", n + 1, nullptr);
}
API void ep_createtable(lua_State* L, int a, int h)
{
	lua_createtable(L, a, h);
}
API void ep_gettable(lua_State* L, int i)
{
	lua_gettable(L, idx(i));
}
API void ep_settable(lua_State* L, int i)
{
	lua_settable(L, idx(i));
}
API void ep_getfield(lua_State* L, int i, const char* k)
{
	lua_getfield(L, idx(i), k);
}
API void ep_setfield(lua_State* L, int i, const char* k)
{
	lua_setfield(L, idx(i), k);
}
API void ep_rawget(lua_State* L, int i)
{
	lua_rawget(L, idx(i));
}
API void ep_rawset(lua_State* L, int i)
{
	lua_rawset(L, idx(i));
}
API void ep_rawgeti(lua_State* L, int i, int n)
{
	lua_rawgeti(L, idx(i), n);
}
API void ep_rawseti(lua_State* L, int i, int n)
{
	lua_rawseti(L, idx(i), n);
}
API int ep_getmetatable(lua_State* L, int i)
{
	return lua_getmetatable(L, idx(i));
}
API int ep_setmetatable(lua_State* L, int i)
{
	return lua_setmetatable(L, idx(i));
}
API int ep_rawequal(lua_State* L, int a, int b)
{
	return lua_rawequal(L, idx(a), idx(b));
}
API int ep_isnumber(lua_State* L, int i)
{
	return lua_isnumber(L, idx(i));
}
API int ep_isstring(lua_State* L, int i)
{
	return lua_isstring(L, idx(i));
}
API double ep_tonumber(lua_State* L, int i)
{
	return lua_tonumber(L, idx(i));
}
API int ep_tointeger(lua_State* L, int i)
{
	return lua_tointeger(L, idx(i));
}
API int ep_toboolean(lua_State* L, int i)
{
	return lua_toboolean(L, idx(i));
}
API const char* ep_tolstring(lua_State* L, int i, size_t* n)
{
	return lua_tolstring(L, idx(i), n);
}
API void* ep_touserdata(lua_State* L, int i)
{
	return lua_touserdata(L, idx(i));
}
API size_t ep_objlen(lua_State* L, int i)
{
	return lua_objlen(L, idx(i));
}
API void ep_xmove(lua_State* L, lua_State* to, int n)
{
	lua_xmove(L, to, n);
}
API lua_State* ep_newthread(lua_State* L)
{
	return lua_newthread(L);
}
API void ep_call(lua_State* L, int a, int n)
{
	lua_call(L, a, n);
}
API int ep_yield(lua_State* L, int n)
{
	return lua_yield(L, n);
}
API int ep_error(lua_State* L)
{
	lua_error(L);
	return 0;
}
API int ep_L_newmetatable(lua_State* L, const char* name)
{
	int created = luaL_newmetatable(L, name);
	if (created) {
		lua_pushliteral(L, "protected");
		lua_setfield(L, -2, "__metatable");
	}
	return created;
}
API void* ep_L_checkudata(lua_State* L, int i, const char* name)
{
	return luaL_checkudata(L, i, name);
}
API const char* ep_L_checklstring(lua_State* L, int i, size_t* n)
{
	return luaL_checklstring(L, i, n);
}
API const char* ep_L_optlstring(lua_State* L, int i, const char* s, size_t* n)
{
	return luaL_optlstring(L, i, s, n);
}
API double ep_L_checknumber(lua_State* L, int i)
{
	return luaL_checknumber(L, i);
}
API void ep_L_register(lua_State* L, const char* name, const luaL_Reg* functions)
{
	static const luaL_Reg empty[] = {{nullptr, nullptr}};
	luaL_register(L, name, empty);
	for (const luaL_Reg* item = functions; item && item->name; ++item) {
		ep_pushcclosure(L, item->func, 0);
		lua_setfield(L, -2, item->name);
	}
}
API int ep_open_base(lua_State* L)
{
	return luaopen_base(L);
}
API int ep_open_math(lua_State* L)
{
	return luaopen_math(L);
}
API int ep_open_string(lua_State* L)
{
	return luaopen_string(L);
}
API int ep_open_table(lua_State* L)
{
	return luaopen_table(L);
}
API const char* ep_trace(lua_State* L)
{
	return lua_debugtrace(L);
}
API void* ep_userdata_dtor(lua_State* L, size_t n, void (*dtor)(lua_State*, void*))
{
	return lua_newuserdatadtor(L, n, dtor);
}
API void ep_sandboxstate(lua_State* L)
{
	luaL_sandbox(L);
}
API void ep_sandboxthread(lua_State* L)
{
	luaL_sandboxthread(L);
}

namespace {
using Clock = std::chrono::steady_clock;
struct Budget
{
	size_t bytes = 0;
	unsigned allocations = 0, connections = 0;
	int association = -1;
	bool stopped = false;
	std::string label;
	unsigned frame=0;
	std::chrono::nanoseconds spent{};
};
struct VM
{
	std::array<Budget, 1025> budgets{};
	size_t bytes = 0;
	unsigned owner = 0, next = 0, threads = 0, instances = 0;
	void* context = nullptr;
	int (*guard)(lua_CFunction, lua_State*) = nullptr;
	bool client = false;
	Clock::time_point deadline = Clock::time_point::max();
	Clock::time_point hardDeadline=Clock::time_point::max();
	unsigned frame=0,depth=0,pollsLeft=0;
	bool framed=false;
	std::chrono::nanoseconds spent{};
};
struct Thread
{
	unsigned owner = 0;
	int identity = 0;
	bool captured = false, paused=false;
	unsigned slices=0;
	int resumeArgs=0;
};
struct alignas(std::max_align_t) Header
{
	size_t size;
	unsigned owner;
};
Thread* thread(lua_State* L)
{
	return static_cast<Thread*>(lua_getthreaddata(L));
}
VM* state(lua_State* L)
{
	return static_cast<VM*>(lua_callbacks(L)->userdata);
}
void* allocate(void* opaque, void* pointer, size_t, size_t size)
{
	VM* vm = static_cast<VM*>(opaque);
	Header* old = pointer ? static_cast<Header*>(pointer) - 1 : nullptr;
	unsigned owner = old ? old->owner : vm->owner;
	size_t before = old ? old->size : 0;
	Budget& b = vm->budgets[owner];
	if (!size) {
		if (old) {
			vm->bytes -= before;
			b.bytes -= before;
			std::free(old);
		}
		return nullptr;
	}
	if (size > 32 * 1024 * 1024 || vm->bytes - before + size > 48 * 1024 * 1024 ||
		(owner && b.bytes - before + size > 6 * 1024 * 1024)) {
		return nullptr;
	}
	Header* block = static_cast<Header*>(std::realloc(old, sizeof(Header) + size));
	if (!block) {
		return nullptr;
	}
	vm->bytes = vm->bytes - before + size;
	b.bytes = b.bytes - before + size;
	block->size = size;
	block->owner = owner;
	return block + 1;
}
void lifecycle(lua_State* parent, lua_State* child)
{
	VM* vm = state(child);
	if (parent) {
		Thread* t = new (std::nothrow) Thread(*thread(parent));
		if (!t) {
			luaL_error(parent, "Coroutine allocation failed");
		}
		t->captured=false;t->paused=false;t->slices=0;t->resumeArgs=0;
		lua_setthreaddata(child, t);
		++vm->threads;
	}
	else {
		delete thread(child);
		lua_setthreaddata(child, nullptr);
		--vm->threads;
	}
}
void interrupt(lua_State* L, int gc)
{
	if (gc >= 0) {
		return;
	}
	VM* vm = state(L);
	Budget& b = vm->budgets[thread(L)->owner];
	if(!b.stopped && vm->pollsLeft){--vm->pollsLeft;return;}
	vm->pollsLeft=63;
	const auto now=Clock::now();
	if(!b.stopped && now<=vm->deadline)return;
	if(!vm->framed || !thread(L)->owner)b.stopped=true;
	if(lua_isyieldable(L)){lua_break(L);return;}
	if(b.stopped || now>vm->hardDeadline){b.stopped=true;luaL_error(L,"execution limit in a non-yieldable callback");}
}
int denied(lua_State* L)
{
	luaL_error(L, "%s is unavailable in game scripts", lua_tostring(L, lua_upvalueindex(1)));
}
} // namespace
static int dispatch(lua_State* L)
{
	lua_CFunction f = reinterpret_cast<lua_CFunction>(lua_touserdata(L, lua_upvalueindex(1)));
	return state(L)->guard ? state(L)->guard(f, L) : f(L);
}
API void ep_guard(lua_State* L, int (*f)(lua_CFunction, lua_State*))
{
	state(L)->guard = f;
}
API int ep_isclient(lua_State* L)
{
	return state(L)->client;
}
API void ep_setclient(lua_State* L, int value)
{
	state(L)->client = value != 0;
}
API lua_State* ep_newstate(lua_Alloc, void*)
{
	VM* vm = new (std::nothrow) VM();
	if (!vm) {
		return nullptr;
	}
	lua_State* L = lua_newstate(allocate, vm);
	if (!L) {
		delete vm;
		return nullptr;
	}
	lua_callbacks(L)->userdata = vm;
	lua_setthreaddata(L, new Thread());
	lua_callbacks(L)->userthread = lifecycle;
	lua_callbacks(L)->interrupt = interrupt;
	vm->threads = 1;
	return L;
}
API void ep_close(lua_State* L)
{
	VM* vm = state(L);
	Thread* main = thread(L);
	lua_setthreaddata(L, nullptr);
	lua_close(L);
	delete main;
	delete vm;
}
API int ep_type(lua_State* L, int i)
{
	switch (lua_type(L, idx(i))) {
	case LUA_TNIL:
		return 0;
	case LUA_TBOOLEAN:
		return 1;
	case LUA_TLIGHTUSERDATA:
		return 2;
	case LUA_TNUMBER:
	case LUA_TINTEGER:
		return 3;
	case LUA_TSTRING:
		return 4;
	case LUA_TTABLE:
		return 5;
	case LUA_TFUNCTION:
		return 6;
	case LUA_TUSERDATA:
		return 7;
	case LUA_TTHREAD:
		return 8;
	default:
		return -1;
	}
}
API int ep_gc(lua_State* L, int op, int data)
{
	return lua_gc(L, op == 2 ? LUA_GCCOLLECT : LUA_GCSTEP, data);
}
API int ep_L_ref(lua_State* L, int)
{
	int value = lua_ref(L, -1);
	lua_pop(L, 1);
	return value;
}
API void ep_L_unref(lua_State* L, int, int value)
{
	lua_unref(L, value);
}
API int ep_L_error(lua_State* L, const char* format, ...)
{
	char buffer[1200];
	va_list args;
	va_start(args, format);
	vsnprintf(buffer, sizeof(buffer), format, args);
	va_end(args);
	luaL_error(L, "%s", buffer);
}
API void ep_setidentity(lua_State* L, int id)
{
	thread(L)->identity = id;
}
API int ep_getidentity(lua_State* L)
{
	return thread(L)->identity;
}
API void ep_setcontext(lua_State* L, void* ctx)
{
	state(L)->context = ctx;
}
API void* ep_getcontext(lua_State* L)
{
	return state(L)->context;
}
API unsigned ep_threads(lua_State* L)
{
	return state(L)->threads;
}
API int ep_captured(lua_State* L)
{
	return thread(L)->captured;
}
API void ep_capture(lua_State* L)
{
	thread(L)->captured = true;
}
API void ep_scriptbudget(lua_State* L)
{
	VM* vm = state(L);
	if (vm->next < 1023) {
		thread(L)->owner = ++vm->next;
	}
	else {
		thread(L)->owner = 1024;
		vm->budgets[1024].stopped = true;
	}
}
API void ep_saveassociation(lua_State* L)
{
	Budget& b = state(L)->budgets[thread(L)->owner];
	if (b.association >= 0) {
		lua_unref(L, b.association);
	}
	b.association = lua_ref(L, -1);
	lua_pop(L, 1);
}
API void ep_getassociation(lua_State* L)
{
	int ref = state(L)->budgets[thread(L)->owner].association;
	if (ref < 0) {
		lua_pushnil(L);
	}
	else {
		lua_getref(L, ref);
	}
}
API int ep_charge(lua_State* L, int resource)
{
	Budget& b = state(L)->budgets[thread(L)->owner];
	if (resource == 0) {
		return ++b.allocations <= 4096 && ++state(L)->instances <= 16384;
	}
	return ++b.connections <= 2048;
}
API int ep_L_loadbuffer(lua_State* L, const char* bytes, size_t n, const char* label)
{
	if (n > 128 * 1024 || (n && (bytes[0] == '\x1b' || bytes[0] == 0))) {
		lua_pushliteral(L, "Only source text up to 128 KiB is supported");
		return 3;
	}
	try {
		Luau::CompileOptions options;
		options.optimizationLevel = 1;
		options.debugLevel = 1;
		std::string bytecode = Luau::compile(std::string(bytes, n), options);
		auto* vm = state(L);
		Budget& budget=vm->budgets[thread(L)->owner];
		if(budget.label.empty() && label)budget.label=std::string(label[0]=='='?label+1:label).substr(0,220);
		unsigned old = vm->owner;
		vm->owner = thread(L)->owner;
		int result = luau_load(L, label, bytecode.data(), bytecode.size(), 0);
		vm->owner = old;
		return result ? 3 : 0;
	}
	catch (const std::exception& e) {
		lua_pushstring(L, e.what());
		return 3;
	}
}
API const char* ep_scriptname(lua_State* L){return state(L)->budgets[thread(L)->owner].label.c_str();}
API int ep_preempted(lua_State* L)
{
    Thread* t=thread(L);
    return t && t->paused;
}
API void ep_beginframe(lua_State* L)
{
    VM* vm=state(L);
    vm->framed=true;
    vm->spent={};
    ++vm->frame;
}
static int scriptError(lua_State* L,const Budget& b,const char* reason)
{
    lua_settop(L,0);
    lua_pushfstring(L,"%s: %s",b.label.empty()?"Script":b.label.c_str(),reason);
    return 2;
}
API int ep_resume(lua_State* L, int args)
{
    VM* vm=state(L);
    Thread* t=thread(L);
    Budget& b=vm->budgets[t->owner];
    if(b.stopped){t->paused=false;return scriptError(L,b,"execution stopped after exceeding the script limit");}
    if(b.frame!=vm->frame){b.frame=vm->frame;b.spent={};}
    const bool managed=vm->framed && t->owner!=0;
    if(managed && (vm->spent>=std::chrono::milliseconds(6) || b.spent>=std::chrono::milliseconds(3))){
        if(!t->paused){t->resumeArgs=args;t->paused=true;}
        return 42;
    }
    if(t->paused){args=t->resumeArgs;t->paused=false;}
    const unsigned old=vm->owner;
    const auto previous=vm->deadline;
    const auto previousHard=vm->hardDeadline;
    auto started=Clock::now();
    vm->owner=t->owner;
    t->captured=false;
    vm->deadline=std::min(previous,started+std::chrono::milliseconds(managed?2:15));
    vm->hardDeadline=std::min(previousHard,started+std::chrono::milliseconds(managed?32:15));
    vm->pollsLeft=0;
    const bool outer=vm->depth++==0;
    const int status=lua_resume(L,nullptr,args);
    --vm->depth;
    const auto elapsed=Clock::now()-started;
    if(outer)vm->spent+=elapsed;
    b.spent+=elapsed;
    vm->deadline=previous;
    vm->hardDeadline=previousHard;
    vm->owner=old;
    if(status==LUA_BREAK && managed && !b.stopped){
        if(++t->slices<=64){t->paused=true;t->resumeArgs=0;return 42;}
        b.stopped=true;
    }
    if(status==LUA_BREAK || b.stopped){
        b.stopped=true;t->paused=false;
        return scriptError(L,b,managed?"execution budget exceeded without yielding (64 slices or a blocked VM callback)":"script exceeded its 15 ms execution limit");
    }
    t->slices=0;
    return status;
}
API void ep_safecompat(lua_State* L)
{
	for (auto name :
		 {"loadfile",
		  "dofile",
		  "loadstring",
		  "getfenv",
		  "setfenv",
		  "require",
		  "newproxy",
		  "collectgarbage",
		  "settings",
		  "stats"}) {
		lua_pushstring(L, name);
		lua_pushcclosure(L, denied, "restricted API", 1);
		lua_setglobal(L, name);
	}
	for (auto name : {"io", "os", "debug", "package", "_G"}) {
		lua_pushnil(L);
		lua_setglobal(L, name);
	}
	luaopen_coroutine(L);
	lua_settop(L, 0);
	luaopen_utf8(L);
	lua_settop(L, 0);
	lua_getglobal(L, "math");
	lua_getfield(L, -1, "fmod");
	lua_setfield(L, -2, "mod");
	lua_pop(L, 1);
}
