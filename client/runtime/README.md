# Client runtime

The installed game and editor use these modules for input, camera control,
frame pacing and resource ownership. `desktop/build-engine.mjs` replaces the
corresponding snapshot functions and installs `/runtime` into the engine pack.
The parser checks each boundary and fails the build if the snapshot changes.

Mouse motion uses radians per pixel, independent of window height. Only the
mousemove stream turns the camera. RMB chords, denied pointer lock, first
person, wheel zoom and touch pinch share the same camera math. Arrow input runs
before the game frame, without its own animation loop. Focus loss and text entry
release input. Disposing the renderer releases every runtime-owned listener.

Frames carry timing error across refresh intervals, bound large gaps to 100 ms,
and pause the simulation clock when hidden. Epikblox's fixed-step physics,
authoritative multiplayer protocol, maps, R6 avatars, tools and UI are retained.

The frame clock adapts [Rook's implementation](https://github.com/AsyncFinn/rook/blob/5783d34c9ff039bdc67f2e2d757e9dfa09695399/apps/rook-player/src/app/frame_clock.rs).
Input ownership and frame ordering follow the source files recorded in
`reference/rook/source.json`. The engine still uses WebGL, JavaScript and
WebAssembly in WebView2; this is not a port of Rook's Rust renderer or its Luau
runtime. Rook's license and notice are bundled with the installed client.
