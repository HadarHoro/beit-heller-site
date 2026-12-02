// Lightweight 3D viewer: loads the compressed building or a single floor on demand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from '../vendor/meshopt/meshopt_decoder.module.js';

const LOOKS = {
  day:     { sky: 0xDCE6EC, sun: 0xffffff, sunI: 2.4, amb: 0.9, env: 0.9, exp: 1.0, sunPos: [60, 90, 40] },
  golden:  { sky: 0xF1D9B8, sun: 0xffc98a, sunI: 2.8, amb: 0.6, env: 0.7, exp: 1.05, sunPos: [-80, 30, 60] },
  evening: { sky: 0x1C2833, sun: 0x9fb4d6, sunI: 0.5, amb: 0.35, env: 0.35, exp: 1.25, sunPos: [-40, 60, -60] }
};

export function createViewer(container, { onStatus } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'מודל תלת־ממדי. גרירה לסיבוב, גלגלת או צביטה לקירוב');
  renderer.domElement.setAttribute('role', 'img');

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;

  const ambient = new THREE.HemisphereLight(0xffffff, 0x8a8a80, 0.8);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(ambient, sun);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshStandardMaterial({ color: 0xE4E1D8, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map();
  let current = null, request = 0, dirty = true, look = 'day';

  function setLook(name) {
    const l = LOOKS[name] || LOOKS.day; look = name;
    scene.background = new THREE.Color(l.sky);
    sun.color.set(l.sun); sun.intensity = l.sunI; sun.position.set(...l.sunPos);
    ambient.intensity = l.amb; scene.environmentIntensity = l.env;
    renderer.toneMappingExposure = l.exp;
    ground.material.color.set(name === 'evening' ? 0x2A333A : 0xE4E1D8);
    dirty = true;
  }

  function fit(direction = [1, 0.55, -1.1]) {
    if (!current) return;
    const box = new THREE.Box3().setFromObject(current);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.aspect < 1 ? 1.15 : 0.8);
    const dir = new THREE.Vector3(...direction).normalize();
    camera.position.copy(sphere.center).addScaledVector(dir, dist);
    camera.near = Math.max(0.05, dist / 200); camera.far = dist * 20; camera.updateProjectionMatrix();
    controls.target.copy(sphere.center);
    controls.minDistance = sphere.radius * 0.3; controls.maxDistance = dist * 2.5;
    controls.update(); dirty = true;
  }

  async function show(url, { direction } = {}) {
    const id = ++request;
    onStatus?.('טוענים את המודל…');
    try {
      let root = cache.get(url);
      if (!root) {
        const gltf = await loader.loadAsync(url, e => {
          if (e.lengthComputable && id === request) onStatus?.(`טוענים את המודל… ${Math.round(e.loaded / e.total * 100)}%`);
        });
        root = gltf.scene; cache.set(url, root);
      }
      if (id !== request) return false;
      if (current) scene.remove(current);
      current = root; scene.add(root);
      const box = new THREE.Box3().setFromObject(root);
      ground.position.y = box.min.y - 0.02;
      fit(direction);
      onStatus?.(null);
      return true;
    } catch (err) {
      console.error(err);
      if (id === request) onStatus?.('לא הצלחנו לטעון את המודל. נסו לרענן את העמוד.');
      return false;
    }
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true;
  }
  new ResizeObserver(resize).observe(container);
  controls.addEventListener('change', () => { dirty = true; });

  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(container);
  renderer.setAnimationLoop(() => {
    if (!visible) return;
    controls.update();
    if (dirty) { renderer.render(scene, camera); dirty = false; }
  });

  setLook(look); resize();
  return { show, fit, setLook };
}
