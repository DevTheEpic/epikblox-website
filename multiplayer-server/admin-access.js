const ADMIN_NAMES=Object.freeze(['gnarpy','bustus','bob','vizarrd','kodi','brick','bigmanjones','cleetus','kaynem12']);
const ACCOUNT_NAME=/^[A-Za-z0-9_]{3,20}$/;

export const isAdminName=name=>typeof name==='string'&&ACCOUNT_NAME.test(name)&&ADMIN_NAMES.includes(name.toLowerCase());
