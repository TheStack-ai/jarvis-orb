import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Jarvis Orb v3 — Premium quality. Less is more.
 * Desaturated cyan/purple + subtle bloom + minimal particles.
 */

const vertexShader = `
  uniform float uTime;
  uniform float uDisplacement;
  uniform float uScale;
  // Clay split (optional): up to 3 lobes that pinch a sub orb off the surface. uLobeN = 0 leaves the orb as it was.
  uniform int uLobeN;
  uniform vec4 uLobeA[3];  // xyz: direction (object space), w: bump height
  uniform vec4 uLobeB[3];  // x: head centre distance, y: head radius, z: neck radius, w: head stretch
  uniform vec2 uLobeC[3];  // x: cap angle, y: how far the bump has become head + neck (0..1)
  uniform float uHeadNoise;
  varying vec3 vNormal;
  varying vec3 vPosition;
  varying float vDisplacement;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0))
      + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m*m, vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
  }

  void main() {
    vNormal = normal;
    vPosition = position;

    // Single octave — smooth, not busy
    float noise = snoise(position * 1.8 + uTime * 0.3);
    vDisplacement = noise;

    vec3 newPosition = position + normal * noise * uDisplacement;

    // Clay split: inside a lobe's cap a cosine bump is remapped onto a head + neck (a surface of revolution).
    for (int i = 0; i < 3; i++) {
      if (i >= uLobeN) break;
      vec3 d = uLobeA[i].xyz;
      float c = clamp(dot(normal, d), -1.0, 1.0);
      float phi = acos(c);
      float cap = uLobeC[i].x;
      if (phi >= cap) continue;
      float u = phi / cap;
      vec3 perp = normal - d * c;
      float pl = length(perp);
      perp = pl > 1e-5 ? perp / pl : normalize(abs(d.x) < 0.9 ? vec3(0.0, d.z, -d.y) : vec3(-d.z, 0.0, d.x));
      vec3 lob = newPosition + normal * uLobeA[i].w * pow(0.5 + 0.5 * cos(3.14159265 * u), 1.5);
      float kN = uLobeC[i].y;
      float D = uLobeB[i].x;
      float rh = uLobeB[i].y;
      float rn = uLobeB[i].z;
      float e = uLobeB[i].w;
      if (kN > 0.0 && rh > 0.0) {
        float se = sqrt(e);
        float psin = 3.14159265 - asin(min(1.0, rn * se / rh));
        vec3 hp;
        vec3 hn;
        if (u < 0.55) {
          // head: a sphere (stretched along the neck) that carries part of the orb's own noise
          float psi = (u / 0.55) * psin;
          vec3 hdir = d * cos(psi) + perp * sin(psi);
          vec3 C = d * D;
          float hnz = snoise((C + hdir * rh) * 1.8 + uTime * 0.3) * (1.0 - smoothstep(0.7, 1.0, u / 0.55));
          vec3 q = hdir * (rh + hnz * uHeadNoise);
          float qa = dot(q, d);
          q = (q - d * qa) / se + d * qa * e;
          hp = C + q;
          float ha = dot(hdir, d);
          hn = normalize((hdir - d * ha) * se + d * (ha / e));
        } else {
          // neck: from the head's rear to the body, thinning toward the middle
          float v = (u - 0.55) / 0.45;
          float zA = D + rh * e * cos(psin);
          float zB = dot(newPosition, d);
          float rB = length(newPosition - d * zB);
          hp = d * mix(zA, zB, v) + perp * mix(rn, rB, pow(v, 2.5));
          hn = normalize(d * ((rB - rn) * 2.5 * pow(v, 1.5)) - perp * (zB - zA));
        }
        lob = mix(lob, hp, kN);
        vNormal = normalize(mix(vNormal, hn, kN));
      }
      newPosition = lob;
    }
    newPosition *= uScale;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(newPosition, 1.0);
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform vec3 uColor1;
  uniform vec3 uColor2;
  uniform vec3 uGlowColor;
  uniform float uGlowIntensity;
  uniform float uAlertMix;
  uniform vec3 uAlertColor;
  varying vec3 vNormal;
  varying vec3 vPosition;
  varying float vDisplacement;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vPosition);
    // Gentle fresnel — not aggressive
    float fresnel = pow(1.0 - max(dot(viewDir, vNormal), 0.0), 2.0);

    // Smooth gradient
    float gradient = (vPosition.y + 1.0) * 0.5;
    vec3 baseColor = mix(uColor1, uColor2, gradient + vDisplacement * 0.15);

    // Alert overlay
    baseColor = mix(baseColor, uAlertColor, uAlertMix);

    // Subtle edge glow only
    vec3 glow = uGlowColor * fresnel * uGlowIntensity;

    // Holographic iridescence — shifts with position + viewing angle
    float iriBase = fresnel * 0.3 + 0.05;
    float iriPhase = vPosition.y * 4.0 + vPosition.x * 3.0 + uTime * 0.6;
    vec3 iriColor = vec3(
      sin(iriPhase) * iriBase,
      sin(iriPhase + 2.094) * iriBase,
      sin(iriPhase + 4.189) * iriBase
    );

    vec3 finalColor = baseColor + glow + iriColor;
    float alpha = 0.9;

    gl_FragColor = vec4(finalColor, alpha);
  }
`;

// === Clay split ===
// With `clay: true`, team_dispatch pinches each sub orb off the surface (a bump grows, necks, snaps, and the sub orb
// is pulled out to its place) and team_result takes them back the same way in reverse. Everything is a function of
// the seconds since the split began, so a frame is reproducible.
const CLAY = {
  grow: 0.5,        // bump grows into a head (s)
  neck: 0.2,        // the neck thins until it snaps (s)
  fly: 0.6,         // the sub orb is pulled out to its place (s)
  stagger: 0.35,    // between the three sub orbs (s)
  radius: 0.14,     // sub orb radius in world units (0.2 mesh * 0.7 scale)
  body: 0.75,       // main orb radius
};
const CLAY_TOTAL = 2 * CLAY.stagger + CLAY.grow + CLAY.neck + CLAY.fly;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const easeIn = (x) => { x = clamp01(x); return x * x * x; };
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

/** The lobe on the main orb `tau` seconds after one sub orb's birth: null before it, { snapped } after the snap. */
function clayLobe(tau) {
  const { grow: G, neck: N, radius: rhS, body: rb } = CLAY;
  if (tau < 0) return null;
  if (tau >= G + N) return { snapped: true };
  const g = clamp01(tau / G);
  const nn = clamp01((tau - G) / N);
  const out = 2 * rhS * (0.45 * easeInOut(g) + 0.55 * g);   // how far the tip is out of the surface
  const rh = rhS * (0.7 + 0.3 * g);
  const Dsnap = rb + rhS * 2;
  return {
    snapped: false,
    D: nn > 0 ? rb + rhS + (Dsnap - rb - rhS) * (0.22 * nn + 0.78 * easeIn(nn)) : rb + out - rh,
    rh,
    rn: rh * (0.95 - 0.8 * Math.pow(nn, 1.6)),
    e: 1 + 0.15 * easeIn(nn),
    bump: out,
    blend: smooth(0.45, 1.0, g),
    cap: 0.55 * (0.82 + 0.18 * g),
    Dsnap,
  };
}

export function createOrb(canvas, options = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(canvas.clientWidth, canvas.clientHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.7;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 3;

  // Bloom — barely visible, just softens edges
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(canvas.clientWidth, canvas.clientHeight),
    0.12,  // very subtle
    1.0,   // wide radius for softness
    0.8    // high threshold
  );
  composer.addPass(bloomPass);

  // === Main Orb — desaturated colors ===
  const uniforms = {
    uTime: { value: 0 },
    uDisplacement: { value: 0.08 },   // subtle surface movement
    uScale: { value: 1.0 },
    uColor1: { value: new THREE.Color(0x4A9EBF) },   // Muted teal (desaturated cyan)
    uColor2: { value: new THREE.Color(0x6B4FA0) },   // Muted purple (desaturated)
    uGlowColor: { value: new THREE.Color(0x5BB8D4) }, // Soft cyan glow
    uGlowIntensity: { value: 0.3 },   // gentle
    uAlertMix: { value: 0.0 },
    uAlertColor: { value: new THREE.Color(0xCC4466) }, // Muted red
    // Clay split (see updateClay): lobes on the surface where a sub orb is being pinched off or taken back
    uLobeN: { value: 0 },
    uLobeA: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uLobeB: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uLobeC: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
    uHeadNoise: { value: 0.0 },
  };

  const geometry = new THREE.SphereGeometry(0.75, 128, 128);
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);

  // === Ambient particles — fewer, subtler ===
  const ambientCount = 30;  // was 80, now 30
  const ambientGeo = new THREE.BufferGeometry();
  const ambientPos = new Float32Array(ambientCount * 3);
  const ambientSpeeds = [];
  for (let i = 0; i < ambientCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 1.1 + Math.random() * 0.6;
    ambientPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    ambientPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    ambientPos[i * 3 + 2] = r * Math.cos(phi);
    ambientSpeeds.push(0.1 + Math.random() * 0.3);  // slower
  }
  ambientGeo.setAttribute('position', new THREE.BufferAttribute(ambientPos, 3));
  const ambientMat = new THREE.PointsMaterial({
    color: 0x5BB8D4,   // match glow color
    size: 0.01,         // smaller
    transparent: true,
    opacity: 0.25,      // dimmer
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ambientParticles = new THREE.Points(ambientGeo, ambientMat);
  scene.add(ambientParticles);

  // === Sub orbs for team dispatch ===
  const subOrbs = [];
  for (let i = 0; i < 3; i++) {
    const subGeo = new THREE.SphereGeometry(0.2, 48, 48);
    const subMat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        ...Object.fromEntries(
          Object.entries(uniforms).map(([k, v]) => [k, { value: v.value instanceof THREE.Color ? v.value.clone() : v.value }])
        ),
        uScale: { value: 0.0 },
        uDisplacement: { value: 0.06 },
      },
      transparent: true,
    });
    const subMesh = new THREE.Mesh(subGeo, subMat);
    subMesh.visible = false;
    scene.add(subMesh);
    subOrbs.push(subMesh);
  }

  // === Event particles (memory_save) ===
  const particleCount = 50;
  const particleGeo = new THREE.BufferGeometry();
  const particlePositions = new Float32Array(particleCount * 3);
  const particleVelocities = [];
  for (let i = 0; i < particleCount; i++) {
    particlePositions[i * 3] = 0;
    particlePositions[i * 3 + 1] = 0;
    particlePositions[i * 3 + 2] = 0;
    particleVelocities.push(new THREE.Vector3());
  }
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  const particleMat = new THREE.PointsMaterial({
    color: 0x80E0FF,
    size: 0.05,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  scene.add(particles);

  // === Animation state ===
  let currentAnimation = null;
  let animationTime = 0;
  const clock = new THREE.Clock();
  const clockNow = () => (manualTime !== null ? manualTime : clock.getElapsedTime());
  const targets = {
    scale: 1.0,
    displacement: 0.08,
    glowIntensity: 0.3,
    alertMix: 0.0,
    bloomStrength: 0.12,
  };

  function lerp(a, b, t) { return a + (b - a) * t; }

  // Deterministic time (optional): setTime(t) renders one frame at t seconds, at a fixed 60 fps step.
  let manualTime = null;

  function animate() {
    requestAnimationFrame(animate);
    if (manualTime !== null) return;
    render(clock.getDelta(), clock.getElapsedTime());
  }

  function render(delta, elapsed) {
    uniforms.uTime.value = elapsed;

    // Very slow rotation
    mesh.rotation.y = elapsed * 0.06;
    mesh.rotation.x = Math.sin(elapsed * 0.03) * 0.05;

    // Gentle breathing
    const breathe = Math.sin(elapsed * 0.6) * 0.025 + 1.0;
    if (!currentAnimation || currentAnimation === 'idle') {
      targets.scale = breathe;
    }

    // Smooth transitions (slower lerp = more graceful)
    uniforms.uScale.value = lerp(uniforms.uScale.value, targets.scale, 0.03);
    uniforms.uDisplacement.value = lerp(uniforms.uDisplacement.value, targets.displacement, 0.03);
    uniforms.uGlowIntensity.value = lerp(uniforms.uGlowIntensity.value, targets.glowIntensity, 0.03);
    uniforms.uAlertMix.value = lerp(uniforms.uAlertMix.value, targets.alertMix, 0.03);
    bloomPass.strength = lerp(bloomPass.strength, targets.bloomStrength, 0.03);

    // Ambient particles — slow orbit
    const aPos = ambientParticles.geometry.attributes.position.array;
    for (let i = 0; i < ambientCount; i++) {
      const speed = ambientSpeeds[i];
      const x = aPos[i * 3];
      const z = aPos[i * 3 + 2];
      const angle = Math.atan2(z, x) + speed * delta * 0.15;
      const r = Math.sqrt(x * x + z * z);
      aPos[i * 3] = Math.cos(angle) * r;
      aPos[i * 3 + 2] = Math.sin(angle) * r;
    }
    ambientParticles.geometry.attributes.position.needsUpdate = true;

    // Sub orbs
    subOrbs.forEach((s, i) => {
      if (s.visible) {
        s.material.uniforms.uTime.value = elapsed;
      }
    });

    // Animation timeout
    if (currentAnimation && currentAnimation !== 'idle') {
      animationTime -= delta;
      if (animationTime <= 0) resetToIdle();
    }

    updateParticles(delta);
    updateClay(elapsed);
    composer.render();
  }

  // Place the lobes and sub orbs for the clay split at time `elapsed` (no-op unless options.clay).
  const clay = { t0: 0, dir: 0 };
  const places = [[-1.0, 0.6, 0], [1.0, 0.6, 0], [0, -0.9, 0]].map((p) => new THREE.Vector3(...p));  // where team_dispatch puts them
  const dirs = places.map((p) => p.clone().normalize());
  const toObject = new THREE.Quaternion();
  function updateClay(elapsed) {
    if (!options.clay || !clay.dir) { uniforms.uLobeN.value = 0; return; }
    const age = elapsed - clay.t0;
    const s = clay.dir > 0 ? Math.min(age, CLAY_TOTAL) : CLAY_TOTAL - age;   // reverse plays the same split backwards
    if (s <= 0) { clay.dir = 0; uniforms.uLobeN.value = 0; subOrbs.forEach((o) => { o.visible = false; }); return; }
    const k = 1 / uniforms.uScale.value;
    toObject.copy(mesh.quaternion).invert();
    let n = 0;
    subOrbs.forEach((o, i) => {
      const tau = s - i * CLAY.stagger;
      const L = clayLobe(tau);
      o.visible = !!L && L.snapped;
      if (L && !L.snapped) {
        const d = dirs[i].clone().applyQuaternion(toObject);
        uniforms.uLobeA.value[n].set(d.x, d.y, d.z, L.bump * k);
        uniforms.uLobeB.value[n].set(L.D * k, L.rh * k, L.rn * k, L.e);
        uniforms.uLobeC.value[n].set(L.cap, L.blend);
        n++;
      }
      if (o.visible) {
        const f = easeOut((tau - CLAY.grow - CLAY.neck) / CLAY.fly);
        const L0 = clayLobe(CLAY.grow + CLAY.neck - 1e-4);
        const far = places[i].length();
        o.position.copy(dirs[i]).multiplyScalar(L0.Dsnap + (far - L0.Dsnap) * f);
        o.material.uniforms.uScale.value = uniforms.uScale.value;
      }
    });
    uniforms.uLobeN.value = n;
    uniforms.uHeadNoise.value = uniforms.uDisplacement.value * 0.45;
  }

  function updateParticles(delta) {
    const pos = particles.geometry.attributes.position.array;
    for (let i = 0; i < particleCount; i++) {
      const vel = particleVelocities[i];
      pos[i * 3] += vel.x * delta;
      pos[i * 3 + 1] += vel.y * delta;
      pos[i * 3 + 2] += vel.z * delta;
      pos[i * 3] *= 0.985;
      pos[i * 3 + 1] *= 0.985;
      pos[i * 3 + 2] *= 0.985;
    }
    particles.geometry.attributes.position.needsUpdate = true;
    if (particleMat.opacity > 0) particleMat.opacity *= 0.992;
  }

  function emitParticles() {
    const pos = particles.geometry.attributes.position.array;
    particleMat.opacity = 0.8;
    for (let i = 0; i < particleCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 1.8 + Math.random() * 0.6;  // start farther out
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
      // Slower inward velocity — so you see the trajectory
      particleVelocities[i].set(
        -pos[i * 3] * 1.2,
        -pos[i * 3 + 1] * 1.2,
        -pos[i * 3 + 2] * 1.2
      );
    }
    particles.geometry.attributes.position.needsUpdate = true;
  }

  function resetToIdle() {
    currentAnimation = 'idle';
    targets.scale = 1.0;
    targets.alertMix = 0.0;
    targets.bloomStrength = 0.12;
    const c = isConnected ? connectedColors : disconnectedColors;
    uniforms.uColor1.value.copy(c.color1);
    uniforms.uColor2.value.copy(c.color2);
    uniforms.uGlowColor.value.copy(c.glowColor);
    targets.displacement = isConnected ? 0.08 : 0.03;
    targets.glowIntensity = isConnected ? 0.3 : 0.1;
    subOrbs.forEach(s => { s.visible = false; });
    clay.dir = 0;
  }

  // Disconnected state targets
  const disconnectedColors = {
    color1: new THREE.Color(0x555566),
    color2: new THREE.Color(0x444455),
    glowColor: new THREE.Color(0x556677),
  };
  const connectedColors = {
    color1: new THREE.Color(0x4A9EBF),
    color2: new THREE.Color(0x6B4FA0),
    glowColor: new THREE.Color(0x5BB8D4),
  };
  let isConnected = false;

  function setConnected(connected) {
    isConnected = connected;
    const c = connected ? connectedColors : disconnectedColors;
    if (!currentAnimation || currentAnimation === 'idle') {
      uniforms.uColor1.value.copy(c.color1);
      uniforms.uColor2.value.copy(c.color2);
      uniforms.uGlowColor.value.copy(c.glowColor);
      targets.glowIntensity = connected ? 0.3 : 0.1;
      targets.displacement = connected ? 0.08 : 0.03;
    }
  }

  // Start in disconnected state
  setConnected(false);

  return {
    animate,
    setConnected,
    triggerAnimation(type) {
      currentAnimation = type;
      animationTime = 2.5;

      switch (type) {
        case 'memory_save':
          targets.glowIntensity = 0.8;
          targets.displacement = 0.22;
          targets.scale = 1.1;
          targets.bloomStrength = 0.25;
          emitParticles();
          animationTime = 3.0;
          break;

        case 'memory_contradict':
          targets.alertMix = 0.8;
          targets.displacement = 0.28;
          targets.glowIntensity = 0.7;
          targets.bloomStrength = 0.3;
          targets.scale = 1.05;
          animationTime = 3.5;
          break;

        case 'entity_update':
          // Visible pulse — scale up then back + color shift to bright cyan
          targets.scale = 1.15;
          targets.displacement = 0.25;
          targets.glowIntensity = 0.7;
          targets.bloomStrength = 0.2;
          uniforms.uColor1.value.set(0x00D4FF);  // bright cyan flash
          animationTime = 2.5;
          break;

        case 'team_dispatch':
          targets.scale = 0.7;
          animationTime = 4.0;
          if (options.clay) {
            clay.t0 = clockNow(); clay.dir = 1;
            animationTime = CLAY_TOTAL + 2.0;
            break;
          }
          const positions = [[-1.0, 0.6, 0], [1.0, 0.6, 0], [0, -0.9, 0]];
          subOrbs.forEach((s, i) => {
            s.visible = true;
            s.material.uniforms.uScale.value = 0.7;
            s.position.set(...positions[i]);
          });
          break;

        case 'team_result':
          if (options.clay && clay.dir) {
            // take the sub orbs back the way they came: the same split, played in reverse from where it is
            const age = clockNow() - clay.t0;
            clay.t0 = clockNow() - (CLAY_TOTAL - (clay.dir > 0 ? Math.min(age, CLAY_TOTAL) : CLAY_TOTAL - age));
            clay.dir = -1;
            targets.scale = 1.15;
            targets.glowIntensity = 0.7;
            targets.bloomStrength = 0.25;
            animationTime = CLAY_TOTAL + 0.5;
            break;
          }
          subOrbs.forEach(s => {
            s.position.lerp(new THREE.Vector3(0, 0, 0), 0.1);
            setTimeout(() => { s.visible = false; }, 1000);
          });
          targets.scale = 1.15;
          targets.glowIntensity = 0.7;
          targets.bloomStrength = 0.25;
          emitParticles();
          break;

        case 'context_compact':
          targets.scale = 0.45;
          targets.glowIntensity = 0.9;
          targets.displacement = 0.03;
          targets.bloomStrength = 0.3;
          animationTime = 2.5;
          break;

        case 'session_start':
          targets.scale = 1.2;
          targets.glowIntensity = 0.8;
          targets.displacement = 0.2;
          targets.bloomStrength = 0.25;
          animationTime = 3.0;
          emitParticles();
          break;

        case 'search':
          // Visible violet shift + pulse
          uniforms.uColor1.value.set(0x9B60FF);  // bright violet
          uniforms.uColor2.value.set(0xBB80FF);  // lighter violet
          targets.scale = 0.9;
          targets.glowIntensity = 0.7;
          targets.displacement = 0.18;
          targets.bloomStrength = 0.2;
          animationTime = 2.5;
          break;

        case 'idle':
        default:
          resetToIdle();
          break;
      }
    },
    // Render one frame at t seconds (deterministic: fixed 1/60 step, no clock). Call with increasing t.
    setTime(t) {
      manualTime = t;
      render(1 / 60, t);
    },
    resize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
  };
}
