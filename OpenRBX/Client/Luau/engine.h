#ifndef EPIKBLOX_LUAU_ENGINE_H
#define EPIKBLOX_LUAU_ENGINE_H
#include <stddef.h>
struct lua_State;
typedef int (*lua_CFunction)(lua_State*);
typedef void* (*lua_Alloc)(void*, void*, size_t, size_t);
typedef double lua_Number;
typedef int lua_Integer;
struct luaL_Reg
{
	const char* name;
	lua_CFunction func;
};
enum
{
	LUA_TNIL = 0,
	LUA_TBOOLEAN = 1,
	LUA_TLIGHTUSERDATA = 2,
	LUA_TNUMBER = 3,
	LUA_TSTRING = 4,
	LUA_TTABLE = 5,
	LUA_TFUNCTION = 6,
	LUA_TUSERDATA = 7,
	LUA_TTHREAD = 8,
	LUA_YIELD = 1
};
enum
{
	LUA_REGISTRYINDEX = -10000,
	LUA_ENVIRONINDEX = -10001,
	LUA_GLOBALSINDEX = -10002,
	LUA_MULTRET = -1,
	LUA_GCCOLLECT = 2,
	LUA_GCSTEP = 5
};
extern "C"
{
	__declspec(dllimport) void ep_guard(lua_State*, int (*)(lua_CFunction, lua_State*));
	__declspec(dllimport) void ep_setclient(lua_State*, int);
	__declspec(dllimport) int ep_isclient(lua_State*);
	__declspec(dllimport) int ep_gettop(lua_State* L);
	__declspec(dllimport) void ep_settop(lua_State* L, int i);
	__declspec(dllimport) void ep_pushvalue(lua_State* L, int i);
	__declspec(dllimport) void ep_remove(lua_State* L, int i);
	__declspec(dllimport) void ep_insert(lua_State* L, int i);
	__declspec(dllimport) void ep_replace(lua_State* L, int i);
	__declspec(dllimport) void ep_pushnil(lua_State* L);
	__declspec(dllimport) void ep_pushboolean(lua_State* L, int n);
	__declspec(dllimport) void ep_pushnumber(lua_State* L, double n);
	__declspec(dllimport) void ep_pushinteger(lua_State* L, int n);
	__declspec(dllimport) void ep_pushstring(lua_State* L, const char* s);
	__declspec(dllimport) void ep_pushlightuserdata(lua_State* L, void* p);
	__declspec(dllimport) int ep_pushthread(lua_State* L);
	__declspec(dllimport) void ep_pushcclosure(lua_State* L, lua_CFunction f, int n);
	__declspec(dllimport) void ep_createtable(lua_State* L, int a, int h);
	__declspec(dllimport) void ep_gettable(lua_State* L, int i);
	__declspec(dllimport) void ep_settable(lua_State* L, int i);
	__declspec(dllimport) void ep_getfield(lua_State* L, int i, const char* k);
	__declspec(dllimport) void ep_setfield(lua_State* L, int i, const char* k);
	__declspec(dllimport) void ep_rawget(lua_State* L, int i);
	__declspec(dllimport) void ep_rawset(lua_State* L, int i);
	__declspec(dllimport) void ep_rawgeti(lua_State* L, int i, int n);
	__declspec(dllimport) void ep_rawseti(lua_State* L, int i, int n);
	__declspec(dllimport) int ep_getmetatable(lua_State* L, int i);
	__declspec(dllimport) int ep_setmetatable(lua_State* L, int i);
	__declspec(dllimport) int ep_rawequal(lua_State* L, int a, int b);
	__declspec(dllimport) int ep_isnumber(lua_State* L, int i);
	__declspec(dllimport) int ep_isstring(lua_State* L, int i);
	__declspec(dllimport) double ep_tonumber(lua_State* L, int i);
	__declspec(dllimport) int ep_tointeger(lua_State* L, int i);
	__declspec(dllimport) int ep_toboolean(lua_State* L, int i);
	__declspec(dllimport) const char* ep_tolstring(lua_State* L, int i, size_t* n);
	__declspec(dllimport) void* ep_touserdata(lua_State* L, int i);
	__declspec(dllimport) size_t ep_objlen(lua_State* L, int i);
	__declspec(dllimport) void ep_xmove(lua_State* L, lua_State* to, int n);
	__declspec(dllimport) lua_State* ep_newthread(lua_State* L);
	__declspec(dllimport) void ep_call(lua_State* L, int a, int n);
	__declspec(dllimport) int ep_yield(lua_State* L, int n);
	__declspec(dllimport) int ep_error(lua_State* L);
	__declspec(dllimport) int ep_L_newmetatable(lua_State* L, const char* name);
	__declspec(dllimport) void* ep_L_checkudata(lua_State* L, int i, const char* name);
	__declspec(dllimport) const char* ep_L_checklstring(lua_State* L, int i, size_t* n);
	__declspec(dllimport) const char* ep_L_optlstring(lua_State* L, int i, const char* s, size_t* n);
	__declspec(dllimport) double ep_L_checknumber(lua_State* L, int i);
	__declspec(dllimport) void ep_L_register(lua_State* L, const char* name, const luaL_Reg* functions);
	__declspec(dllimport) int ep_open_base(lua_State* L);
	__declspec(dllimport) int ep_open_math(lua_State* L);
	__declspec(dllimport) int ep_open_string(lua_State* L);
	__declspec(dllimport) int ep_open_table(lua_State* L);
	__declspec(dllimport) const char* ep_trace(lua_State* L);
	__declspec(dllimport) void* ep_userdata_dtor(lua_State* L, size_t n, void (*dtor)(lua_State*, void*));
	__declspec(dllimport) void ep_sandboxstate(lua_State* L);
	__declspec(dllimport) void ep_sandboxthread(lua_State* L);
	__declspec(dllimport) lua_State* ep_newstate(lua_Alloc allocator, void* user);
	__declspec(dllimport) void ep_close(lua_State* L);
	__declspec(dllimport) int ep_resume(lua_State* L, int args);
	__declspec(dllimport) int ep_type(lua_State* L, int i);
	__declspec(dllimport) int ep_gc(lua_State* L, int op, int data);
	__declspec(dllimport) int ep_L_ref(lua_State* L, int registry);
	__declspec(dllimport) void ep_L_unref(lua_State* L, int registry, int ref);
	__declspec(dllimport) int ep_L_error(lua_State* L, const char* format, ...);
	__declspec(dllimport) int ep_L_loadbuffer(lua_State* L, const char* bytes, size_t size, const char* name);
	__declspec(dllimport) void ep_setidentity(lua_State* L, int id);
	__declspec(dllimport) int ep_getidentity(lua_State* L);
	__declspec(dllimport) void ep_setcontext(lua_State* L, void* ctx);
	__declspec(dllimport) void* ep_getcontext(lua_State* L);
	__declspec(dllimport) unsigned ep_threads(lua_State* L);
	__declspec(dllimport) int ep_captured(lua_State* L);
	__declspec(dllimport) int ep_preempted(lua_State* L);
	__declspec(dllimport) const char* ep_scriptname(lua_State* L);
	__declspec(dllimport) void ep_beginframe(lua_State* L);
	__declspec(dllimport) void ep_capture(lua_State* L);
	__declspec(dllimport) void ep_scriptbudget(lua_State* L);
	__declspec(dllimport) void ep_safecompat(lua_State* L);
	__declspec(dllimport) void ep_saveassociation(lua_State* L);
	__declspec(dllimport) void ep_getassociation(lua_State* L);
	__declspec(dllimport) int ep_charge(lua_State* L, int resource);
}
#define lua_gettop ep_gettop
#define lua_settop ep_settop
#define lua_pushvalue ep_pushvalue
#define lua_remove ep_remove
#define lua_insert ep_insert
#define lua_replace ep_replace
#define lua_pushnil ep_pushnil
#define lua_pushboolean ep_pushboolean
#define lua_pushnumber ep_pushnumber
#define lua_pushinteger ep_pushinteger
#define lua_pushstring ep_pushstring
#define lua_pushlightuserdata ep_pushlightuserdata
#define lua_pushthread ep_pushthread
#define lua_pushcclosure ep_pushcclosure
#define lua_createtable ep_createtable
#define lua_gettable ep_gettable
#define lua_settable ep_settable
#define lua_getfield ep_getfield
#define lua_setfield ep_setfield
#define lua_rawget ep_rawget
#define lua_rawset ep_rawset
#define lua_rawgeti ep_rawgeti
#define lua_rawseti ep_rawseti
#define lua_getmetatable ep_getmetatable
#define lua_setmetatable ep_setmetatable
#define lua_rawequal ep_rawequal
#define lua_isnumber ep_isnumber
#define lua_isstring ep_isstring
#define lua_tonumber ep_tonumber
#define lua_tointeger ep_tointeger
#define lua_toboolean ep_toboolean
#define lua_tolstring ep_tolstring
#define lua_touserdata ep_touserdata
#define lua_objlen ep_objlen
#define lua_xmove ep_xmove
#define lua_newthread ep_newthread
#define lua_call ep_call
#define lua_yield ep_yield
#define lua_error ep_error
#define luaL_newmetatable ep_L_newmetatable
#define luaL_checkudata ep_L_checkudata
#define luaL_checklstring ep_L_checklstring
#define luaL_optlstring ep_L_optlstring
#define luaL_checknumber ep_L_checknumber
#define luaL_register ep_L_register
#define luaopen_base ep_open_base
#define luaopen_math ep_open_math
#define luaopen_string ep_open_string
#define luaopen_table ep_open_table
#define lua_newstate ep_newstate
#define lua_close ep_close
#define lua_resume ep_resume
#define lua_type ep_type
#define lua_gc ep_gc
#define luaL_ref ep_L_ref
#define luaL_unref ep_L_unref
#define luaL_error ep_L_error
#define luaL_loadbuffer ep_L_loadbuffer
#define lua_pop(L, n) lua_settop((L), -(n) - 1)
#define lua_newtable(L) lua_createtable((L), 0, 0)
#define lua_tostring(L, i) lua_tolstring((L), (i), NULL)
#define lua_isnil(L, i) (lua_type((L), (i)) == LUA_TNIL)
#define lua_pushcfunction(L, f) lua_pushcclosure((L), (f), 0)
#define lua_pushliteral(L, s) lua_pushstring((L), (s))
#define lua_getglobal(L, s) lua_getfield((L), LUA_GLOBALSINDEX, (s))
#define lua_upvalueindex(i) (LUA_GLOBALSINDEX - (i))
#define luaL_checkstring(L, i) ep_L_checklstring((L), (i), NULL)
#define luaL_optstring(L, i, s) ep_L_optlstring((L), (i), (s), NULL)
#endif
