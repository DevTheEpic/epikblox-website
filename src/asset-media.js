import { Buffer } from 'node:buffer';
import { verifyAssetPng } from './classic-png.js';

export class AssetError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const formats = {
  png: {type: 'image', mediaType: 'image/png', limit: 512 * 1024, accepted: ['image/png']},
  wav: {type: 'sound', mediaType: 'audio/wav', limit: 5 * 1024 * 1024, accepted: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave']},
  mesh: {type: 'mesh', mediaType: 'application/vnd.epikblox.mesh', limit: 1024 * 1024, accepted: ['application/vnd.epikblox.mesh', 'model/mesh', 'text/plain']}
};

export const MAX_FILE_BYTES = formats.wav.limit;

function inspectWave(bytes) {
  const fail = message => { throw new AssetError('Invalid WAV. ' + message); };
  const text = (start, end) => bytes.toString('latin1', start, end);
  if (bytes.length < 44 || text(0, 4) !== 'RIFF' || text(8, 12) !== 'WAVE' ||
      bytes.readUInt32LE(4) !== bytes.length - 8) fail('Expected a complete RIFF/WAVE file.');
  let format, dataLength;
  let count = 0;
  for (let offset = 12; offset < bytes.length;) {
    if (++count > 512 || offset + 8 > bytes.length) fail('Invalid or excessive chunk headers.');
    const kind = text(offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > bytes.length) fail('Truncated ' + kind.replace(/[^a-z0-9 ]/gi, '?') + ' chunk.');
    if (kind === 'fmt ') {
      if (format || !(size === 16 || (size === 18 && bytes.readUInt16LE(start + 16) === 0)) ||
          bytes.readUInt16LE(start) !== 1) fail('Use uncompressed integer PCM audio.');
      const channels = bytes.readUInt16LE(start + 2);
      const sampleRate = bytes.readUInt32LE(start + 4);
      const byteRate = bytes.readUInt32LE(start + 8);
      const blockAlign = bytes.readUInt16LE(start + 12);
      const bitsPerSample = bytes.readUInt16LE(start + 14);
      if (![1, 2].includes(channels) || ![8, 16].includes(bitsPerSample) ||
          sampleRate < 8000 || sampleRate > 96000) fail('Use mono or stereo, 8- or 16-bit PCM at 8–96 kHz.');
      if (blockAlign !== channels * bitsPerSample / 8 || byteRate !== sampleRate * blockAlign)
        fail('The sample format and data rates disagree.');
      format = {channels, sampleRate, bitsPerSample, blockAlign, byteRate};
    } else if (kind === 'data') {
      if (!format || dataLength !== undefined || !size || size % format.blockAlign)
        fail('Expected one complete sample buffer following the format header.');
      dataLength = size;
    }
    offset = next;
  }
  if (!format || !dataLength) fail('Missing audio samples or format header.');
  const duration = dataLength / format.byteRate;
  if (duration > 120) throw new AssetError('WAV sounds must be 120 seconds or shorter.', 413);
  return {duration, channels: format.channels, sampleRate: format.sampleRate, bitsPerSample: format.bitsPerSample};
}

function inspectMesh(bytes) {
  if (bytes.some(value => value !== 9 && value !== 10 && value !== 13 && (value < 32 || value > 126)))
    throw new AssetError('The mesh must be classic version 1.00 ASCII text.');
  const text = bytes.toString('ascii');
  const header = /^version 1\.00\r?\n[ \t\r\n]*(\d{1,5})(?=[\s[])/.exec(text);
  if (!header) throw new AssetError('Expected a version 1.00 mesh and a triangle count.');
  const triangles = Number(header[1]);
  if (!triangles || triangles > 4096) throw new AssetError('Meshes must contain 1 to 4,096 triangles.');
  const number = '([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)';
  const vector = '\\[\\s*' + number + ',\\s*' + number + ',\\s*' + number + '\\]';
  const vertex = new RegExp('\\s*' + vector.repeat(3), 'y');
  vertex.lastIndex = header[0].length;
  for (let index = 0; index < triangles * 3; index++) {
    const match = vertex.exec(text);
    if (!match) throw new AssetError('Invalid mesh vertex ' + (index + 1) + '. Expected position, normal and UV triples.');
    for (let component = 1; component <= 9; component++) {
      const value = Number(match[component]);
      if (match[component].length > 32 || !Number.isFinite(value) || Math.abs(value) > 100000)
        throw new AssetError('Mesh vertex ' + (index + 1) + ' has an invalid or out-of-range coordinate.');
    }
  }
  if (text.slice(vertex.lastIndex).trim()) throw new AssetError('Mesh data extends past the declared triangle count.');
  return {triangles};
}

export async function inspectAssetFile(input, filename, declaredType = '') {
  const extension = /\.([a-z0-9]+)$/i.exec(filename || '')?.[1].toLowerCase();
  const format = Object.hasOwn(formats, extension) ? formats[extension] : null;
  if (!format) throw new AssetError('Choose a PNG image, PCM WAV sound, or version 1.00 .mesh file.', 415);
  if (!input.byteLength || input.byteLength > format.limit) {
    throw new AssetError('A ' + extension.toUpperCase() + ' file must contain between 1 and ' + format.limit + ' bytes.', 413);
  }
  const claimed = declaredType.toLowerCase().split(';', 1)[0].trim();
  if (claimed && claimed !== 'application/octet-stream' && !format.accepted.includes(claimed))
    throw new AssetError('The declared file type does not match the .' + extension + ' extension.', 415);
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  let info;
  if (format.type === 'image') {
    try { info = await verifyAssetPng(bytes); }
    catch (error) { throw new AssetError(error.message); }
  } else if (format.type === 'sound') {
    info = inspectWave(bytes);
  } else {
    info = inspectMesh(bytes);
  }
  return {type: format.type, mediaType: format.mediaType, size: bytes.length, ...info};
}
