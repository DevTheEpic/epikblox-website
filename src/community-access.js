import {nativeAppPlatform} from '../epikblox-blank/public/native-app.js';

export function communityAppClient(request, env = {}) {
  // The older portable web relay remains a browser client. A user-agent marker
  // chooses supported platform behavior; it never grants account/editor rights.
  return env.PORTABLE_CLIENT === true ? null : nativeAppPlatform(request.headers.get('User-Agent'));
}

export function communityAppRequired() {
  return Response.json({
    error: 'Player-made games require the EpikBlox app. You can still play official games on the website.',
    code: 'APP_REQUIRED',
    downloadURL: '/download'
  }, {status: 403, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
}
