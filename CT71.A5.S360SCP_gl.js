/* CT71.A5.S360SCP — the WebGL (three.js r186) picture of the panel.
 * The console face is one flat plane (A3; built as two halves that meet), leaning back 7°, carrying a painted texture; the lamps are
 * instanced glass domes plus instanced glow halos, coloured by a filament-temperature table (black-body light through
 * a clear, red or amber filter); switches, knobs, buttons, the emergency pull, the meter and the hour counters are 3D.
 * (c) 2026 Michael Wahrman. All rights reserved.
 */
'use strict';
(function (global) {
const THREE = global.THREE;
const U = 0.001;                         // metres per panel unit
// A3: the panel is flat: both halves lean back by the same small angle, so they make one plane
const TILT_TOP = -7 * Math.PI / 180, TILT_BOT = -7 * Math.PI / 180, FOLD_Y = 1.3;

// ------------------------------------------------------------------ black-body light table (filament heat -> linear sRGB)
/* CIE 1931 colour matching functions: the multi-lobe Gaussian fit of Wyman, Sloan & Shirley (2013, JCGT 2(2)).
   Heat h (0..1.5) maps to filament temperature 300 + 2400 h kelvin, so h = 1 is a 2700 K lamp at rated voltage.
   Luminance is relative to 2700 K; the colour is white-balanced to WB kelvin (a camera white balance). */
const WB = 3400, LUT_N = 1024, H_MAX = 1.5;
function cmf(l) {
  const g = (x, m, s1, s2) => { const t = (x - m) * (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); };
  return [1.056 * g(l, 599.8, 0.0264, 0.0323) + 0.362 * g(l, 442.0, 0.0624, 0.0374) - 0.065 * g(l, 501.1, 0.0490, 0.0382),
          0.821 * g(l, 568.8, 0.0213, 0.0247) + 0.286 * g(l, 530.9, 0.0613, 0.0322),
          1.217 * g(l, 437.0, 0.0845, 0.0278) + 0.681 * g(l, 459.0, 0.0385, 0.0725)];
}
function planckXYZ(T) {
  let X = 0, Y = 0, Z = 0;
  for (let l = 380; l <= 780; l += 5) {
    const m = l * 1e-9, B = 1 / (Math.pow(m, 5) * (Math.exp(0.0143877735 / (m * T)) - 1));
    const [x, y, z] = cmf(l); X += B * x; Y += B * y; Z += B * z;
  }
  return [X, Y, Z];
}
const toRGB = ([X, Y, Z]) => [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z];
function buildLut() {
  const Y0 = planckXYZ(2700)[1], wb = toRGB(planckXYZ(WB)), wy = planckXYZ(WB)[1];
  const bal = wb.map(c => c / wy);
  const data = new Float32Array(LUT_N * 4);
  for (let i = 0; i < LUT_N; i++) {
    const h = i / (LUT_N - 1) * H_MAX, T = 300 + 2400 * h, xyz = planckXYZ(T), rgb = toRGB(xyz);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.max(0, rgb[c] / bal[c] / Y0);
    data[i * 4 + 3] = xyz[1] / Y0;
  }
  const t = new THREE.DataTexture(data, LUT_N, 1, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------ shaders
const LAMP_COMMON = /* glsl */`
  uniform sampler2D uLut; uniform float uExposure;
  vec3 filament(float h) { return texture2D(uLut, vec2((clamp(h, 0.0, ${H_MAX.toFixed(1)}) / ${H_MAX.toFixed(1)} * ${(LUT_N - 1).toFixed(1)} + 0.5) / ${LUT_N.toFixed(1)}, 0.5)).rgb; }
  // filter transmission in linear light (red and amber are given more gain so they read on screen; see the context file)
  vec3 filterOf(float f) { return f < 0.5 ? vec3(1.0, 0.97, 0.9) : (f < 1.5 ? vec3(1.0, 0.03, 0.012) * 1.8 : vec3(1.0, 0.36, 0.035) * 1.35); }
`;
const LENS_VS = /* glsl */`
  attribute float aHeat; attribute float aFilt;
  varying vec3 vN; varying vec3 vV; varying float vHeat; varying float vFilt; varying float vZ;
  void main() {
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = -mv.xyz; vHeat = aHeat; vFilt = aFilt; vZ = normal.z;
    gl_Position = projectionMatrix * mv;
  }`;
const LENS_FS = /* glsl */`
  ${LAMP_COMMON}
  uniform vec3 uLight; uniform float uAmb;
  varying vec3 vN; varying vec3 vV; varying float vHeat; varying float vFilt; varying float vZ;
  void main() {
    vec3 n = normalize(vN), v = normalize(vV);
    vec3 glass = vFilt < 0.5 ? vec3(0.50, 0.48, 0.44) : (vFilt < 1.5 ? vec3(0.30, 0.03, 0.025) : vec3(0.42, 0.22, 0.04));
    float dif = max(dot(n, uLight), 0.0);
    vec3 base = glass * (uAmb + 0.7 * dif);
    float spec = pow(max(dot(reflect(-uLight, n), v), 0.0), 40.0) * 0.35;
    // the filament seen through the dome: hotter in the middle, the frosted rim catching less
    vec3 e = filament(vHeat) * filterOf(vFilt) * uExposure * (0.55 + 0.9 * pow(max(vZ, 0.0), 3.0));
    // a gentle (power 0.55) tone curve, so a dim orange filament still shows, as the eye sees it in a dim room
    vec3 em = vec3(1.0) - exp(-pow(e, vec3(0.55)) * 1.7);
    gl_FragColor = vec4(base * (1.0 - clamp(em, 0.0, 1.0)) + em + spec, 1.0);
    #include <colorspace_fragment>
  }`;
const HALO_VS = /* glsl */`
  ${LAMP_COMMON}
  attribute float aHeat; attribute float aFilt;
  varying vec2 vUv; varying vec3 vC;
  uniform float uHalo;
  void main() {
    vC = pow(filament(aHeat) * filterOf(aFilt) * uExposure, vec3(0.7)) * uHalo;
    vUv = uv;
    if (dot(vC, vec3(1.0)) < 0.002) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const HALO_FS = /* glsl */`
  varying vec2 vUv; varying vec3 vC;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    if (d > 1.0) discard;
    float f = exp(-d * d * 14.0) * 0.55 + 0.035 / (0.035 + d * d) * 0.25 * (1.0 - d);
    vec3 c = vC * f;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

function create(canvas, M) {
  const { W, H, FOLD } = M;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e0e10);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 40);

  // lights: a dim machine room, light from above and in front
  scene.add(new THREE.HemisphereLight(0xdcd8d0, 0x1a1816, 0.55));
  const sun = new THREE.DirectionalLight(0xfff4e6, 1.25); sun.position.set(-1.2, 3.2, 3.0); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfcfe0, 0.25); fill.position.set(2, 1, 2); scene.add(fill);

  // the two faces
  const top = new THREE.Group(), bot = new THREE.Group();
  top.position.set(0, FOLD_Y, 0); top.rotation.x = TILT_TOP;
  bot.position.set(0, FOLD_Y, 0); bot.rotation.x = TILT_BOT;
  scene.add(top, bot);
  const local = (px, py) => [(px - W / 2) * U, (FOLD - py) * U];
  const groupOf = (py) => (py < FOLD ? top : bot);

  // ---- painted face texture
  const TEX_S = Math.min(3, renderer.capabilities.maxTextureSize / W);
  const faceCanvas = document.createElement('canvas'); faceCanvas.width = Math.ceil(W * TEX_S); faceCanvas.height = Math.ceil(H * TEX_S);
  const faceTex = new THREE.CanvasTexture(faceCanvas); faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.72, metalness: 0.0 });
  function facePlane(y0, y1, g) {
    const geo = new THREE.PlaneGeometry(W * U, (y1 - y0) * U);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (y0 + (1 - uv.getY(i)) * (y1 - y0)) / H);
    const m = new THREE.Mesh(geo, faceMat); m.position.set(0, (FOLD - (y0 + y1) / 2) * U, 0); g.add(m); return m;
  }
  const faceTop = facePlane(0, FOLD, top), faceBot = facePlane(FOLD, H, bot);
  // frame, cabinet and floor
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2927, roughness: 0.6 });
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x5e5c58, roughness: 0.8 });
  const fT = new THREE.Mesh(new THREE.BoxGeometry(W * U + 0.03, FOLD * U + 0.03, 0.05), frameMat); fT.position.set(0, FOLD * U / 2, -0.0255); top.add(fT);
  const fB = new THREE.Mesh(new THREE.BoxGeometry(W * U + 0.03, (H - FOLD) * U + 0.03, 0.05), frameMat); fB.position.set(0, -(H - FOLD) * U / 2, -0.0255); bot.add(fB);
  const topBack = new THREE.Mesh(new THREE.BoxGeometry(W * U + 0.06, FOLD * U + 0.08, 0.5), caseMat); topBack.position.set(0, FOLD * U / 2, -0.3); top.add(topBack);
  const botBack = new THREE.Mesh(new THREE.BoxGeometry(W * U + 0.06, (H - FOLD) * U + 0.04, 0.5), caseMat); botBack.position.set(0, -(H - FOLD) * U / 2, -0.3); bot.add(botBack);
  scene.updateMatrixWorld(true);
  const botEdge = new THREE.Vector3(0, -(H - FOLD) * U, 0).applyMatrix4(bot.matrixWorld);
  const ped = new THREE.Mesh(new THREE.BoxGeometry(W * U + 0.06, botEdge.y, 0.9), caseMat); ped.position.set(0, botEdge.y / 2, botEdge.z - 0.45); scene.add(ped);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: 0x2b2a2c, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  // the IBM-style top nameplate is left out on purpose (no trademark); a plain dark bar sits there instead
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.045, 0.012), new THREE.MeshStandardMaterial({ color: 0x232325, roughness: 0.45 }));
  bar.position.set(-0.45, FOLD * U + 0.1, -0.05); top.add(bar);
  for (const dx of [-0.1, 0.1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.08), frameMat); post.position.set(-0.45 + dx, FOLD * U + 0.04, -0.05); top.add(post); }

  function paintFace() {
    const g = faceCanvas.getContext('2d'); g.setTransform(TEX_S, 0, 0, TEX_S, 0, 0);
    const dark = M.st.tone === 'dark';
    const pc = dark ? { face: '#3b3d40', face2: '#2f3134', seam: '#151617', ink: 'rgba(225,225,215,0.6)', frame: '#1b1c1e' }
                    : { face: '#c9c5ba', face2: '#bab6ab', seam: '#6a675f', ink: 'rgba(40,38,34,0.7)', frame: '#2a2927' };
    g.fillStyle = pc.frame; g.fillRect(0, 0, W, H);
    for (const s of M.sections) {
      const grd = g.createLinearGradient(0, s.y, 0, s.y + s.h); grd.addColorStop(0, pc.face); grd.addColorStop(1, pc.face2);
      g.fillStyle = grd; g.fillRect(s.x + 1.5, s.y + 1.5, s.w - 3, s.h - 3);
      g.strokeStyle = pc.seam; g.lineWidth = 2; g.strokeRect(s.x + 1, s.y + 1, s.w - 2, s.h - 2);
      g.strokeStyle = 'rgba(255,255,255,0.2)'; g.lineWidth = 1; g.beginPath(); g.moveTo(s.x + 3, s.y + s.h - 3); g.lineTo(s.x + 3, s.y + 3); g.lineTo(s.x + s.w - 3, s.y + 3); g.stroke();
      if (s.label) { g.fillStyle = pc.ink; g.font = '600 8.5px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.fillText(s.label, s.x + s.w / 2, s.y + 13); }
      g.fillStyle = 'rgba(0,0,0,0.28)'; for (const [sx, sy] of [[s.x + 7, s.y + 7], [s.x + s.w - 7, s.y + 7], [s.x + 7, s.y + s.h - 7], [s.x + s.w - 7, s.y + s.h - 7]]) { g.beginPath(); g.arc(sx, sy, 1.6, 0, 7); g.fill(); }
    }
    // engraved bit-group lines and tiny bit numbers above the lamp rows
    g.strokeStyle = pc.ink; g.lineWidth = 0.5; g.globalAlpha = 0.5; g.fillStyle = pc.ink; g.font = '4px Arial'; g.textAlign = 'center';
    for (const r of M.rows) { const f = M.lamps[r.lampIdx[0]], la = M.lamps[r.lampIdx[r.lampIdx.length - 1]]; if (!f) continue; const y = f.y - f.r - 3.4; g.beginPath(); g.moveTo(f.x - 2, y); g.lineTo(la.x + 2, y); g.stroke(); }
    // A4: the engraved box around each group of lamps (each box goes live or dark as one, as on the real panel)
    g.globalAlpha = 0.7; g.lineWidth = 0.8;
    for (const b of M.blocks) { if (b.n < 2) continue; g.strokeRect(b.x0 - 3, b.y0 - 6, b.x1 - b.x0 + 6, b.y1 - b.y0 + 9); }
    g.globalAlpha = 1;
    // lamp bezels (the glass domes themselves are 3D)
    for (const l of M.lamps) { const br = l.r * 1.4; g.fillStyle = '#1c1a17'; g.beginPath(); g.arc(l.x, l.y, br, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 0.3; g.beginPath(); g.arc(l.x, l.y, br, Math.PI * 1.1, Math.PI * 1.7); g.stroke(); }
    // A3: the control strip's labels are small, like its controls
    g.fillStyle = pc.ink; g.font = '600 4.5px Arial'; g.textAlign = 'center';
    for (const l of M.lamps) if (l.label) g.fillText(l.label, l.x, l.y + l.r + 7);
    // knob labels and detent dots
    for (const k of M.knobs) { g.fillText(k.label, k.x, k.y + k.r + 7); if (k.detents) for (let i = 0; i < k.detents; i++) { const a = -Math.PI * 0.75 + i / (k.detents - 1) * Math.PI * 1.5; g.beginPath(); g.arc(k.x + Math.sin(a) * (k.r + 3), k.y - Math.cos(a) * (k.r + 3), 0.6, 0, 7); g.fill(); } }
    // switch slots
    for (const t of M.toggles) { g.fillStyle = '#1e1c19'; g.fillRect(t.x - t.w * 0.38, t.y - t.h / 2, t.w * 0.76, t.h); }
    // meter bezel, hour-meter titles, key plate, emergency plate
    const m = M.meters.load; g.fillStyle = '#1c1b19'; g.fillRect(m.x - 3, m.y - 3, m.w + 6, m.h + 6);
    for (const mm of M.meters.hours) { g.fillStyle = '#111'; g.fillRect(mm.x - 2, mm.y - 2, mm.w + 4, mm.h + 4); g.fillStyle = pc.ink; g.font = '600 5px Arial'; g.fillText(mm.label + ' METER', mm.x + mm.w / 2, mm.y - 5); }
    const ky = M.meters.key; g.fillStyle = '#222'; g.beginPath(); g.arc(ky.x, ky.y, ky.r + 2, 0, 7); g.fill();
    const e = M.meters.emergency; g.fillStyle = '#d9c46a'; g.beginPath(); g.arc(e.x, e.y, e.r * 1.45, 0, 7); g.fill();
    g.fillStyle = '#2b2a26'; g.font = '700 5.5px Arial'; g.fillText('EMERGENCY  PULL', e.x, e.y + e.r * 1.45 + 8);
    faceTex.needsUpdate = true;
  }

  // ---- lamps: glass domes and halos
  const lut = buildLut();
  const n = M.lamps.length;
  const heat = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); heat.setUsage(THREE.DynamicDrawUsage);
  const filt = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); filt.setUsage(THREE.DynamicDrawUsage);
  const uni = { uLut: { value: lut }, uExposure: { value: 1 }, uLight: { value: new THREE.Vector3(0, 0, 1) }, uAmb: { value: 0.35 }, uHalo: { value: 1 } };
  const domeGeo = new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2); domeGeo.rotateX(Math.PI / 2);
  domeGeo.setAttribute('aHeat', heat); domeGeo.setAttribute('aFilt', filt);
  const lens = new THREE.InstancedMesh(domeGeo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: LENS_VS, fragmentShader: LENS_FS }), n);
  const haloGeo = new THREE.PlaneGeometry(1, 1); haloGeo.setAttribute('aHeat', heat); haloGeo.setAttribute('aFilt', filt);
  const halo = new THREE.InstancedMesh(haloGeo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: HALO_VS, fragmentShader: HALO_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), n);
  halo.renderOrder = 2;
  const dummy = new THREE.Object3D();
  function placeWorld(px, py, z, sx, sy, sz) {
    const g = groupOf(py), [x, y] = local(px, py);
    dummy.position.set(x, y, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    return dummy.matrix.clone().premultiply(g.matrixWorld);
  }
  M.lamps.forEach((l, i) => {
    const r = l.r * U;
    lens.setMatrixAt(i, placeWorld(l.x, l.y, 0, r, r, r * 0.6));
    halo.setMatrixAt(i, placeWorld(l.x, l.y, r * 0.9, r * 6.5, r * 6.5, 1));
  });
  lens.frustumCulled = halo.frustumCulled = false;
  scene.add(lens, halo);

  // ---- switches (instanced levers)
  const lever = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xf1ece0, roughness: 0.4 }), M.toggles.length);
  lever.frustumCulled = false; scene.add(lever);
  function placeLevers() {
    M.toggles.forEach((t, i) => {
      // a paddle sticking out of its slot, pivoting at the face: tipped up when on, down when off
      const g = groupOf(t.y), [x, y] = local(t.x, t.y), th = -(t.v * 2 - 1) * 0.45, len = Math.min(16, t.h * 0.55) * U;
      dummy.position.set(x, y - Math.sin(th) * len * 0.5, Math.cos(th) * len * 0.5);
      dummy.rotation.set(th, 0, 0); dummy.scale.set(t.w * 0.5 * U, 1.3 * U, len); dummy.updateMatrix();
      lever.setMatrixAt(i, dummy.matrix.clone().premultiply(g.matrixWorld));
    });
    lever.instanceMatrix.needsUpdate = true;
  }

  // ---- knobs
  const knobMat = new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.35, metalness: 0.1 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.4, metalness: 0.2 });
  const markMat = new THREE.MeshStandardMaterial({ color: 0xf2ecdc, roughness: 0.5 });
  const knobObjs = M.knobs.map(k => {
    // A3: knob heights scale with their (now small) size
    const g = groupOf(k.y), [x, y] = local(k.x, k.y), r = k.r * U, hgt = r * (k.big ? 0.7 : 0.6), sk = r * 0.15;
    const holder = new THREE.Group(); holder.position.set(x, y, 0); g.add(holder);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.15, sk, 28), skirtMat); skirt.rotation.x = Math.PI / 2; skirt.position.z = sk / 2; holder.add(skirt);
    const spin = new THREE.Group(); holder.add(spin);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, hgt, 28), knobMat); body.rotation.x = Math.PI / 2; body.position.z = hgt / 2 + sk; spin.add(body);
    const mark = new THREE.Mesh(new THREE.BoxGeometry(r * 0.13, r * 0.65, r * 0.08), markMat); mark.position.set(0, r * 0.45, hgt + sk + r * 0.04); spin.add(mark);
    if (!k.big) { const bar = new THREE.Mesh(new THREE.BoxGeometry(r * 0.5, r * 1.9, hgt * 0.8), knobMat); bar.position.z = hgt + sk; spin.add(bar); mark.position.z += hgt * 0.4; }
    return { k, spin };
  });
  // readouts above the PATTERN and FILTER knobs
  const readouts = M.knobs.filter(k => k.onClick).map(k => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 48;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(40 * U, 7.5 * U), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    const [x, y] = local(k.x, k.y - k.r - 6); m.position.set(x, y, 0.3 * U); groupOf(k.y).add(m);
    return { k, c, t, last: '' };
  });

  // ---- buttons (backlit, with their names on them)
  const btnObjs = M.buttons.map(b => {
    const c = document.createElement('canvas'); c.width = 160; c.height = Math.round(160 * b.h / b.w);
    const g2 = c.getContext('2d'); g2.fillStyle = b.color; g2.fillRect(0, 0, c.width, c.height);
    const lum = (parseInt(b.color.slice(1, 3), 16) * 0.3 + parseInt(b.color.slice(3, 5), 16) * 0.59 + parseInt(b.color.slice(5, 7), 16) * 0.11) / 255;
    // A3: the label fits the (now short, wide) button: one line if it fits, else one word per line
    const words = b.label.split(' '), oneLine = b.w / b.h > 3 || words.length === 1, lines = oneLine ? [b.label] : words;
    let fs = Math.min(c.width * 0.15, c.height * 0.62 / lines.length);
    g2.font = `700 ${fs}px Arial`; const wmax = Math.max(...lines.map(l => g2.measureText(l).width)); if (wmax > c.width * 0.88) fs *= c.width * 0.88 / wmax;
    g2.fillStyle = lum > 0.5 ? '#2a2620' : '#f4f0e6'; g2.font = `700 ${Math.round(fs)}px Arial`; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    lines.forEach((w, i) => g2.fillText(w, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * fs * 1.1));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const col = new THREE.Color(b.color);
    const front = new THREE.MeshStandardMaterial({ map: t, emissive: col, emissiveMap: t, emissiveIntensity: 0, roughness: 0.35 });
    const side = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.55), roughness: 0.5 });
    const depth = 4 * U;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w * U, b.h * U, depth), [side, side, side, side, front, side]);
    const [x, y] = local(b.x + b.w / 2, b.y + b.h / 2); mesh.position.set(x, y, depth / 2); groupOf(b.y + b.h / 2).add(mesh);
    return { b, mesh, front, depth, glow: 0 };
  });

  // ---- emergency pull, key
  const em = M.meters.emergency;
  const pull = new THREE.Mesh(new THREE.CylinderGeometry(em.r * U * 0.95, em.r * U, em.r * 0.8 * U, 40), new THREE.MeshStandardMaterial({ color: 0xc51f14, roughness: 0.3 }));
  pull.rotation.x = Math.PI / 2; { const [x, y] = local(em.x, em.y); pull.position.set(x, y, em.r * 0.4 * U); } groupOf(em.y).add(pull);
  const pullStem = new THREE.Mesh(new THREE.CylinderGeometry(em.r * 0.2 * U, em.r * 0.2 * U, em.r * 0.7 * U, 16), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.8, roughness: 0.3 }));
  pullStem.rotation.x = Math.PI / 2; pullStem.position.copy(pull.position); pullStem.position.z = 0; groupOf(em.y).add(pullStem);
  { const ky = M.meters.key, [x, y] = local(ky.x, ky.y), kr = ky.r;
    const kb = new THREE.Mesh(new THREE.CylinderGeometry(kr * U, kr * U, kr * 0.4 * U, 24), new THREE.MeshStandardMaterial({ color: 0xa8a49a, metalness: 0.7, roughness: 0.3 })); kb.rotation.x = Math.PI / 2; kb.position.set(x, y, kr * 0.2 * U); groupOf(ky.y).add(kb);
    const kk = new THREE.Mesh(new THREE.BoxGeometry(kr * 0.3 * U, kr * 1.7 * U, kr * 0.7 * U), new THREE.MeshStandardMaterial({ color: 0x777066, metalness: 0.8, roughness: 0.3 })); kk.position.set(x, y, kr * 0.75 * U); groupOf(ky.y).add(kk); }

  // ---- the CPU-load meter and the two hour counters (live canvases)
  /** a live canvas on the panel: drawn in its design units (dw x dh), shown at its panel size (w x h) */
  function livePlane(x0, y0, w, h, dw, dh, cw) {
    const c = document.createElement('canvas'); c.width = cw; c.height = Math.round(cw * dh / dw);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w * U, h * U), new THREE.MeshStandardMaterial({ map: t, roughness: 0.25, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 }));
    const [x, y] = local(x0 + w / 2, y0 + h / 2); m.position.set(x, y, 0.3 * U); groupOf(y0 + h / 2).add(m);
    return { c, g: c.getContext('2d'), t, w: dw, h: dh };
  }
  const ml = M.meters.load, meter = livePlane(ml.x, ml.y, ml.w, ml.h, ml.dw, ml.dh, 360);
  const counters = M.meters.hours.map(mm => livePlane(mm.x, mm.y, mm.w, mm.h, mm.dw, mm.dh, 352));
  function drawMeter() {
    const { g, c } = meter, s = c.width / meter.w; g.setTransform(s, 0, 0, s, 0, 0);
    g.fillStyle = '#f3efe2'; g.fillRect(0, 0, meter.w, meter.h);
    const cx = meter.w / 2, cy = meter.h + 18;
    g.strokeStyle = '#333'; g.lineWidth = 0.8; g.fillStyle = '#333'; g.font = '7px Arial'; g.textAlign = 'center';
    for (let i = 0; i <= 10; i++) { const a = -Math.PI * 0.8 + i / 10 * Math.PI * 0.6, r0 = 64, r1 = i % 5 ? 70 : 74;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
      if (i % 5 === 0) g.fillText(String(i * 10), cx + Math.cos(a) * 82, cy + Math.sin(a) * 82 + 2); }
    g.fillText('CPU LOAD %', cx, meter.h - 8);
    const v = Math.max(0, Math.min(1, M.S.load * 1.6 + (M.S.power ? Math.sin(M.S.t * 9) * 0.012 * M.P.activity : 0))), a = -Math.PI * 0.8 + v * Math.PI * 0.6;
    g.strokeStyle = '#b3241c'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 76, cy + Math.sin(a) * 76); g.stroke();
    meter.t.needsUpdate = true;
  }
  function drawCounters() {
    counters.forEach((cp, j) => {
      const { g, c } = cp, s = c.width / cp.w; g.setTransform(s, 0, 0, s, 0, 0);
      g.fillStyle = '#111'; g.fillRect(0, 0, cp.w, cp.h);
      const str = String(M.S.hours[j]).padStart(6, '0');
      for (let i = 0; i < 6; i++) { const x = 2 + i * 14; g.fillStyle = i === 5 ? '#e8e2d2' : '#1d1d1d'; g.fillRect(x, 2, 12, 22);
        g.fillStyle = i === 5 ? '#1d1d1d' : '#f0ead8'; g.font = '700 14px "Courier New", monospace'; g.textAlign = 'center';
        const roll = i === 5 ? M.S.hoursFrac : 0; g.save(); g.beginPath(); g.rect(x, 2, 12, 22); g.clip();
        const d = +str[i]; g.fillText(String(d), x + 6, 18 - roll * 22); g.fillText(String((d + 1) % 10), x + 6, 40 - roll * 22); g.restore(); }
      cp.t.needsUpdate = true;
    });
  }

  // ------------------------------------------------------------------ camera: orbit / pan / zoom with presets
  const center = new THREE.Vector3(0, 0, 0);
  { const a = new THREE.Vector3(0, FOLD * U, 0).applyMatrix4(top.matrixWorld), b = botEdge; center.set(0, (a.y + b.y) / 2, (a.z + b.z) / 2); }
  const cam = { az: 0, el: 0.1, dist: 3, tx: center.x, ty: center.y, tz: center.z };
  const goal = Object.assign({}, cam);
  let aspect = 1;
  function fitDist() {
    const vf = camera.fov * Math.PI / 360, hf = Math.atan(Math.tan(vf) * aspect);
    return Math.max((W * U * 0.56) / Math.tan(hf), 0.5 / Math.tan(vf));
  }
  const VIEWS = {
    front: () => ({ az: 0, el: 0.1, dist: fitDist(), tx: center.x, ty: center.y, tz: center.z }),
    angled: () => ({ az: -0.62, el: 0.16, dist: fitDist() * 0.62, tx: center.x - 0.25, ty: center.y + 0.06, tz: center.z }),
    close: () => ({ az: 0.08, el: 0.06, dist: fitDist() * 0.42, tx: center.x - 0.15, ty: center.y + 0.12, tz: center.z }),
    // A3: 'desk' is now a close look at the narrow control strip along the bottom
    desk: () => { const p = new THREE.Vector3(...local(1000, 735), 0).applyMatrix4(bot.matrixWorld); return { az: 0.0, el: 0.12, dist: fitDist() * 0.3, tx: p.x, ty: p.y, tz: p.z }; },
  };
  let viewName = Object.keys(VIEWS).includes(new URLSearchParams(location.search).get('view')) ? new URLSearchParams(location.search).get('view') : 'front';
  function setView(name, instant) { viewName = name; Object.assign(goal, VIEWS[name]()); if (instant) Object.assign(cam, goal); }
  function clampGoal() {
    goal.az = Math.max(-1.25, Math.min(1.25, goal.az)); goal.el = Math.max(-0.2, Math.min(1.0, goal.el));
    const f = fitDist(); goal.dist = Math.max(0.12, Math.min(f * 2.5, goal.dist));
    goal.tx = Math.max(-1.2, Math.min(1.2, goal.tx)); goal.ty = Math.max(0.3, Math.min(1.8, goal.ty));
  }
  function orbit(dx, dy) { goal.az -= dx * 0.005; goal.el += dy * 0.004; clampGoal(); viewName = ''; }
  function pan(dx, dy) { const k = goal.dist * 0.0011; goal.tx -= dx * k * Math.cos(goal.az); goal.tz += dx * k * Math.sin(goal.az); goal.ty += dy * k; clampGoal(); viewName = ''; }
  function zoom(f) { goal.dist *= f; clampGoal(); viewName = ''; }
  function updateCamera(dt) {
    const k = 1 - Math.exp(-dt * 7);
    for (const key in cam) cam[key] += (goal[key] - cam[key]) * k;
    camera.position.set(cam.tx + Math.sin(cam.az) * Math.cos(cam.el) * cam.dist, cam.ty + Math.sin(cam.el) * cam.dist, cam.tz + Math.cos(cam.az) * Math.cos(cam.el) * cam.dist);
    camera.lookAt(cam.tx, cam.ty, cam.tz);
  }

  // ------------------------------------------------------------------ picking: screen point -> panel units
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(cx, cy) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([faceTop, faceBot], false)[0];
    if (!hit || !hit.uv) return null;
    return { x: hit.uv.x * W, y: (1 - hit.uv.y) * H };
  }

  // ------------------------------------------------------------------ per-frame update
  const lightView = new THREE.Vector3();
  function refreshFilters() { for (let i = 0; i < n; i++) filt.array[i] = M.filterOf[i]; filt.needsUpdate = true; }
  function resize(w, h, pr) { renderer.setPixelRatio(pr); renderer.setSize(w, h, false); aspect = w / h; camera.aspect = aspect; camera.updateProjectionMatrix(); if (viewName) setView(viewName, false); }
  function sizeExact(pw, ph) { renderer.setPixelRatio(1); renderer.setSize(pw, ph, false); aspect = pw / ph; camera.aspect = aspect; camera.updateProjectionMatrix(); }
  function render(dt) {
    updateCamera(dt);
    heat.array.set(M.I); heat.needsUpdate = true;
    uni.uHalo.value = M.P.halo;
    camera.updateMatrixWorld();
    lightView.copy(sun.position).normalize().transformDirection(camera.matrixWorldInverse); uni.uLight.value.copy(lightView);
    placeLevers();
    for (const o of knobObjs) { const k = o.k, v = k.get ? k.get() : (k.detents ? k.pos / (k.detents - 1) : 0); o.spin.rotation.z = -(-Math.PI * 0.75 + v * Math.PI * 1.5); }
    for (const r of readouts) { const txt = r.k.label === 'PATTERN' ? M.PATTERN_NAMES[M.st.pattern] : M.FILTER_NAMES[M.st.filter];
      if (txt !== r.last) { r.last = txt; const g = r.c.getContext('2d'); g.clearRect(0, 0, 256, 48); g.fillStyle = M.st.tone === 'dark' ? 'rgba(230,228,218,0.85)' : 'rgba(35,33,30,0.85)'; g.font = '700 34px Arial'; g.textAlign = 'center'; g.fillText(txt, 128, 36); r.t.needsUpdate = true; } }
    for (const o of btnObjs) { const lit = M.S.power && o.b.lit && o.b.lit() ? 1 : 0; o.glow += (lit - o.glow) * Math.min(1, dt * 30); o.front.emissiveIntensity = o.glow * 0.85; o.mesh.position.z = o.depth / 2 - (o.b.down > 0 ? 1.5 * U : 0); }
    pull.position.z = (M.S.power ? 0.4 : 1.1) * em.r * U;
    drawMeter(); drawCounters();
    renderer.render(scene, camera);
  }

  paintFace(); refreshFilters(); placeLevers();
  setView(viewName, true);
  return { renderer, scene, camera, render, resize, sizeExact, pick, orbit, pan, zoom, setView, paintFace, refreshFilters,
    get viewName() { return viewName; }, VIEWS: Object.keys(VIEWS), goal, uni };
}

global.CT71GL = { create };
})(window);
