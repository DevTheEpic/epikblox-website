import fs from 'node:fs/promises';import {buildAnimations93} from './animations93.mjs';
const bytes=buildAnimations93(await fs.readFile('reference/animations91/r15-before.glb'));await fs.writeFile('dist/assets/avatar/r15/Avatar-R15.glb',bytes);console.log('R15',bytes.length);
