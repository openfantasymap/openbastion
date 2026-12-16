// The game's models, through the retrying, rate-limited loader in retry.js.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { loadWithRetry } from './retry.js';

export { missing, LIMITS } from './retry.js';

let gltfLoader = null;

/** A glTF/GLB model: `{ scene }` as GLTFLoader gives it, or an empty scene when it cannot be had. */
export function loadGLTF(url) {
  gltfLoader ??= new GLTFLoader();
  return loadWithRetry(url, (u) => gltfLoader.loadAsync(u), () => ({ scene: new THREE.Group(), animations: [], missing: true }));
}
