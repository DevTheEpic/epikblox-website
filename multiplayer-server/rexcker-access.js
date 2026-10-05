const PANEL_NAMES=Object.freeze(['rexcker','crash_bot_11']);
const ACCOUNT_NAME=/^[A-Za-z0-9_]{3,20}$/;

export const isRexckerName=name=>typeof name==='string'&&ACCOUNT_NAME.test(name)&&PANEL_NAMES.includes(name.toLowerCase());
