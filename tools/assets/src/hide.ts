import type { Document, Node } from '@gltf-transform/core';

/** True if the node or any node below it is a joint of a skin. */
function holdsJoint(n: Node, joints: ReadonlySet<Node>): boolean {
  return joints.has(n) || n.listChildren().some((c) => holdsJoint(c, joints));
}

/**
 * Removes nodes (with their children) whose name contains a pattern, and primitives whose
 * material name or mesh name contains a pattern. Matching is case-insensitive substring matching.
 * A node that is a skin joint, or holds one below it, is never removed: that throws, and
 * nothing is changed.
 */
export function hideParts(doc: Document, patterns: readonly string[]): string {
  const pats = patterns.map((p) => p.toLowerCase()).filter((p) => p !== '');
  if (pats.length === 0) return 'hide: nothing to hide';
  const hit = (name: string): boolean => {
    const n = name.toLowerCase();
    return pats.some((p) => n.includes(p));
  };

  const joints = new Set(doc.getRoot().listSkins().flatMap((s) => s.listJoints()));
  const targets = doc.getRoot().listNodes().filter((n) => hit(n.getName()));
  const blocked = targets.filter((n) => holdsJoint(n, joints)).map((n) => `"${n.getName()}"`);
  if (blocked.length > 0) {
    throw new Error(`hide: ${blocked.join(', ')} would remove a skin joint (the node is a joint or holds one); narrow the pattern`);
  }

  let nodes = 0;
  const disposeTree = (n: Node): void => {
    n.listChildren().forEach(disposeTree);
    n.dispose();
    nodes++;
  };
  for (const n of targets) {
    if (!n.isDisposed()) disposeTree(n);
  }

  const removedNodes = nodes;
  let prims = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    const meshHit = hit(mesh.getName());
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (meshHit || (mat && hit(mat.getName()))) {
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
