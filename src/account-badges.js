import {ensureDatabaseSetup} from './database-setup.js';

export async function ensureBetaBadges(database){
 await ensureDatabaseSetup(database,'beta-testers-v1',async()=>{
  const migrations=database.collection('accountMigrations');
  if(await migrations.findOne({_id:'beta-testers-v1'}))return;
  const awarded=await database.collection('users').updateMany({'data.isBetaUser':{$ne:true}},{$set:{'data.isBetaUser':true}});
  await migrations.updateOne({_id:'beta-testers-v1'},{$set:{completedAt:new Date(),awarded:awarded.modifiedCount??awarded.matchedCount}},{upsert:true});
  console.info('Beta Tester badges awarded:',awarded.modifiedCount??awarded.matchedCount);
 });
}

// Public earned badges only; account credentials and email addresses stay private.
export function accountBadges(user) {
  const badges=[];
  if(user?.data?.isAlphaUser===true)badges.push({id:'alpha-tester',name:'Alpha Tester',image:'/assets/badges/classic/veteran.png',description:'Helped test EpikBlox during alpha.'});
  if(user?.data?.isBetaUser===true)badges.push({id:'beta-tester',name:'Beta Tester',image:'/assets/badges/beta-tester.svg',description:'Helped test EpikBlox during beta.'});
  if(user?.emailVerifiedAt)badges.push({id:'email-verified',name:'Email Verified',image:'/assets/badges/email-verified.webp',description:'Verified an email address for this account.'});
  return badges;
}
