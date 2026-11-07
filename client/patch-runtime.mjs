import {parse} from 'acorn';

const REPLACEMENTS = [
  ['attachMovementInput', ['onTextFocus', 'focusin']],
  ['createGameRenderLoop', ['setAnimationLoop', 'maxFPS']],
  ['attachCameraZoom', ['wheel', 'lostpointercapture', 'Math.exp']],
  ['attachArrowCamera', ['requestAnimationFrame', 'ArrowLeft', 'minPhi']]
];

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const child of value) walk(child, visit);
    else if (value && typeof value === 'object') walk(value, visit);
  }
}

export function patchRuntime(source) {
  if (source.includes('import * as __clientRuntime from "/runtime/index.js";')) return source;
  const ast = parse(source, {ecmaVersion: 'latest', sourceType: 'module'});
  const edits = [];
  for (const [replacement, markers] of REPLACEMENTS) {
    const candidates = ast.body.filter(node => node.type === 'FunctionDeclaration' &&
      markers.every(marker => source.slice(node.start, node.end).includes(marker)));
    if (candidates.length !== 1) throw new Error('Client runtime boundary changed: ' + replacement);
    const node = candidates[0];
    if (replacement === 'createGameRenderLoop') {
      const first = node.params[0].name;
      const pattern = node.params[1].left;
      if (pattern?.type !== 'ObjectPattern') throw new Error('Frame options changed.');
      const options = pattern.properties.map(property => {
        const binding = property.value.type === 'AssignmentPattern' ? property.value.left : property.value;
        if (binding.type !== 'Identifier') throw new Error('Frame option changed.');
        return property.key.name + ':' + binding.name;
      }).join(',');
      edits.push({start: node.body.start, end: node.body.end,
        text: '{return __clientRuntime.createGameRenderLoop(' + first + ',{' + options + '})}'});
    } else {
      edits.push({start: node.start, end: node.end,
        text: 'function ' + node.id.name + '(...args){return __clientRuntime.' + replacement + '(...args)}'});
    }
  }

  const drag = ast.body.filter(node => node.type === 'ImportDeclaration' && /\/right-drag100\.js(?:\?|$)/.test(node.source.value));
  if (drag.length === 1) {
    edits.push({start: drag[0].source.start, end: drag[0].source.end, text: '"/runtime/right-drag.js"'});
  } else if (!drag.length) {
    const candidates = ast.body.filter(node => node.type === 'FunctionDeclaration' &&
      ['lookScale', 'onHold', 'onRelease', 'pointerlockchange'].every(marker => source.slice(node.start, node.end).includes(marker)));
    if (candidates.length !== 1) throw new Error('Client drag boundary changed.');
    const node = candidates[0];
    edits.push({start: node.start, end: node.end,
      text: 'function ' + node.id.name + '(...args){return __clientRuntime.attachRightDrag100(...args)}'});
  } else throw new Error('Client drag import changed.');

  const frames = [];
  walk(ast, node => {
    if (node.type === 'FunctionDeclaration' && !node.async &&
        ['bufferedAmount', '.samples', 'lookYaw'].every(marker => source.slice(node.start, node.end).includes(marker))) frames.push(node);
  });
  if (frames.length !== 1) throw new Error('Client simulation frame changed.');
  const frame = frames[0], delta = frame.body.body[0]?.declarations?.[0];
  if (frame.params.length !== 1 || !delta?.init || !source.slice(delta.init.start, delta.init.end).includes('Math.min'))
    throw new Error('Client simulation delta changed.');
  edits.push({start: frame.params[0].end, end: frame.params[0].end, text: ',__frameDelta'});
  edits.push({start: delta.init.start, end: delta.init.end,
    text: '(Number.isFinite(__frameDelta)?__frameDelta:' + source.slice(delta.init.start, delta.init.end) + ')'});

  let cleanup = 0;
  for (const entry of ast.body.filter(node => node.type === 'FunctionDeclaration' && node.async)) {
    const canvases = [];
    walk(entry.body, node => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' &&
          node.init?.type === 'MemberExpression' && node.init.property.name === 'domElement' &&
          node.init.object.type === 'Identifier') canvases.push({canvas: node.id.name, renderer: node.init.object.name});
    });
    for (const {canvas, renderer} of canvases) {
      walk(entry.body, node => {
        if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' &&
            node.callee.object.name === renderer && node.callee.property.name === 'dispose' && !node.arguments.length) {
          edits.push({start: node.start, end: node.end,
            text: '(__clientRuntime.releaseRuntime(' + canvas + '),' + source.slice(node.start, node.end) + ')'});
          cleanup++;
        }
      });
    }
  }
  if (cleanup !== 1) throw new Error('Client renderer cleanup changed.');
  edits.sort((a, b) => b.start - a.start);
  for (const edit of edits) source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  return 'import * as __clientRuntime from "/runtime/index.js";\n' + source;
}
