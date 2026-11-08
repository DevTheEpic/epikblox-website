import {compilePlaceScripts} from '../src/place-scripts.js';

// Each instance owns its membership and physics deltas. No closures or game
// credentials are exposed to authors, and event cost is bounded at publication.
export function createRoomScripts(scripts, physics) {
  const program = compilePlaceScripts(scripts, physics.map.parts);
  const indices = new Map(physics.map.parts.map((part, index) => [part.id, index]));
  const connected = new Set();
  function fire(event) {
    for (const instruction of program.server) {
      if (instruction.event === event && (instruction.count === null || instruction.count === connected.size))
        physics.parts.paint(indices.get(instruction.target), instruction.color);
    }
  }
  return {
    clientScripts: program.client,
    joined(id) {
      if (connected.has(id)) return;
      connected.add(id);
      fire('PlayerAdded');
    },
    left(id) {
      if (connected.delete(id)) fire('PlayerRemoving');
    }
  };
}
