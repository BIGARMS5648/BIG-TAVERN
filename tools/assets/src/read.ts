import type { Document } from '@gltf-transform/core';

/**
 * Keeps only the default scene (the first one if none is marked) and drops every camera and
 * punctual light. Returns a description of what changed.
 */
export function dropExtraScenes(doc: Document): string {
  const root = doc.getRoot();
  const scenes = root.listScenes();
  const keep = root.getDefaultScene() ?? scenes[0];
  if (!keep) throw new Error('source has no scene');
  let droppedScenes = 0;
  for (const s of scenes) {
    if (s !== keep) {
      s.dispose();
      droppedScenes++;
    }
  }
  root.setDefaultScene(keep);
  const cameras = root.listCameras();
  cameras.forEach((c) => c.dispose());
  let lights = 0;
  for (const ext of root.listExtensionsUsed()) {
    if (ext.extensionName === 'KHR_lights_punctual') {
      lights = (ext as unknown as { listProperties(): { dispose(): void }[] }).listProperties().length;
      ext.dispose();
    }
  }
  return `read: kept the default scene; dropped ${droppedScenes} other scene(s), ${cameras.length} camera(s), ${lights} light(s)`;
}
