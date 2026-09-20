# Join screen and rendering

The mid-2008 client archive at https://github.com/MaximumADHD/Roblox-2008-Client
contains native SetMessage/SetMessageBrickCount UI and the literal Bricks: and
Connectors: labels in Roblox.exe. The browser screen recreates that message/counter
presentation; it is not the native executable or original recovered UI source.
The dark translucent panel is an adaptation, not claimed pixel-identical to a
dated screenshot. Counts are actual imported parts; native Roblox connectors
are not simulated, so the connector count is zero. There is no fabricated percent
or artificial minimum wait. Successful server welcome dismisses the screen after
reconciliation and a rendered frame. Failures retain recovery controls.

The archived client has variable display resolution settings, not a universal
fixed 2008 resolution. Rendering now starts at 100% of the browser viewport with
up to 2x device-pixel support. Sustained low frame rate can reduce scale to 80%;
it recovers to full scale after sustained fast frames.

Avatar artwork uses the original body's triangles and rest-pose coordinates in
its material shader. There are no separate face/logo/stud meshes or polygon offsets.
Body colors, skinning, existing shader patches and selectable materials remain.
