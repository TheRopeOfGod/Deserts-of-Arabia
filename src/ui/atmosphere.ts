// Atmosphere and image pipeline for the gritty-realistic look (2026-12-19 remake):
//   • a physically based hazy sky (Preetham, three's Sky) driven by the game's sun, replacing the photo backdrop;
//     the photo HDRI still lights the scene (image-based light)
//   • aerial haze: fog coloured like the sky's horizon so distant land melts into dust instead of ending in a line
//   • drifting dust motes in the sun
//   • post: bloom on hot highlights, a filmic dusty grade (lifted warm shadows, muted greens and blues, contrast),
//     vignette and fine grain; tone mapping happens last (OutputPass)
// Quality: 'high' (default) or 'low' (no post, fewer motes), saved in localStorage 'doa.gfx', or ?gfx=low.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';

export type Gfx = 'high' | 'low';
export function loadGfx(): Gfx {
  const q = new URLSearchParams(location.search).get('gfx');
  if (q === 'low' || q === 'high') return q;
  try {
    return localStorage.getItem('doa.gfx') === 'low' ? 'low' : 'high';
  } catch {
    return 'high';
  }
}
export function saveGfx(g: Gfx) {
  try {
    localStorage.setItem('doa.gfx', g);
  } catch {
    /* private mode */
  }
}

/** Dusty filmic grade, vignette and grain, in linear HDR (before tone mapping). */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDust: { value: 0 },
    uNight: { value: 0 },
    uRes: { value: new THREE.Vector2(1280, 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uDust, uNight;
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // vibrance: lift the quieter colours most, leave already-saturated ones alone
      float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
      float sat = (mx - mn) / max(mx, 1e-4);
      c = mix(vec3(l), c, 1.0 + 0.28 * (1.0 - sat) * (1.0 - uNight));
      // split tone: cool teal shadows, warm golden highlights (a sunlit desert's natural contrast)
      float hl = smoothstep(0.05, 0.6, l);
      vec3 tone = mix(vec3(0.9, 0.98, 1.1), vec3(1.07, 1.0, 0.88), hl);
      c *= mix(vec3(1.0), tone, 0.85 * (1.0 - uNight));
      // dust storms turn everything brown
      c *= mix(vec3(1.0), vec3(1.1, 0.94, 0.74), uDust * 0.65);
      // gentle S-curve in log space
      vec3 lc = log2(max(c, vec3(1e-5)));
      lc = (lc + 2.4) * 1.1 - 2.4;
      c = exp2(lc);
      // night: cool moonlight
      c = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))) * vec3(0.72, 0.86, 1.2), 0.4 * uNight);
      vec2 d = vUv - 0.5;
      d.x *= uRes.x / uRes.y;
      c *= 1.0 - 0.22 * smoothstep(0.45, 1.1, length(d));
      float g = hash(vUv * uRes + fract(uTime) * 97.0) - 0.5;
      c *= 1.0 + g * 0.025;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Atmosphere {
  readonly sky = new Sky();
  private composer?: EffectComposer;
  private grade?: ShaderPass;
  private bloom?: UnrealBloomPass;
  private motes: THREE.Points;
  private moteVel: Float32Array;
  readonly horizon = new THREE.Color();
  private t = 0;
  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private camera: THREE.PerspectiveCamera, public gfx: Gfx) {
    this.sky.scale.setScalar(180);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3.6;
    u.rayleigh.value = 2.1;
    u.mieCoefficient.value = 0.0045;
    u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = 0.32; // drifting fair-weather clouds give the sky life
    u.cloudDensity.value = 0.45;
    // the Preetham sky is far brighter than the lit scene: scale it to sit with the land, and cap the sun disc
    // so bloom gets a hot spot, not a white-out
    const sm = this.sky.material as THREE.ShaderMaterial;
    sm.uniforms.uSkyGain = { value: 0.34 };
    sm.fragmentShader = 'uniform float uSkyGain;\n' + sm.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'vec3 sc = texColor * uSkyGain; float pk = max( max( sc.r, sc.g ), sc.b ); sc *= ( 1.0 + pk * 0.06 ) / ( 1.0 + pk * 0.55 ); gl_FragColor = vec4( sc, 1.0 );');
    (this.sky.material as THREE.ShaderMaterial).depthWrite = false;
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    scene.add(this.sky);
    // dust motes: a box of points that travels with the camera and wraps around it
    const N = gfx === 'high' ? 900 : 300;
    const pos = new Float32Array(N * 3);
    this.moteVel = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 16;
      pos[i * 3 + 1] = Math.random() * 5 - 1;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 16;
      this.moteVel[i * 3] = 0.25 + Math.random() * 0.35;
      this.moteVel[i * 3 + 1] = (Math.random() - 0.5) * 0.08;
      this.moteVel[i * 3 + 2] = (Math.random() - 0.5) * 0.15;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    const cx = cv.getContext('2d')!;
    const grd = cx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = grd;
    cx.fillRect(0, 0, 32, 32);
    const sprite = new THREE.CanvasTexture(cv);
    this.motes = new THREE.Points(
      g,
      new THREE.PointsMaterial({ map: sprite, color: 0xffe2b8, size: 0.03, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: true }),
    );
    this.motes.frustumCulled = false;
    scene.add(this.motes);
    if (gfx === 'high') this.buildComposer();
  }

  private buildComposer() {
    const r = this.renderer;
    const size = r.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // ambient occlusion: contact shadow in corners, under eaves, between rocks — depth the flat light lacked
    const ao = new GTAOPass(this.scene, this.camera, size.x, size.y);
    ao.blendIntensity = 0.75;
    ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.2, scale: 1, samples: 12 });
    this.composer.addPass(ao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.18, 0.4, 1.9);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  /** Switch quality live (saved for next time). */
  setGfx(g: Gfx) {
    this.gfx = g;
    saveGfx(g);
    if (g === 'high' && !this.composer) {
      this.buildComposer();
      const s = this.renderer.getSize(new THREE.Vector2());
      this.setSize(s.x, s.y);
    }
    if (g === 'low' && this.composer) {
      this.composer.dispose();
      this.composer = this.grade = this.bloom = undefined;
    }
  }

  setSize(w: number, h: number) {
    this.composer?.setSize(w, h);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    if (this.grade) this.grade.uniforms.uRes.value.set(w, h);
  }

  /** Sun direction (unit, world), daylight 0..1, dust 0..1. Also sets the fog colour to the sky's horizon. */
  update(dt: number, sunDir: THREE.Vector3, daylight: number, dust: number) {
    this.t += dt;
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(sunDir);
    u.turbidity.value = 3.6 + dust * 8;
    u.rayleigh.value = THREE.MathUtils.lerp(2.1, 0.7, dust);
    this.sky.position.copy(this.camera.position);
    // horizon colour for the haze: warm dust by day, amber at dusk, blue-black at night
    const el = Math.max(0, sunDir.y);
    const dusk = THREE.MathUtils.clamp(1 - el * 4, 0, 1) * (daylight > 0.02 ? 1 : 0);
    this.horizon.setRGB(0.68, 0.76, 0.86).lerp(new THREE.Color(0.95, 0.6, 0.36), dusk * 0.8); // blue aerial haze; amber at dusk
    this.horizon.lerp(new THREE.Color(0.55, 0.4, 0.26), dust * 0.9); // a dust storm is ochre-brown, not white
    this.horizon.multiplyScalar(Math.max(0.035, daylight));
    if (daylight < 0.1) this.horizon.lerp(new THREE.Color(0.02, 0.03, 0.06), 1 - daylight * 10);
    const f = this.scene.fog as THREE.Fog | null;
    if (f) f.color.copy(this.horizon);
    // the sky shader goes black at night: a deep blue backdrop carries the stars instead
    this.sky.visible = daylight > 0.01 || sunDir.y > -0.15;
    const night = THREE.MathUtils.clamp(1 - daylight * 6, 0, 1);
    this.renderer.setClearColor(new THREE.Color(0.012, 0.018, 0.04).multiplyScalar(0.6 + 0.4 * night), 1);
    // motes drift with the wind around the camera; visible in sunlight
    const p = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    const a = p.array as Float32Array;
    const c = this.camera.position;
    const wind = 1 + dust * 6;
    for (let i = 0; i < a.length; i += 3) {
      a[i] += this.moteVel[i] * dt * wind;
      a[i + 1] += (this.moteVel[i + 1] + Math.sin(this.t * 0.7 + i) * 0.03) * dt;
      a[i + 2] += this.moteVel[i + 2] * dt * wind;
      // wrap into a 16 m box around the camera
      for (let k = 0; k < 3; k += 2) {
        const o = a[i + k] - (k === 0 ? c.x : c.z);
        if (o > 8) a[i + k] -= 16;
        else if (o < -8) a[i + k] += 16;
      }
      const oy = a[i + 1] - c.y;
      if (oy > 4) a[i + 1] -= 5.5;
      else if (oy < -1.5) a[i + 1] += 5.5;
    }
    p.needsUpdate = true;
    const mm = this.motes.material as THREE.PointsMaterial;
    mm.opacity = (0.18 + dust * 0.6) * daylight;
    mm.color.setRGB(1, 0.88, 0.72).lerp(new THREE.Color(0.75, 0.6, 0.45), dust);
    if (this.grade) {
      this.grade.uniforms.uTime.value = this.t;
      this.grade.uniforms.uDust.value = dust;
      this.grade.uniforms.uNight.value = 1 - THREE.MathUtils.clamp(daylight * 3, 0, 1);
    }
    if (this.bloom) this.bloom.strength = 0.1 + (1 - daylight) * 0.3; // lamps and fire glow at night
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
