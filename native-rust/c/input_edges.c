#include "input_edges.h"
#include <stdbool.h>
#include <string.h>

// Our native desktop backend is GLFW. Chain raylib's handlers so it still owns
// held state, text/IME, repeats, gestures, focus and automation playback.
typedef struct GLFWwindow GLFWwindow;
typedef void (*MouseCallback)(GLFWwindow *, int, int, int);
typedef void (*KeyCallback)(GLFWwindow *, int, int, int, int);
typedef void (*FocusCallback)(GLFWwindow *, int);
extern GLFWwindow *glfwGetCurrentContext(void);
extern MouseCallback glfwSetMouseButtonCallback(GLFWwindow *, MouseCallback);
extern KeyCallback glfwSetKeyCallback(GLFWwindow *, KeyCallback);
extern FocusCallback glfwSetWindowFocusCallback(GLFWwindow *, FocusCallback);

enum { EDGE_CAPACITY = 32, KEY_COUNT = KEY_KB_MENU + 1, GLFW_PRESS_ACTION = 1 };
typedef struct { int button, mods; Vector2 position; } Click;
typedef struct { int key, mods; } KeyPress;
static GLFWwindow *window;
static MouseCallback prior_mouse;
static KeyCallback prior_key;
static FocusCallback prior_focus;
static Click pending_clicks[EDGE_CAPACITY], frame_click;
static KeyPress pending_keys[EDGE_CAPACITY];
static unsigned click_count, key_count;
static bool has_click, frame_focused;
static unsigned char pressed[KEY_COUNT], key_modifiers[KEY_COUNT];

static int held_modifiers(void) {
    int mods = 0;
    if (IsKeyDown(KEY_LEFT_SHIFT) || IsKeyDown(KEY_RIGHT_SHIFT)) mods |= EP_MOD_SHIFT;
    if (IsKeyDown(KEY_LEFT_CONTROL) || IsKeyDown(KEY_RIGHT_CONTROL)) mods |= EP_MOD_CONTROL;
    if (IsKeyDown(KEY_LEFT_ALT) || IsKeyDown(KEY_RIGHT_ALT)) mods |= EP_MOD_ALT;
    if (IsKeyDown(KEY_LEFT_SUPER) || IsKeyDown(KEY_RIGHT_SUPER)) mods |= EP_MOD_SUPER;
    return mods;
}
static void mouse_event(GLFWwindow *w, int button, int action, int mods) {
    if (prior_mouse) prior_mouse(w, button, action, mods);
    if (action != GLFW_PRESS_ACTION ||
        (button != MOUSE_BUTTON_LEFT && button != MOUSE_BUTTON_RIGHT)) return;
    if (click_count < EDGE_CAPACITY) {
        pending_clicks[click_count++] = (Click){button, mods, GetMousePosition()};
    }
}
static void key_event(GLFWwindow *w, int key, int scan, int action, int mods) {
    if (prior_key) prior_key(w, key, scan, action, mods);
    if (action == GLFW_PRESS_ACTION && key > 0 && key < KEY_COUNT && key_count < EDGE_CAPACITY) {
        pending_keys[key_count++] = (KeyPress){key, mods};
    }
}
void ep_input_edges_clear(void) {
    frame_focused = false;
    click_count = key_count = 0;
    has_click = false;
    memset(pressed, 0, sizeof(pressed));
}
static void focus_event(GLFWwindow *w, int focused) {
    if (prior_focus) prior_focus(w, focused);
    if (!focused) { ep_input_edges_clear(); frame_focused = false; }
}
void ep_input_edges_close(void) {
    if (window) {
        glfwSetMouseButtonCallback(window, prior_mouse);
        glfwSetKeyCallback(window, prior_key);
        glfwSetWindowFocusCallback(window, prior_focus);
        window = NULL;
    }
    ep_input_edges_clear();
    frame_focused = false;
}
void ep_input_edges_init(void) {
    ep_input_edges_close();
    window = glfwGetCurrentContext();
    if (window) {
        prior_mouse = glfwSetMouseButtonCallback(window, mouse_event);
        prior_key = glfwSetKeyCallback(window, key_event);
        prior_focus = glfwSetWindowFocusCallback(window, focus_event);
    }
}

void ep_input_edges_poll(int focused) {
    frame_focused = focused != 0;
    if (!frame_focused) { ep_input_edges_clear(); return; }

    // All widgets and gameplay inspect the same immutable press sample until
    // the next frame. Never overwrite a down position with the later release.
    has_click = click_count != 0;
    if (has_click) {
        frame_click = pending_clicks[0];
        --click_count;
        memmove(pending_clicks, pending_clicks + 1, click_count * sizeof(Click));
    }
    memset(pressed, 0, sizeof(pressed));
    unsigned remaining = 0;
    for (unsigned i = 0; i < key_count; ++i) {
        KeyPress event = pending_keys[i];
        if (pressed[event.key]) pending_keys[remaining++] = event;
        else {
            pressed[event.key] = 1;
            key_modifiers[event.key] = (unsigned char)event.mods;
        }
    }
    key_count = remaining;
}

int ep_mouse_pressed(int button) {
    if (window && !frame_focused) return 0;
    // PlayAutomationEvent writes raylib state directly without a GLFW callback.
    if (has_click) return frame_click.button == button;
    return IsMouseButtonPressed(button);
}
Vector2 ep_pointer_position(void) {
    return has_click ? frame_click.position : GetMousePosition();
}
int ep_mouse_mods(int button) {
    return has_click && frame_click.button == button ? frame_click.mods : held_modifiers();
}
int ep_key_pressed(int key) {
    if (window && !frame_focused) return 0;
    if (key < 0 || key >= KEY_COUNT) return 0;
    return pressed[key] || IsKeyPressed(key);
}
int ep_key_mods(int key) {
    if (key >= 0 && key < KEY_COUNT && pressed[key]) return key_modifiers[key];
    return held_modifiers();
}
