import type { Document, Node } from '@gltf-transform/core';

/**
 * Removes nodes (with their children) whose name contains a pattern and primitives whose
 * material name contains a pattern. Matching is case-insensitive substring matching.
 */
export function hideParts(doc: Document, patterns: readonly string[]): string {
  const pats = patterns.map((p) => p.toLowerCase()).filter((p) => p !== '');
  if (pats.length === 0) return 'hide: nothing to hide';
  const hit = (name: string): boolean => {
    const n = name.toLowerCase();
    return pats.some((p) => n.includes(p));
  };

  let nodes = 0;
  const disposeTree = (n: Node): void => {
    n.listChildren().forEach(disposeTree);
    n.dispose();
    nodes++;
  };
  for (const n of doc.getRoot().listNodes()) {
    if (!n.isDisposed() && hit(n.getName())) disposeTree(n);
  }

  const removedNodes = nodes;
  let prims = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (mat && hit(mat.getName())) {
        mesh.removePrimitive(prim);
        prim.dispose();
        prims++;
      }
    }
    const users = mesh.listParents().filter((p): p is Node => p.propertyType === 'Node');
    if (mesh.listPrimitives().length === 0) {
      users.forEach((n) => n.setMesh(null));
      mesh.dispose();
    } else if (users.length === 0 && removedNodes > 0) {
      // Orphaned by a removed node.
      mesh.dispose();
    }
  }
  return `hide: removed ${nodes} node(s) and ${prims} primitive(s) matching ${pats.join(', ')}`;
}
