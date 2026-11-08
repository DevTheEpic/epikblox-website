// The normal build has no probe exports. Only the paired diagnostic's GLFW
// copy exposes them; don't intercept imports in any module or process.
#include "observed_swap.h"
#include <windows.h>

typedef void (__cdecl *ArmSwap)(void);
typedef int (__cdecl *TakeSwap)(uintptr_t *, int *, unsigned long *);
static ArmSwap arm_swap;
static TakeSwap take_swap;
static int checked;

int ep_observe_next_swap(void) {
    if (!checked) {
        HMODULE app = GetModuleHandleW(NULL);
        arm_swap = (ArmSwap)GetProcAddress(app, "EpikDiagnosticArmWglSwap");
        take_swap = (TakeSwap)GetProcAddress(app, "EpikDiagnosticTakeWglSwap");
        checked = 1;
    }
    if (!arm_swap || !take_swap) return 0;
    arm_swap();
    return 1;
}

int ep_take_swap_result(uintptr_t *dc, int *accepted, unsigned long *error) {
    if (!take_swap || !dc || !accepted || !error) return 0;
    return take_swap(dc, accepted, error);
}
