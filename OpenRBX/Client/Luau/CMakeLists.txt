cmake_minimum_required(VERSION 3.20)
project(EpikbloxLuau LANGUAGES C CXX)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
include(FetchContent)
set(LUAU_BUILD_CLI OFF CACHE BOOL "" FORCE)
set(LUAU_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LUAU_BUILD_WEB OFF CACHE BOOL "" FORCE)
FetchContent_Declare(luau
  URL https://codeload.github.com/luau-lang/luau/tar.gz/12a6ba75883272c79b66b59815efef4c574196f6
  URL_HASH SHA256=6c4e0b80c6b81c96ef61e666ad0a282235dbe5974a109ef9c5c5dead5929693a
)
FetchContent_MakeAvailable(luau)
target_compile_definitions(Luau.VM PRIVATE LUA_USE_LONGJMP=1)
add_library(EpikbloxLuau SHARED vm.cpp)
target_compile_features(EpikbloxLuau PRIVATE cxx_std_17)
target_link_libraries(EpikbloxLuau PRIVATE Luau.VM Luau.Compiler)
