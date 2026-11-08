// EpikBlox paired-frame diagnostic addition to GLFW's WGL backend.
// Called once in place of the backend's original SwapBuffers(dc).
#include <stdint.h>
#if defined(_MSC_VER)
#define EPIK_SWAP_TLS __declspec(thread)
#else
#define EPIK_SWAP_TLS __thread
#endif

static EPIK_SWAP_TLS struct {
    int armed;
    unsigned count;
    HDC dc;
    BOOL accepted;
    DWORD error;
} epikSwapSample;

__declspec(dllexport) void __cdecl EpikDiagnosticArmWglSwap(void) {
    epikSwapSample.count = 0;
    epikSwapSample.armed = 1;
}

__declspec(dllexport) int __cdecl EpikDiagnosticTakeWglSwap(
    uintptr_t *dc, int *accepted, unsigned long *error) {
    if (!epikSwapSample.armed) return 0;
    epikSwapSample.armed = 0;
    if (!epikSwapSample.count) return 0;
    if (epikSwapSample.count != 1) return -1;
    *dc = (uintptr_t)epikSwapSample.dc;
    *accepted = !!epikSwapSample.accepted;
    *error = epikSwapSample.error;
    return 1;
}

static void epikSwapAndObserve(HDC dc) {
    BOOL accepted = SwapBuffers(dc);
    // GetLastError has meaning only after an unsuccessful SwapBuffers call.
    DWORD error = accepted ? ERROR_SUCCESS : GetLastError();
    if (!epikSwapSample.armed) return;
    if (epikSwapSample.count < 2) ++epikSwapSample.count;
    epikSwapSample.dc = dc;
    epikSwapSample.accepted = accepted;
    epikSwapSample.error = error;
}
