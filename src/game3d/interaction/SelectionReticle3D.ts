import {
  Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OctahedronGeometry, RingGeometry, Shape, ShapeGeometry, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { logicalToWorldXZ } from '../core/CoordinateMapper';
import { ResourceTracker } from '../core/ResourceTracker';
import { getWalkHeight } from '../physics/TerrainHeight';
import type { InteractiveZone3D } from '../types';

const GOLD = 0xfbe285;

/** Bake the luminous edges, eight trigrams and four compass tips into one draw. */
function baguaGeometry(): BufferGeometry {
  const work = new ResourceTracker();
  try {
    const pieces: BufferGeometry[] = [];
    const add = (part: BufferGeometry, color: number, opacity: number) => {
      work.track(part);
      const { r, g, b } = new Color(color);
      const rgba: number[] = [];
      for (let i = 0; i < part.attributes.position.count; i++) rgba.push(r, g, b, opacity);
      part.setAttribute('color', new Float32BufferAttribute(rgba, 4));
      pieces.push(part);
    };
    add(new RingGeometry(0.62, 1.08, 72), 0xf5a629, 0.13);
    add(new RingGeometry(0.92, 1.055, 72), 0xffbb39, 0.33);
    add(new RingGeometry(0.968, 1.0, 72), 0xffef9e, 1);
    add(new RingGeometry(0.654, 0.678, 72), GOLD, 0.94);

    const calligraphy: Shape[] = [];
    const stroke = (angle: number, points: [number, number][]) => {
      const shape = new Shape();
      const sin = Math.sin(angle), cos = Math.cos(angle);
      points.forEach(([x, y], index) => {
        const u = x * cos - y * sin, v = x * sin + y * cos;
        if (index === 0) shape.moveTo(u, v);
        else shape.lineTo(u, v);
      });
      shape.closePath();
      calligraphy.push(shape);
    };
    for (let i = 0; i < 4; i++) {
      stroke(i * Math.PI / 2, [
        [-0.155, 1.22], [0, 1.025], [0.155, 1.22], [0, 1.15],
      ]);
    }
    const patterns = [7, 3, 5, 1, 0, 4, 2, 6];
    patterns.forEach((pattern, index) => {
      for (let row = 0; row < 3; row++) {
        const y = 0.743 + row * 0.06;
        const spans = pattern & (1 << row) ? [[-0.124, 0.124]] : [[-0.124, -0.024], [0.024, 0.124]];
        for (const [left, right] of spans) {
          stroke(index * Math.PI / 4, [[left, y], [right, y], [right, y + 0.03], [left, y + 0.03]]);
        }
      }
    });
    add(new ShapeGeometry(calligraphy), 0xffef9e, 1);
    return mergeGeometries(pieces).rotateX(-Math.PI / 2);
  } finally {
    work.disposeAll();
  }
}

/** Engine-scoped: add root directly to the scene; hide with update(dt, null). */
export class SelectionReticle3D {
  readonly root = new Group();
  private readonly ring: Mesh;
  private readonly crystal: Mesh;
  private time = 0;

  constructor(tracker: ResourceTracker) {
    this.root.name = 'SelectionReticle3D';
    this.root.visible = false;
    this.ring = new Mesh(baguaGeometry(), new MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
    }));
    this.ring.name = 'Bagua';
    this.ring.renderOrder = 4;
    this.crystal = new Mesh(new OctahedronGeometry(0.21), new MeshStandardMaterial({
      color: 0xffb533, emissive: GOLD, emissiveIntensity: 0.72,
      roughness: 0.2, metalness: 0.45, flatShading: true,
    }));
    this.crystal.name = 'Golden crystal';
    this.crystal.scale.y = 1.74;
    this.root.add(this.ring, this.crystal);
    tracker.track(this.root);
  }

  update(dt: number, zone: InteractiveZone3D | null, treadHeightM = 0): void {
    this.root.visible = zone !== null;
    if (!zone) return;
    this.time += Math.min(0.05, Math.max(0, dt));
    const { x, z } = logicalToWorldXZ(zone.x, zone.y);
    this.root.position.set(x, getWalkHeight(x, z, treadHeightM), z);
    const radius = zone.type === 'climax_gate' ? 3.5 : zone.type === 'training' ? 1.55 : 1.35;
    this.ring.position.y = 0.08;
    this.ring.rotation.y = 0.8 * this.time;
    this.ring.scale.setScalar(radius * (1 + 0.06 * Math.sin(5 * this.time)));
    this.crystal.position.y = 3.2 + 0.135 * Math.sin(3.4 * this.time);
    this.crystal.rotation.y = 2.3 * this.time;
  }
}
