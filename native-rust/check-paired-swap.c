// Standalone contract check. On Windows this exercises Win32's real BOOL, HDC
// and error report on this process's own temporary double-buffered pixel format.
// Linux provides a deterministic stub to check error handling and attribution.
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#else
#define __declspec(x)
#define __cdecl
typedef void *HDC;
typedef int BOOL;
typedef unsigned long DWORD;
#define ERROR_SUCCESS 0
static unsigned stub_calls, stub_error_reads;
static BOOL SwapBuffers(HDC dc) { ++stub_calls; return dc != NULL; }
static DWORD GetLastError(void) { ++stub_error_reads; return 6; }
#endif
#include "c/wgl_swap_observation.inl"
#define CHECK(condition) do { if (!(condition)) { \
    fprintf(stderr, "Pair probe failed at line %d: %s\n", __LINE__, #condition); \
    return 1; } } while (0)

int main(void) {
    uintptr_t actual = 0;
    int accepted = -1;
    unsigned long error = ~0UL;
#ifdef _WIN32
    const char *name = "EpikBloxWglSwapResultCheck";
    WNDCLASSA wc = {0};
    wc.style = CS_OWNDC;
    wc.lpfnWndProc = DefWindowProcA;
    wc.hInstance = GetModuleHandleA(NULL);
    wc.lpszClassName = name;
    CHECK(RegisterClassA(&wc));
    HWND window = CreateWindowA(name, name, WS_OVERLAPPEDWINDOW, 0, 0, 80, 80,
                                NULL, NULL, wc.hInstance, NULL);
    CHECK(window);
    HDC dc = GetDC(window);
    CHECK(dc);
    PIXELFORMATDESCRIPTOR requested = {0}, selected = {0};
    requested.nSize = sizeof(requested);
    requested.nVersion = 1;
    requested.dwFlags = PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER;
    requested.iPixelType = PFD_TYPE_RGBA;
    requested.cColorBits = 24;
    requested.iLayerType = PFD_MAIN_PLANE;
    int index = ChoosePixelFormat(dc, &requested);
    CHECK(index > 0 && DescribePixelFormat(dc,index,sizeof(selected),&selected));
    CHECK(selected.dwFlags & PFD_DOUBLEBUFFER);
    CHECK(SetPixelFormat(dc, index, &selected));
    HGLRC gl = wglCreateContext(dc);
    CHECK(gl && wglMakeCurrent(dc, gl));
#else
    HDC dc = (HDC)(uintptr_t)1;
#endif
    CHECK(EpikDiagnosticTakeWglSwap(&actual, &accepted, &error) == 0);
    EpikDiagnosticArmWglSwap();
    CHECK(EpikDiagnosticTakeWglSwap(&actual, &accepted, &error) == 0);
    EpikDiagnosticArmWglSwap();
    epikSwapAndObserve(dc);
    CHECK(EpikDiagnosticTakeWglSwap(&actual, &accepted, &error) == 1);
    CHECK(actual == (uintptr_t)dc && accepted == 1 && error == 0);
    CHECK(EpikDiagnosticTakeWglSwap(&actual, &accepted, &error) == 0);
    EpikDiagnosticArmWglSwap();
    epikSwapAndObserve(NULL);
    CHECK(EpikDiagnosticTakeWglSwap(&actual, &accepted, &error) == 1);
    CHECK(!actual && !accepted);
    printf("SwapBuffers succeeded on valid DC; rejected invalid DC (error=%lu).\n",error);
    EpikDiagnosticArmWglSwap();
    epikSwapAndObserve(dc);
    epikSwapAndObserve(dc);
    CHECK(EpikDiagnosticTakeWglSwap(&actual, &accepted, &error) == -1);
#ifdef _WIN32
    CHECK(wglMakeCurrent(NULL, NULL));
    CHECK(wglDeleteContext(gl));
    ReleaseDC(window, dc);
    DestroyWindow(window);
    UnregisterClassA(name, wc.hInstance);
#else
    CHECK(stub_calls == 4 && stub_error_reads == 1);
#endif
    return 0;
}
