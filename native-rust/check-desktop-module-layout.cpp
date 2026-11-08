// Private fixture entry point: same Win32 marker/occlusion checks, plus loader provenance.
#define main component_checks
#include "check-desktop-capture.cpp"
#undef main
int main() {
    int result=component_checks();
    for(const wchar_t *name:{L"dxgi.dll",L"d3d11.dll",L"d3d12.dll",L"opengl32.dll",L"libgallium_wgl.dll",L"dwmapi.dll"}){
        wchar_t path[1024]={};
        HMODULE mod=GetModuleHandleW(name);
        if(mod)GetModuleFileNameW(mod,path,1024);
        std::printf("module=%ls loaded=%d path=%ls\n",name,mod!=nullptr,path);
    }
    return result;
}
