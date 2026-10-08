// Public earned badges only; account credentials and email addresses stay private.
export function accountBadges(user) {
  const badges=[];
  if(user?.data?.isAlphaUser===true)badges.push({id:'alpha-tester',name:'Alpha Tester',image:'/assets/badges/classic/veteran.png',description:'Helped test EpikBlox during alpha.'});
  if(user?.emailVerifiedAt)badges.push({id:'email-verified',name:'Email Verified',image:'/assets/badges/email-verified.webp',description:'Verified an email address for this account.'});
  return badges;
}
