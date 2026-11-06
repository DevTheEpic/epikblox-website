// Workers accepts precompiled Wasm modules. The bridge instantiates lazily,
// keeping its memory allocation off unrelated account and static-page requests.
import compiledCore from '../epikblox-blank/public/native/epik-core.wasm';
import {configureCppCore} from '../epikblox-blank/public/native-core.js';
import worker from './worker.js';
import webpDecoder from '@jsquash/webp/codec/dec/webp_dec.wasm';
import {configureAvatarWebP} from './avatar-pixels.js';
import {socialPresentation} from './social-presentation.js';
import {handleGameLighting} from './game-lighting.js';
import {handleAvatarView75} from './avatar-view75.js';
configureCppCore(compiledCore);
configureAvatarWebP(webpDecoder);
export {EpikApi} from './worker.js';
export default {...worker,async fetch(request,env,context){return await handleGameLighting(request,env)||await handleAvatarView75(request,env)||(new URL(request.url).pathname==='/api/gameplay-lab97'?worker.fetch(request,env,context):socialPresentation(request,await worker.fetch(request,env,context)));}};
