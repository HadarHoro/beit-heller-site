// 3D viewer: loads the compressed building (with its mapped surroundings) or a single floor on demand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from '../vendor/meshopt/meshopt_decoder.module.js';

const SKY_URL = 'assets/sky/kloofendal_puresky_2k.webp';   // Poly Haven, CC0
const SURROUNDINGS_URL = 'assets/models/surroundings.glb'; // OpenStreetMap-based massing (ODbL)

// The opening view of the building: the curved facade from the street.
const BUILDING_VIEW = { position: [95, 18, -85], target: [20, 21, 7], fov: 33, mobileDistance: 1.35 };

const LOOKS = {
  day:     { sunColor: 0xfff4e6, sun: 3.2, sunDir: [0.55, 0.75, 0.35], sky: 1.0,  env: 1.0,  exposure: 0.95, fog: 0xC9D6E0 },
  golden:  { sunColor: 0xffcf9a, sun: 2.8, sunDir: [-0.7, 0.35, 0.6], sky: 0.8, env: 0.8, exposure: 1.0,  fog: 0xD8CFC4 },
  evening: { sunColor: 0x8fa6d1, sun: 0.25, sunDir: [-0.4, 0.6, -0.7], sky: 0.1, env: 0.18, exposure: 1.1, fog: 0x1E2731 }
};

// Encoded sky: linear radiance gamma-encoded in an 8-bit WebP, decoded on the GPU
// into a half-float equirectangular texture.
async function loadSky(renderer, url, maxRadiance = 6) {
  const image = await new THREE.ImageLoader().loadAsync(url);
  const source = new THREE.Texture(image);
  source.colorSpace = THREE.NoColorSpace; source.generateMipmaps = false;
  source.minFilter = source.magFilter = THREE.LinearFilter; source.needsUpdate = true;
  const target = new THREE.WebGLRenderTarget(image.width, image.height, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping
  });
  const material = new THREE.ShaderMaterial({
    uniforms: { encoded: { value: source }, maxRadiance: { value: maxRadiance } },
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'uniform sampler2D encoded;uniform float maxRadiance;varying vec2 vUv;void main(){gl_FragColor=vec4(maxRadiance*pow(texture2D(encoded,vUv).rgb,vec3(2.2)),1.);}'
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(previous);
  quad.geometry.dispose(); material.dispose(); source.dispose();
  const texture = target.texture;
  texture.mapping = THREE.EquirectangularReflectionMapping; texture.colorSpace = THREE.LinearSRGBColorSpace;
  return texture;
}

export function createViewer(container, { onStatus } = {}) {
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.75 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'מודל תלת־ממדי. גרירה לסיבוב, גלגלת או צביטה לקירוב');
  renderer.domElement.setAttribute('role', 'img');

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studioEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  let skyTexture = null, skyEnv = null;
  scene.environment = studioEnv;
  scene.background = new THREE.Color(0xC9D6E0);

  const camera = new THREE.PerspectiveCamera(BUILDING_VIEW.fov, 1, 0.5, 6000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.screenSpacePanning = true;

  const hemi = new THREE.HemisphereLight(0xdfe9f3, 0x8c8577, 0.35);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 2048 : 4096, small ? 2048 : 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  scene.add(hemi, sun, sun.target);

  // Evening: warm light inside the office floors so the glazing glows.
  const interiorLights = [9.5, 13.6, 17.6, 21.7, 25.8, 29.9, 34].map(y => {
    const light = new THREE.PointLight(0xffc27a, 0, 22, 1.8);
    light.position.set(22, y, 8);
    scene.add(light);
    return light;
  });

  // Neutral ground for single floors (the building view uses the mapped surroundings).
  const ground = new THREE.Mesh(new THREE.CircleGeometry(300, 64), new THREE.MeshStandardMaterial({ color: 0xE4E1D8, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map();
  let current = null, surroundings = null, surroundingsPromise = null;
  let request = 0, dirty = true, look = 'day', mode = 'building';
  const shadowBox = new THREE.Box3();

  function prepare(root, { cast = true, receive = true } = {}) {
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = cast; o.receiveShadow = receive;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.map) m.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
        // Glass: keep reflections strong so the facade reads as glazing rather than grey panels.
        if (m.transmission > 0 || (m.transparent && m.opacity < 0.6)) { m.envMapIntensity = 1.6; m.roughness = Math.min(m.roughness ?? 0.1, 0.08); }
      }
    });
    return root;
  }

  async function loadModel(url, onProgress) {
    if (cache.has(url)) return cache.get(url);
    const gltf = await loader.loadAsync(url, onProgress);
    const root = prepare(gltf.scene);
    cache.set(url, root);
    return root;
  }

  function loadSurroundings() {
    surroundingsPromise ??= loader.loadAsync(SURROUNDINGS_URL)
      .then(g => { surroundings = prepare(g.scene, { cast: false, receive: true }); return surroundings; })
      .catch(err => { console.warn('surroundings', err); return null; });
    return surroundingsPromise;
  }

  function placeSun() {
    const l = LOOKS[look];
    const sphere = shadowBox.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius, 1);
    const dir = new THREE.Vector3(...l.sunDir).normalize();
    sun.position.copy(sphere.center).addScaledVector(dir, r * 3);
    sun.target.position.copy(sphere.center);
    const cam = sun.shadow.camera;
    const extent = r * 1.6;
    cam.left = -extent; cam.right = extent; cam.top = extent; cam.bottom = -extent;
    cam.near = r * 0.5; cam.far = r * 6;
    cam.updateProjectionMatrix();
    sun.shadow.needsUpdate = true;
  }

  function setLook(name) {
    look = LOOKS[name] ? name : 'day';
    const l = LOOKS[look];
    sun.color.set(l.sunColor); sun.intensity = l.sun;
    hemi.intensity = look === 'evening' ? 0.06 : 0.35;
    renderer.toneMappingExposure = l.exposure;
    if (skyTexture && mode === 'building') {
      scene.background = skyTexture; scene.environment = skyEnv;
      scene.backgroundIntensity = l.sky; scene.environmentIntensity = l.env;
      scene.backgroundRotation.set(0, 0, 0);
    } else {
      scene.background = new THREE.Color(look === 'evening' ? 0x1E2731 : look === 'golden' ? 0xEBD9C2 : 0xDCE5EB);
      scene.environment = studioEnv; scene.environmentIntensity = l.env;
    }
    scene.fog = mode === 'building' ? new THREE.Fog(l.fog, 350, 1400) : null;
    if (scene.fog && look === 'evening') scene.fog.color.set(0x1E2731);
    ground.material.color.set(look === 'evening' ? 0x2A333A : 0xE4E1D8);
    for (const light of interiorLights) light.intensity = look === 'evening' && mode === 'building' ? 420 : 0;
    placeSun();
    dirty = true;
  }

  function frame(direction) {
    if (!current) return;
    const box = new THREE.Box3().setFromObject(current);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    if (mode === 'building') {
      camera.fov = BUILDING_VIEW.fov;
      const target = new THREE.Vector3(...BUILDING_VIEW.target);
      const offset = new THREE.Vector3(...BUILDING_VIEW.position).sub(target);
      if (camera.aspect < 1) offset.multiplyScalar(BUILDING_VIEW.mobileDistance / camera.aspect ** 0.5);
      camera.position.copy(target).add(offset);
      controls.target.copy(target);
      controls.minDistance = 25; controls.maxDistance = 420;
      camera.near = 0.5; camera.far = 6000;
    } else {
      camera.fov = 36;
      const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.aspect < 1 ? 1.1 : 0.78);
      const dir = new THREE.Vector3(...(direction || [0.6, 1.1, -0.8])).normalize();
      camera.position.copy(sphere.center).addScaledVector(dir, dist);
      controls.target.copy(sphere.center);
      controls.minDistance = sphere.radius * 0.3; controls.maxDistance = dist * 2.5;
      camera.near = Math.max(0.05, dist / 300); camera.far = dist * 20;
    }
    camera.updateProjectionMatrix();
    controls.update(); dirty = true;
  }

  async function show(url, { direction, building = false } = {}) {
    const id = ++request;
    onStatus?.('טוענים את המודל…');
    try {
      const tasks = [loadModel(url, e => {
        if (e.lengthComputable && id === request) onStatus?.(`טוענים את המודל… ${Math.round(e.loaded / e.total * 100)}%`);
      })];
      if (building) {
        tasks.push(loadSurroundings());
        if (!skyTexture) tasks.push(loadSky(renderer, SKY_URL).then(t => { skyTexture = t; skyEnv = pmrem.fromEquirectangular(t).texture; }).catch(err => console.warn('sky', err)));
      }
      const [root] = await Promise.all(tasks);
      if (id !== request) return false;
      if (current) scene.remove(current);
      current = root; scene.add(root);
      mode = building ? 'building' : 'floor';
      if (surroundings) { if (building) scene.add(surroundings); else scene.remove(surroundings); }
      ground.visible = !(building && surroundings);
      const box = new THREE.Box3().setFromObject(root);
      ground.position.y = box.min.y - 0.02;
      shadowBox.copy(box);
      setLook(look);
      frame(direction);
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
  return { show, fit: () => frame(), setLook };
}
