import previous from './worker-search125.js';
import {classicTempPages} from './temp-pages.js';
import {cleanRoutes130} from './site-routes130.js';
import {handleBundleDownload} from './bundle-download.js';
export {EpikApi} from './worker-search125.js';
const site=classicTempPages(cleanRoutes130(previous));
export default {...site,fetch(request,env,ctx){
 if(new URL(request.url).pathname==='/download/Epikblox.zip')return handleBundleDownload(request,env);
 return site.fetch(request,env,ctx);
}};
