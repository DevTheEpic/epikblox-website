const REXCKER_NAME='rexcker';
const ACCOUNT_NAME=/^[A-Za-z0-9_]{3,20}$/;

export const isRexckerName=name=>typeof name==='string'&&ACCOUNT_NAME.test(name)&&name.toLowerCase()===REXCKER_NAME;
