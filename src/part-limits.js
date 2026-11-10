export const MAX_PARTS = 100000;
export const PART_LIMIT_ERROR = 'This game exceeds the maximum of 100,000 parts.';
export const MAX_AUXILIARY_OBJECTS = 100000;
export const CLASSIC_PART_CLASSES = new Set(['Part','SpawnLocation','Seat','FlagStand']);

export function classicObjectCounter() {
  const eligibleParents = new Set();
  let parts = 0, other = 0;
  return item => {
    const cls = item?.class;
    if (CLASSIC_PART_CLASSES.has(cls)) {
      if (++parts > MAX_PARTS) throw Error(PART_LIMIT_ERROR);
      eligibleParents.add(item.id);
      return;
    }
    if (cls === 'StringValue' && eligibleParents.has(item.parent) && Array.isArray(item.properties)) {
      const name = item.properties.find(p => Array.isArray(p) && p[0] === 'string' && p[1] === 'Name');
      const id = item.properties.find(p => Array.isArray(p) && p[0] === 'string' && p[1] === 'Value');
      if (name?.[2] === '__EpikbloxPlaceObjectId' && typeof id?.[2] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id[2])) {
        eligibleParents.delete(item.parent);
        return;
      }
    }
    if (++other > MAX_AUXILIARY_OBJECTS) throw Error('The game exceeds the maximum of 100,000 non-part objects.');
    if (cls === 'Model' || cls === 'Folder') eligibleParents.add(item.id);
  };
}
