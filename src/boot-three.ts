/* Real 3D boot loader (Shifat 2026-12-21 21:18 Dhaka): latest Three.js
   on WebGL2 — the approved straight-edge Starfall star as a true
   extruded prism with translucent PBR glass + iridescence in the Gemini
   beam colors, rotating horizontally (rotateY), theme-aware from the
   first frame (boot-theme.js already resolved data-shade-theme).
   Perf for weak phones: one mesh, 168px canvas, DPR capped at 2, no
   post-processing, PMREM environment built once, rAF stops and the GL
   context is released the moment React replaces #boot. */
import * as THREE from "three";
import { geminiBeamColors, geminiSaturatedColors, shadeDarkColors, shadeLightColors } from "./theme";

const stage = document.querySelector<HTMLElement>("#boot .boot-stage");

if (stage) {
  const dark = document.documentElement.dataset.shadeTheme !== "light";
  const surface = dark
    ? shadeDarkColors.Base.Surface[1]
    : shadeLightColors.Base.Surface[1];

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true, // transparent canvas: page surface + CSS glow show through
    powerPreference: "low-power",
  });
  renderer.setClearColor(0x000000, 0);
  const SIZE = 168; // CSS px; logo itself renders at the old 84px stage size
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(SIZE, SIZE);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = dark ? 1.15 : 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false; // no shadow, ever
  renderer.domElement.className = "boot-canvas";
  renderer.domElement.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(0, 0, 7.2);
  camera.lookAt(0, 0, 0);

  /* Colored environment: blurry Gemini reflections inside the glass
     (red top, yellow left, blue right, green bottom — same layout as
     the approved OG banner render). */
  {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(surface);
    const panel = (hex: string, x: number, y: number, w: number, h: number, i: number) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(hex).multiplyScalar(i),
          side: THREE.DoubleSide,
        }),
      );
      m.position.set(x, y, 2);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    };
    const boost = dark ? 5 : 2.6;
    panel(geminiSaturatedColors.red, 0, 6, 7, 3.4, boost);
    panel(geminiSaturatedColors.yellow, -6, 0, 3.4, 7, boost * 0.9);
    panel(geminiSaturatedColors.blue, 6, 0, 3.4, 7, boost);
    panel(geminiSaturatedColors.green, 0, -6, 7, 3.4, boost * 0.9);
    panel(geminiBeamColors.blueLight, 2.5, 2.5, 3, 3, boost * 0.35);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.9).texture; // blur = blurry color
    pmrem.dispose();
  }

  /* Approved logo outline (square box, straight edges, no curves) —
     same polygon as the CSS clip-path / favicon, extruded for real. */
  const outline: Array<[number, number]> = [
    [50, 8], [60, 40], [92, 50], [60, 60],
    [50, 92], [40, 60], [8, 50], [40, 40],
  ];
  const shape = new THREE.Shape();
  outline.forEach(([px, py], i) => {
    const x = (px - 50) / 50;
    const y = (50 - py) / 50;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 3,
    steps: 1,
  });
  geometry.center();

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(geminiBeamColors.blueLight).lerp(new THREE.Color(surface), 0.55),
    metalness: 0,
    roughness: 0.05,
    transmission: 0.92, // translucent PBR glass
    thickness: 1.2,
    attenuationColor: new THREE.Color(geminiBeamColors.blueLight),
    attenuationDistance: 2.5,
    ior: 1.52,
    iridescence: 1,
    iridescenceIOR: 1.3,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    dispersion: 4,
    envMapIntensity: dark ? 1.7 : 1.25,
    specularIntensity: 1,
  });
  const logo = new THREE.Group();
  logo.add(new THREE.Mesh(geometry, material));

  /* Blurry glowing Gemini color field inside the glass: same extruded
     shape, vertex colors blended by direction (red top, yellow left,
     blue right, green bottom) so color melts across the core. */
  const coreGeometry = geometry.clone();
  {
    const pos = coreGeometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const top = new THREE.Color(geminiSaturatedColors.red);
    const left = new THREE.Color(geminiSaturatedColors.yellow);
    const right = new THREE.Color(geminiSaturatedColors.blue);
    const bottom = new THREE.Color(geminiSaturatedColors.green);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const wT = Math.max(y, 0) ** 2;
      const wB = Math.max(-y, 0) ** 2;
      const wL = Math.max(-x, 0) ** 2;
      const wR = Math.max(x, 0) ** 2;
      const sum = wT + wB + wL + wR + 0.04;
      c.setRGB(
        (top.r * wT + bottom.r * wB + left.r * wL + right.r * wR) / sum,
        (top.g * wT + bottom.g * wB + left.g * wL + right.g * wR) / sum,
        (top.b * wT + bottom.b * wB + left.b * wL + right.b * wR) / sum,
      );
      colors.set([c.r, c.g, c.b], i * 3);
    }
    coreGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  // Opaque on purpose: only opaque objects render into the transmission
  // buffer, so a transparent core would vanish behind the glass.
  const coreMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
  const core = new THREE.Mesh(coreGeometry, coreMaterial);
  core.scale.setScalar(0.78);
  logo.add(core);

  logo.scale.setScalar(1.55);
  logo.rotation.x = -0.08; // slight tilt so extrusion depth reads while turning
  scene.add(logo);

  // Matching colored lights so facets glow even where env reflection is thin.
  const light = (hex: string, x: number, y: number, i: number) => {
    const p = new THREE.PointLight(new THREE.Color(hex), i, 30);
    p.position.set(x, y, 5);
    scene.add(p);
  };
  light(geminiSaturatedColors.red, 0, 5, dark ? 26 : 14);
  light(geminiSaturatedColors.yellow, -5, 0, dark ? 20 : 11);
  light(geminiSaturatedColors.blue, 5, 0, dark ? 26 : 14);
  light(geminiSaturatedColors.green, 0, -5, dark ? 20 : 11);

  stage.appendChild(renderer.domElement);
  stage.dataset.loader = "three-webgl2";
  stage.dataset.webgl2 = String(renderer.capabilities.isWebGL2);

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let raf = 0;
  let shown = false;

  const dispose = () => {
    cancelAnimationFrame(raf);
    geometry.dispose();
    material.dispose();
    coreGeometry.dispose();
    coreMaterial.dispose();
    scene.environment?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  const frame = (now: number) => {
    if (!document.contains(stage)) {
      dispose(); // React mounted; loader done, free the GL context
      return;
    }
    // Horizontal rotation: one gentle turn per 3s, same as the CSS loader.
    logo.rotation.y = reduced ? -0.42 : (((now - start) / 3000) * Math.PI * 2) % (Math.PI * 2);
    renderer.render(scene, camera);
    if (!shown) {
      shown = true;
      stage.classList.add("boot-webgl"); // CSS layers retire, glow stays
    }
    if (!reduced) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
