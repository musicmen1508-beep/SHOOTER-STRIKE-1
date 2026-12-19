import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { WEAPON_CONFIGS } from '../src/wave/types';
import { createFirstPersonArmsRig, WEAPON_GRIP_PROFILES } from '../src/wave/assetLoader';
import { createDefaultHandLabConfig } from '../src/wave/handLabConfig';
import { generateFullWeaponHandCode } from '../src/wave/handCodeGenerator';
import { W } from '../src/strike/types';

(globalThis as any).document = {
  createElement: () => ({
    width: 64,
    height: 64,
    getContext: () =>
      new Proxy(
        {
          createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          createLinearGradient: () => ({ addColorStop: () => {} }),
          createRadialGradient: () => ({ addColorStop: () => {} }),
        } as Record<string, unknown>,
        {
          get(target, prop: string) {
            if (prop in target) return target[prop];
            return () => {};
          },
        }
      ),
  }),
};

function fitWeapon(o: THREE.Object3D, len: number): THREE.Group {
  const box = () => new THREE.Box3().setFromObject(o);
  let s = box().getSize(new THREE.Vector3());
  const maxDim = Math.max(s.x, s.y, s.z) || 1;
  o.scale.multiplyScalar(len / maxDim);
  const g = new THREE.Group();
  g.add(o);
  g.updateMatrixWorld(true);
  s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  if (s.y >= s.x && s.y >= s.z) o.rotation.x = -Math.PI / 2;
  else if (s.x >= s.z) o.rotation.y = Math.PI / 2;
  g.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
  o.position.sub(c);
  g.updateMatrixWorld(true);
  g.rotation.y = Math.PI;
  return g;
}

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}

const cfg = WEAPON_CONFIGS.find((w) => w.key === 'mp5')!;
const targetLen = W[cfg.strikeId!].len;
const fbxPath = path.resolve(process.cwd(), `public/assets/strike/fbx/${cfg.fbxFile}.fbx`);
const parsed = new FBXLoader().parse(toArrayBuffer(fs.readFileSync(fbxPath)), '');
const fitted = fitWeapon(parsed, targetLen);

const holder = new THREE.Group();
const gunPivot = new THREE.Group();
gunPivot.add(fitted);
gunPivot.rotation.y = Math.PI;
holder.add(gunPivot);
holder.updateMatrixWorld(true);

const base = WEAPON_GRIP_PROFILES.mp5;
Object.assign(WEAPON_GRIP_PROFILES.mp5, {
  // Keep rightPos, rightRot, rightPalmRotOffset, gripWidth, fingerDefaults.right UNCHANGED!
  leftPos: [-0.011, 0.038, -0.114] as [number, number, number],
  leftRot: [-0.14, -0.22, 0.30] as [number, number, number],
  leftPalmRotOffset: [-0.12, 0.04, 0.94] as [number, number, number],
  fingerDefaults: {
    ...base.fingerDefaults,
    left: {
      thumb: { c1: 0.04, c2: 0.16, yaw: -0.98, roll: 0.04, offsetX: 0.008, offsetY: 0.008, offsetZ: 0.004 },
      index: { c1: 0.19, c2: 0.21, c3: 0.145, yaw: 0.0, roll: -0.03 },
      middle: { c1: 0.16, c2: 0.18, c3: 0.125, yaw: 0.0, roll: -0.01 },
      ring: { c1: 0.13, c2: 0.15, c3: 0.105, yaw: 0.0, roll: 0.01 },
      pinky: { c1: 0.11, c2: 0.13, c3: 0.085, yaw: 0.0, roll: 0.03 },
    },
  },
});

const rig = createFirstPersonArmsRig(cfg, { labConfig: createDefaultHandLabConfig() });
holder.add(rig.root);
rig.applyAnim({ reload: 0, draw: 0, inspect: 0, kick: 0, sprint: 0 });
holder.updateMatrixWorld(true);

console.log('=== LEFT HAND FINGERS & PALM ===');
for (const fk of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
  const pts: Array<{ p: number[] }> = [];
  rig.root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.handSide === 'left' && o.userData.fingerKey === fk) {
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      pts.push({ p: c.toArray().map((n) => Number(n.toFixed(4))) });
    }
  });
  const mcp = pts[0]?.p;
  const pip = pts[3]?.p;
  const dip = pts[6]?.p;
  const tip = pts[pts.length - 2]?.p;
  const pad = pts[pts.length - 1]?.p;
  console.log(`  ${fk.padEnd(6)}: MCP=${JSON.stringify(mcp)} -> PIP=${JSON.stringify(pip)} -> DIP=${JSON.stringify(dip)} -> TIP=${JSON.stringify(tip)} | PAD=${JSON.stringify(pad)}`);
}
const spec = generateFullWeaponHandCode(cfg, WEAPON_GRIP_PROFILES.mp5, createDefaultHandLabConfig());
fs.writeFileSync('/tmp/mp5_spec.txt', spec);
console.log('Wrote spec lines:', spec.split('\n').length);
