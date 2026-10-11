# EpikBlox for Android

Two independent APKs for Android 9 or newer, with Android System WebView 111+
and a device supporting WebGL 2. They can be installed together. Neither APK
includes native libraries, so the same download supports ARM and x86 devices.

- **Online:** loads the live EpikBlox website. Existing accounts, moderation,
  multiplayer, ratings, and player counts remain managed by the server.
- **Offline:** bundles all six current maps, assets, physics, tools, and the
  JavaScript game behavior adapters. Single-player only. No account, chat,
  multiplayer, or persistent progress. The manifest has no Internet permission.

The native shell uses hardware-accelerated WebView, restricts in-app navigation
to the app's origin, disables file/content access and mixed content, and exposes
no JavaScript bridge. Local assets are served over an intercepted HTTPS origin.
The offline asset handler responds to every request locally and never falls
through to the network. Both versions keep the screen on and use landscape
orientation during gameplay. Changing orientation does not recreate the game.

## Build

Requires Java 17, Python 3, Node.js, Android SDK platform 35 and build-tools 35.
Install root project dependencies and run `npm install` in this directory.

1. Run `npm run prepare:offline` here.
2. Set `EPIK_ANDROID_BUILD_TOOLS` to the SDK build-tools directory.
3. Set `EPIK_ANDROID_JAR` to platform 35's `android.jar`.
4. Set `EPIK_SIGNING_KEY` to a private PKCS#8 DER key, and `EPIK_SIGNING_CERT`
   to its X.509 certificate. Keep the same key for later updates. Never commit it.
5. Optionally set `EPIK_APK_OUTPUT` to the output folder.
6. Run `npm run build`. It compiles, aligns, signs, and verifies both APKs.

`EPIK_WEB_DEPS` can point at an existing `node_modules` directory containing
the exact versions listed in this directory's package.json.

The build scripts produce sideloadable APKs. Device installation, WebView GPU
rendering, touchscreen input, background/resume, and live account flows still
need a check on a physical Android device before describing a build as tested
on that device.

Android references: [local WebView content](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content),
[APK signing](https://developer.android.com/tools/apksigner), and
[alignment](https://developer.android.com/tools/zipalign).

### Published online edition

The download page now serves `Epikblox.apk`, online edition versionCode 2. To
build only that edition use `EPIK_ANDROID_EDITIONS=online npm run build`; the
original signing key and certificate are required as above. Its label is
Epikblox, and Build as well as Play uses landscape orientation. The native
shell loads the live website, so mobile page fixes and fonts update immediately.
APK signature/alignment and compilation are verified during the build; this
session did not have a physical Android device for an installation test.
