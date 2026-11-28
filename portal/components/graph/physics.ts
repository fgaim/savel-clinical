/**
 * Pure 2D/3D force-directed layout & 3D perspective projection engine.
 * Zero DOM dependencies so it stays fast, deterministic, and unit-testable.
 */
import type { GraphEdge, GraphNode } from '@/lib/graph';

export type SimNode = {
  id: string;
  data: GraphNode;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  pinned: boolean;
};

export type SimEdge = {
  id: string;
  data: GraphEdge;
  source: SimNode;
  target: SimNode;
  restLength: number;
  strength: number;
};

export type Simulation = {
  nodes: SimNode[];
  edges: SimEdge[];
  byId: Map<string, SimNode>;
  alpha: number;
};

export type Camera3D = {
  yaw: number; // radians around Y axis
  pitch: number; // radians around X axis
  zoom: number; // scale multiplier
  panX: number; // screen-space pan
  panY: number;
  targetX: number; // world-space focus center
  targetY: number;
  targetZ: number;
};

export type ProjectedPoint = {
  sx: number;
  sy: number;
  depth: number; // rotated z (positive = closer to viewer)
  scale: number; // perspective scale factor
  visible: boolean;
};

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Visual radius for a node based on its kind, degree, and activity volume. */
export function nodeRadius(n: GraphNode): number {
  const signal = Math.log1p(n.metrics.items + n.metrics.rebut * 2 + n.metrics.flag * 2 + n.metrics.degree * 1.5);
  if (n.kind === 'narrative') return Math.min(26, Math.max(11, 9 + signal * 3.4));
  if (n.kind === 'claim') return Math.min(20, Math.max(8, 7 + signal * 2.5));
  // actor
  return Math.min(24, Math.max(8.5, 7.5 + signal * 3.1 + (n.flagged ? 2 : 0)));
}

/**
 * Create a seeded 3D force simulation. Places any focused node at the origin and arranges
 * remaining nodes on a golden-angle spherical spiral so initial motion is smooth and symmetric.
 */
export function createSimulation(
  nodes: GraphNode[],
  edges: GraphEdge[],
  focusNodeId?: string | null,
): Simulation {
  const count = Math.max(1, nodes.length);
  const spread = Math.min(340, 120 + Math.sqrt(count) * 26);

  const simNodes: SimNode[] = nodes.map((n, i) => {
    if (focusNodeId && n.id === focusNodeId) {
      return { id: n.id, data: n, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radius: nodeRadius(n) + 3, pinned: false };
    }
    // Fibonacci sphere distribution with slight kind-based radial layering.
    const t = (i + 0.5) / count;
    const yNorm = 1 - 2 * t;
    const rRing = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const theta = GOLDEN_ANGLE * i;
    const layer = n.kind === 'narrative' ? 0.65 : n.kind === 'claim' ? 0.85 : 1.05;
    const rad = spread * layer * (0.7 + 0.3 * ((i * 7) % 10) / 10);
    return {
      id: n.id,
      data: n,
      x: Math.cos(theta) * rRing * rad,
      y: yNorm * rad,
      z: Math.sin(theta) * rRing * rad,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: nodeRadius(n),
      pinned: false,
    };
  });

  const byId = new Map(simNodes.map((n) => [n.id, n]));
  const simEdges: SimEdge[] = [];
  for (const e of edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || !t) continue;
    const isCoord = e.kind === 'near_duplicate' || e.kind === 'shared_claim' || e.kind === 'hashtag_burst';
    const isCoNar = e.kind === 'co_narrative';
    const restLength = isCoord ? 62 : isCoNar ? 135 : e.kind === 'claim_in_narrative' ? 78 : 108;
    const strength = isCoord ? 0.14 : isCoNar ? 0.035 : Math.min(0.11, 0.045 + Math.log1p(e.weight) * 0.02);
    simEdges.push({ id: e.id, data: e, source: s, target: t, restLength, strength });
  }

  return { nodes: simNodes, edges: simEdges, byId, alpha: 1 };
}

/**
 * Advance the force simulation by one tick.
 * `is3D` controls whether z-forces are active (in 2D mode, z gently settles toward 0).
 */
export function stepSimulation(sim: Simulation, is3D: boolean): void {
  if (sim.alpha < 0.004) return;
  const { nodes, edges } = sim;
  const n = nodes.length;
  const alpha = sim.alpha;

  // 1. Pairwise repulsion (Coulomb with soft core)
  const repulsion = is3D ? 2600 : 1900;
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < n; j++) {
      const b = nodes[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = is3D ? b.z - a.z : 0;
      const distSq = dx * dx + dy * dy + dz * dz + 36;
      const dist = Math.sqrt(distSq);
      const minGap = a.radius + b.radius + 14;
      const overlapBoost = dist < minGap ? 2.4 : 1;
      const force = ((repulsion * overlapBoost) / distSq) * alpha;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      const fz = is3D ? (dz / dist) * force : 0;

      if (!a.pinned) {
        a.vx -= fx;
        a.vy -= fy;
        a.vz -= fz;
      }
      if (!b.pinned) {
        b.vx += fx;
        b.vy += fy;
        b.vz += fz;
      }
    }
  }

  // 2. Spring attraction along edges
  for (const e of edges) {
    const a = e.source;
    const b = e.target;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = is3D ? b.z - a.z : 0;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    const delta = dist - e.restLength;
    const pull = delta * e.strength * alpha;
    const fx = (dx / dist) * pull;
    const fy = (dy / dist) * pull;
    const fz = is3D ? (dz / dist) * pull : 0;
    if (!a.pinned) {
      a.vx += fx;
      a.vy += fy;
      a.vz += fz;
    }
    if (!b.pinned) {
      b.vx -= fx;
      b.vy -= fy;
      b.vz -= fz;
    }
  }

  // 3. Center gravity + velocity integration + damping
  const gravity = 0.022 * alpha;
  const damping = 0.82;
  const maxSpeed = 28;
  for (const node of nodes) {
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
      continue;
    }
    // Narratives gravitate slightly closer to the center as hubs.
    const g = node.data.kind === 'narrative' ? gravity * 1.35 : gravity;
    node.vx -= node.x * g;
    node.vy -= node.y * g;
    if (is3D) {
      node.vz -= node.z * g;
    } else {
      node.vz -= node.z * 0.14;
    }

    node.vx *= damping;
    node.vy *= damping;
    node.vz *= damping;

    const speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy + node.vz * node.vz);
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      node.vx *= s;
      node.vy *= s;
      node.vz *= s;
    }

    node.x += node.vx;
    node.y += node.vy;
    node.z += node.vz;
  }

  sim.alpha *= 0.986;
}

/**
 * Project a 3D world coordinate into 2D canvas pixel coordinates.
 * `zMix` smoothly morphs between 0 (flat 2D orthographic) and 1 (full 3D perspective orbit).
 */
export function projectPoint(
  wx: number,
  wy: number,
  wz: number,
  cam: Camera3D,
  width: number,
  height: number,
  zMix: number,
): ProjectedPoint {
  const cx = wx - cam.targetX;
  const cy = wy - cam.targetY;
  const cz = (wz - cam.targetZ) * zMix;

  const yaw = cam.yaw * zMix;
  const pitch = cam.pitch * zMix;

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = cx * cosY - cz * sinY;
  const z1 = cx * sinY + cz * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = cy * cosP - z1 * sinP;
  const z2 = cy * sinP + z1 * cosP;

  const focal = 720;
  const camDist = 640 / Math.max(0.18, cam.zoom);
  const perspDenom = camDist - z2 * zMix;

  if (zMix > 0.05 && perspDenom <= 40) {
    return { sx: 0, sy: 0, depth: z2, scale: 0, visible: false };
  }

  const perspScale = zMix > 0.01 ? focal / perspDenom : cam.zoom * (focal / 640);
  const scale = perspScale * zMix + cam.zoom * (focal / 640) * (1 - zMix);

  return {
    sx: width / 2 + cam.panX + x1 * scale,
    sy: height / 2 + cam.panY + y2 * scale,
    depth: z2,
    scale,
    visible: true,
  };
}

/** Inverse-project a screen drag delta (dx, dy) into world-space movement at the node's depth. */
export function screenDeltaToWorld(
  dx: number,
  dy: number,
  scale: number,
  cam: Camera3D,
  zMix: number,
): { wx: number; wy: number; wz: number } {
  const s = Math.max(0.1, scale);
  const vx = dx / s;
  const vy = dy / s;
  if (zMix < 0.05) return { wx: vx, wy: vy, wz: 0 };

  const yaw = cam.yaw * zMix;
  const pitch = cam.pitch * zMix;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  // Invert pitch (around X), then yaw (around Y) for a screen-plane vector (vx, vy, 0).
  const y1 = vy * cosP;
  const z1 = -vy * sinP;
  const wx = vx * cosY + z1 * sinY;
  const wz = -vx * sinY + z1 * cosY;
  return { wx, wy: y1, wz };
}
