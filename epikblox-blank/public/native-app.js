// Platform presentation/routing only. This marker is not account authorization
// or proof of a trusted device; server-side permissions still apply.
export function nativeAppPlatform(userAgent = '') {
  const match = /(?:^|\s)EpikbloxApp\/(Desktop|Android)\/[0-9][A-Za-z0-9.+_-]*(?=\s|$)/.exec(String(userAgent));
  return match ? match[1].toLowerCase() : null;
}

export function inNativeApp() {
  return nativeAppPlatform(globalThis.navigator?.userAgent) !== null;
}
