const ADMIN_NAMES=Object.freeze(['gnarpy','bustus','bob','classicisbetter','vizarrd','kodi','BRICK','bigmanjones','blulagamer','cleetus','BluLaGamer']);
const ACCOUNT_NAME=/^[A-Za-z0-9_]{3,20}$/;

export const isAdminName=name=>typeof name==='string'&&ACCOUNT_NAME.test(name)&&ADMIN_NAMES.includes(name.toLowerCase());
