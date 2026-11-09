// Public build compatibility for Studio, the Windows app and the game server.
export const UPDATE_ID = '0.5.1';
export const STUDIO_UPDATE_PATH = '/api/studio/update';

export function studioUpdate(request, role, appUpdateId) {
  const url = new URL(request.url);
  const nonce = url.searchParams.get('nonce');
  const json = (value, status) => Response.json(value, {status, headers: {'Cache-Control':'no-store'}});
  if (request.method !== 'GET') return json({error:'Method not allowed'},405);
  if (!/^[a-f0-9]{32}$/.test(nonce || '')) return json({error:'Invalid challenge'},400);
  const compatible = url.searchParams.get('updateId') === UPDATE_ID &&
    (role !== 'website' || appUpdateId === UPDATE_ID);
  return json({role,nonce,updateId:UPDATE_ID,...(role === 'website' ? {appUpdateId} : {}),compatible},compatible ? 200 : 409);
}
