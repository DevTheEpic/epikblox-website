export const POLICY_VERSION = '2026-10-12';
export const DISCORD_CALLBACK = 'https://epikblox-website.justusguy421.workers.dev/api/account/discord/callback';

// Activation is explicit. Once enabled, a provider/configuration outage must
// never silently bypass the requirement for previously unlinked accounts.
export const discordRequired = env => env.DISCORD_REQUIRED === 'true';
export const discordConfigured = env => /^\d{17,22}$/.test(env.DISCORD_CLIENT_ID || '') && typeof env.DISCORD_CLIENT_SECRET === 'string' && env.DISCORD_CLIENT_SECRET.length >= 16;
export const acceptedPolicy = user => user?.policyAcceptance?.version === POLICY_VERSION;
export function communityStatus(user, env) {
  const linked = Boolean(user?.discord?.id);
  return {
    version: POLICY_VERSION, accepted: acceptedPolicy(user),
    acceptedAt: user?.policyAcceptance?.acceptedAt || null,
    termsUrl: '/terms', privacyUrl: '/privacy',
    discordRequired: discordRequired(env), discordAvailable: discordConfigured(env),
    discordLinked: linked, suspended: discordRequired(env) && !linked
  };
}
export function agreementRestriction(user) {
  if (!user || acceptedPolicy(user)) return null;
  return {code:'POLICY_AGREEMENT_REQUIRED', error:'Please review and agree to the updated Terms of Service before continuing.', accountUrl:'/account', termsUrl:'/terms', privacyUrl:'/privacy'};
}
export function communityRestriction(user, env) {
  const agreement = agreementRestriction(user);
  if (agreement || !user) return agreement;
  if (discordRequired(env) && !user.discord?.id) return {code:'DISCORD_REQUIRED', error:'Link your Discord account in Settings to play games.', accountUrl:'/account#discord-settings'};
  return null;
}
export const restrictionResponse = restriction => Response.json(restriction, {status:403, headers:{'Cache-Control':'no-store'}});

export async function handlePolicy(request, env, getUser, useDatabase) {
  const user = await getUser(request, env);
  if (!user) return Response.json({loggedIn:false}, {status:401, headers:{'Cache-Control':'no-store'}});
  const reply = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if (request.method === 'GET') return reply({loggedIn:true,...communityStatus(user,env)});
  if (request.method !== 'POST') return reply({error:'Use GET or POST.'},405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply({error:'Forbidden.'},403);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply({error:'Expected JSON.'},415);
  let input;
  try {
    // Bound reads even when Content-Length is absent.
    const reader=request.body?.getReader();let text='',bytes=0;
    if(!reader)throw Error();const decoder=new TextDecoder();
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>1024){await reader.cancel();throw Error();}text+=decoder.decode(value,{stream:true});}
    input=JSON.parse(text+decoder.decode());
  } catch { return reply({error:'Invalid request.'},400); }
  if (input?.version !== POLICY_VERSION || input.agree !== true || input.eligible !== true) return reply({error:'Review the current Terms and confirm the age requirements before agreeing.',version:POLICY_VERSION},409);
  return useDatabase(env,async db=>{
    const acceptedAt=new Date(),session=db.client.startSession();let saved=false;
    try{await session.withTransaction(async()=>{
      saved=false;
      const result=await db.collection('users').updateOne({_id:user._id},{$set:{policyAcceptance:{version:POLICY_VERSION,acceptedAt}}},{session});
      if(!result.matchedCount)return;
      await db.collection('policyAcceptances').updateOne({_id:String(user._id)+':'+POLICY_VERSION},{$setOnInsert:{userId:user._id,version:POLICY_VERSION,acceptedAt}},{session,upsert:true});
      saved=true;
    });}finally{await session.endSession();}
    return saved?reply({accepted:true,version:POLICY_VERSION}):reply({error:'Please log in again.'},401);
  });
}
