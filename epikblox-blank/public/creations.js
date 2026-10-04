const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const CREATION_ID_PATTERN = ID.source;
export const isCreationId = value => typeof value === 'string' && ID.test(value);
export const creationImageUrl = id => '/api/catalog/creations/' + id + '/image';
export const shirtIdOf = ids => (Array.isArray(ids) ? ids : []).find(isCreationId) || null;
