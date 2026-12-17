import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  PropManifestEntry,
  VehicleManifestEntry,
  getVehicleEntry,
} from './manifest';

const gltfLoader = new GLTFLoader();
const templateCache = new Map<string, Promise<THREE.Group>>();

function configureMeshes(root: THREE.Object3D, receiveShadow: boolean): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = receiveShadow;
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            // Prevent metallicFactor: 1 in Kenney GLBs from rendering black without an envMap
            m.metalness = Math.min(m.metalness, 0.1);
            m.roughness = THREE.MathUtils.clamp(m.roughness, 0.45, 0.85);
            if (m.map) {
              m.map.colorSpace = THREE.SRGBColorSpace;
              // Crisp filtering + anisotropy keeps car stripes and windshields sharp
              m.map.magFilter = THREE.LinearFilter;
              m.map.minFilter = THREE.LinearMipmapLinearFilter;
              m.map.anisotropy = 4;
              m.map.needsUpdate = true;
            }
            m.needsUpdate = true;
          }
        }
      }
    }
  });
}

function normalizeModel(
  raw: THREE.Object3D,
  options: {
    targetLength?: number;
    targetHeight?: number;
    rotationY?: number;
    receiveShadow: boolean;
  }
): THREE.Group {
  const wrapper = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(raw);
  if (options.rotationY) {
    inner.rotation.y = options.rotationY;
  }

  wrapper.add(inner);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(wrapper);
  const size = new THREE.Vector3();
  box.getSize(size);

  let scale = 1;
  if (options.targetLength && size.z > 0.001) {
    scale = options.targetLength / size.z;
  } else if (options.targetHeight && size.y > 0.001) {
    scale = options.targetHeight / size.y;
  }

  inner.scale.multiplyScalar(scale);
  wrapper.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(wrapper);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  inner.position.x -= center.x;
  inner.position.z -= center.z;
  inner.position.y -= scaledBox.min.y;

  const finalSize = new THREE.Vector3();
  scaledBox.getSize(finalSize);
  wrapper.userData.halfExtent = Math.max(finalSize.x, finalSize.z) * 0.5;

  configureMeshes(wrapper, options.receiveShadow);
  return wrapper;
}

export function createFallbackVehicle(entry: VehicleManifestEntry): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: entry.accentColor,
    roughness: 0.55,
    metalness: 0.08,
    flatShading: true,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.35,
    metalness: 0.1,
    flatShading: true,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.85,
  });

  const length = entry.targetLength;
  const width = 2.0;
  const chassisHeight =
    entry.style === 'van' ? 1.15 : entry.style === 'sports' ? 0.65 : 0.8;

  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(width, chassisHeight, length),
    bodyMat
  );
  chassis.position.y = 0.38 + chassisHeight / 2;
  group.add(chassis);

  if (entry.style !== 'racer') {
    const cabinLen =
      entry.style === 'van'
        ? length * 0.78
        : entry.style === 'truck'
          ? length * 0.42
          : length * 0.52;
    const cabinHeight = entry.style === 'sports' ? 0.5 : 0.68;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.84, cabinHeight, cabinLen),
      cabinMat
    );
    cabin.position.y = 0.38 + chassisHeight + cabinHeight / 2 - 0.04;
    cabin.position.z = entry.style === 'truck' ? -0.35 : 0.15;
    group.add(cabin);
  }

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelZ = length * 0.32;
  const wheelX = width * 0.48;
  for (const [wx, wz] of [
    [-wheelX, -wheelZ],
    [wheelX, -wheelZ],
    [-wheelX, wheelZ],
    [wheelX, wheelZ],
  ]) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(wx, 0.36, wz);
    group.add(wheel);
  }

  configureMeshes(group, false);
  return group;
}

export function createFallbackProp(entry: PropManifestEntry): THREE.Group {
  const group = new THREE.Group();
  const h = entry.targetHeight;
  const mainMat = new THREE.MeshStandardMaterial({
    color: entry.fallbackColor,
    roughness: 0.75,
    flatShading: true,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x7c4a2d,
    roughness: 0.85,
    flatShading: true,
  });

  switch (entry.fallbackKind) {
    case 'pine': {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.32, h * 0.25, 6),
        trunkMat
      );
      trunk.position.y = h * 0.125;
      group.add(trunk);

      const tier1 = new THREE.Mesh(
        new THREE.ConeGeometry(h * 0.26, h * 0.48, 6),
        mainMat
      );
      tier1.position.y = h * 0.46;
      group.add(tier1);

      const tier2 = new THREE.Mesh(
        new THREE.ConeGeometry(h * 0.19, h * 0.4, 6),
        mainMat
      );
      tier2.position.y = h * 0.72;
      group.add(tier2);
      break;
    }
    case 'tree': {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.3, h * 0.4, 6),
        trunkMat
      );
      trunk.position.y = h * 0.2;
      group.add(trunk);
      const crown = new THREE.Mesh(
        new THREE.DodecahedronGeometry(h * 0.3, 0),
        mainMat
      );
      crown.position.y = h * 0.65;
      group.add(crown);
      break;
    }
    case 'palm': {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.26, h * 0.75, 6),
        trunkMat
      );
      trunk.position.y = h * 0.375;
      trunk.rotation.z = 0.08;
      group.add(trunk);
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(h * 0.3, h * 0.25, 6),
        mainMat
      );
      crown.position.set(-0.2, h * 0.8, 0);
      group.add(crown);
      break;
    }
    case 'building':
    case 'tower': {
      const w = entry.fallbackKind === 'tower' ? h * 0.42 : h * 0.75;
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.75, w), mainMat);
      box.position.y = h * 0.375;
      group.add(box);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(w * 0.78, h * 0.3, 4),
        new THREE.MeshStandardMaterial({
          color: 0xb91c1c,
          roughness: 0.7,
          flatShading: true,
        })
      );
      roof.rotation.y = Math.PI / 4;
      roof.position.y = h * 0.9;
      group.add(roof);
      break;
    }
    case 'crystal': {
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(h * 0.45, 0),
        mainMat
      );
      crystal.position.y = h * 0.55;
      group.add(crystal);
      break;
    }
    case 'lamp': {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.12, h, 6),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 })
      );
      pole.position.y = h * 0.5;
      group.add(pole);
      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.22, 0.4),
        new THREE.MeshStandardMaterial({
          color: 0xfef3c7,
          emissive: 0xfbbf24,
          emissiveIntensity: 0.9,
        })
      );
      bulb.position.y = h - 0.15;
      group.add(bulb);
      break;
    }
    case 'rock':
    case 'prop':
    default: {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(h * 0.5, 0),
        mainMat
      );
      rock.position.y = h * 0.45;
      group.add(rock);
      break;
    }
  }

  configureMeshes(group, true);
  const fBox = new THREE.Box3().setFromObject(group);
  const fSize = new THREE.Vector3();
  fBox.getSize(fSize);
  group.userData.halfExtent = Math.max(fSize.x, fSize.z) * 0.5;
  return group;
}

export function loadVehicleModel(vehicleId: string): Promise<THREE.Group> {
  const entry = getVehicleEntry(vehicleId);
  const key = `vehicle:${entry.id}`;
  let cached = templateCache.get(key);
  if (!cached) {
    cached = gltfLoader
      .loadAsync(entry.path)
      .then((gltf) =>
        normalizeModel(gltf.scene, {
          targetLength: entry.targetLength,
          rotationY: entry.rotationY,
          receiveShadow: false,
        })
      )
      .catch((err) => {
        console.warn(`[assets] Fallback primitive for vehicle '${entry.id}':`, err);
        return createFallbackVehicle(entry);
      });
    templateCache.set(key, cached);
  }
  return cached.then((tpl) => tpl.clone(true));
}

export function loadPropModel(entry: PropManifestEntry): Promise<THREE.Group> {
  const key = `prop:${entry.path}`;
  let cached = templateCache.get(key);
  if (!cached) {
    cached = gltfLoader
      .loadAsync(entry.path)
      .then((gltf) =>
        normalizeModel(gltf.scene, {
          targetHeight: entry.targetHeight,
          rotationY: entry.rotationY,
          receiveShadow: true,
        })
      )
      .catch((err) => {
        console.warn(`[assets] Fallback primitive for prop '${entry.id}':`, err);
        return createFallbackProp(entry);
      });
    templateCache.set(key, cached);
  }
  return cached.then((tpl) => tpl.clone(true));
}

export async function preloadCommonAssets(
  entries: PropManifestEntry[]
): Promise<void> {
  await Promise.allSettled(entries.map((e) => loadPropModel(e)));
}
