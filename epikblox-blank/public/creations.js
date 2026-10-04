const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const CREATION_ID_PATTERN = ID.source;
export const CREATION_KINDS = Object.freeze(['accessory', 'tshirt', 'shirt', 'pants']);
export const CLOTHING_KINDS = Object.freeze(['tshirt', 'shirt', 'pants']);
export const ATTACH_MODES = Object.freeze(['head', 'body']);
export const MAX_EQUIPPED_ACCESSORIES = 8;
export const isCreationId = value => typeof value === 'string' && ID.test(value);
export const creationImageUrl = id => '/api/catalog/creations/' + id + '/image';
export const creationModelUrl = id => '/api/catalog/creations/' + id + '/model';
export const creationInfoUrl = id => '/api/catalog/creations/' + id;
export const creationIdsOf = (ids, max = 16) => [...new Set((Array.isArray(ids) ? ids : []).filter(isCreationId))].slice(0, max);

const infos = new Map();

export function loadCreationInfo(id) {
  if (!isCreationId(id)) return Promise.resolve(null);
  if (!infos.has(id)) {
    infos.set(id, fetch(creationInfoUrl(id))
      .then(response => response.ok ? response.json() : null)
      .catch(() => null)
      .then(info => {
        if (!info) infos.delete(id);
        return info;
      }));
  }
  return infos.get(id);
}

export async function loadCreationInfos(ids) {
  return (await Promise.all(creationIdsOf(ids).map(loadCreationInfo))).filter(Boolean);
}
