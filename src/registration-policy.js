// One durable gate shared by website, portable clients and the final account
// insertion. Do not cache it in an isolate or use a client-provided flag.
export const REGISTRATION_ID='registration-v1';
export const SIGNUP_CLOSED_MESSAGE='Sorry! and error has occured. Please contact a staff member.';
export class SignupClosedError extends Error {
 constructor(){super(SIGNUP_CLOSED_MESSAGE);this.code='SIGNUPS_DISABLED';}
}
export async function ensureRegistrationPolicy(db){
 try {await db.collection('siteSettings').updateOne({_id:REGISTRATION_ID},
  {$setOnInsert:{enabled:true,revision:0,admissionRevision:0}},{upsert:true});}
 catch(error){if(error.code!==11000)throw error;}
}
export async function registrationPolicy(db){
 const row=await db.collection('siteSettings').findOne({_id:REGISTRATION_ID});
 return {enabled:row?row.enabled===true:true,revision:row?.revision??0,
  updatedAt:row?.updatedAt??null,updatedBy:row?.updatedBy??null};
}
export async function admitRegistration(db,session){
 // A write (not a snapshot read) conflicts with a simultaneous shutdown. Mongo
 // retries the transaction against the new setting before inserting a user.
 const admitted=await db.collection('siteSettings').findOneAndUpdate(
  {_id:REGISTRATION_ID,enabled:true},{$inc:{admissionRevision:1}},
  {session,returnDocument:'after'});
 if(!admitted)throw new SignupClosedError();
}
export const isSignupPath=path=>/^\/signup(?:\/|\/index\.html)?$/.test(path);
export function canonicalSignupPath(path){
 try{for(let n=0;n<3&&path.includes('%');n++)path=decodeURIComponent(path);}catch{return null;}
 path=path.replace(/\/{2,}/g,'/');
 const match=path.match(/^\/(new\/)?signup(?:\/|\/index\.html)?$/);
 // Keep the asset service's trailing slash/index convention. Removing it here
 // would loop between this guard and the asset service's canonical redirect.
 return match?path:null;
}
export function signupClosedResponse(request,{unavailable=false,portable=false}={}){
 const status=unavailable?503:403;
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow',...(unavailable?{'Retry-After':'5'}:{})};
 if(portable||request.headers.get('Accept')?.includes('application/json'))
  return Response.json({error:SIGNUP_CLOSED_MESSAGE,code:unavailable?'SIGNUP_UNAVAILABLE':'SIGNUPS_DISABLED'},{status,headers});
 headers['Content-Type']='text/html; charset=utf-8';
 headers['Content-Security-Policy']="default-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sorry! - EpikBlox</title><link rel="icon" href="/Epic.ico"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/moderation.css"></head><body><main><h1>Sorry!</h1><p role="alert">'+SIGNUP_CLOSED_MESSAGE+'</p><p><a href="/new/login">Log in to an existing account</a></p></main></body></html>';
 return new Response(request.method==='HEAD'?null:html,{status,headers});
}
