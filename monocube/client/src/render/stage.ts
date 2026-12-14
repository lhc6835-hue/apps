// 렌더러, 후처리, 경기장(바닥/기둥/하늘/먼 배경)을 담당해요.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA_RADIUS, BOSS_SCALE, CUBE_HALF } from '../../../shared/constants';
import { BOXES } from '../../../shared/map';
import { GRID } from '../../../shared/boss';
import type { Gfx } from '../gfx';
import { screenFS } from './out';

const NO_RENDER = new URLSearchParams(location.search).has('norender');

export const PALETTE = {
  seam: new THREE.Color(0.55, 0.85, 1.0),
  hot: new THREE.Color(1.0, 0.28, 0.12),
  gold: new THREE.Color(1.0, 0.72, 0.25),
  bg: new THREE.Color(0x05070d),
  /** 지평선 빛: 하늘 아래쪽, 안개, 먼 바닥이 모두 이 색으로 녹아들어요 */
  horizon: new THREE.Color(0.034, 0.052, 0.092),
};

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uCA: { value: 0 },
    uVignette: { value: 0.9 },
    uDamage: { value: 0 },
    uFlash: { value: 0 },
    uDesat: { value: 0 },
    uDanger: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uCA, uVignette, uDamage, uFlash, uDesat, uDanger;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c,c);
      // 색수차: 가장자리일수록, 충격이 클수록 강하게
      vec2 off = c * (0.0025 + uCA * 0.02) * (0.4 + r2 * 3.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      float lum = dot(col, vec3(0.299,0.587,0.114));
      col = mix(col, vec3(lum) * vec3(0.9,0.95,1.1), uDesat);
      // 비네트
      float vig = smoothstep(0.85, 0.15, r2 * uVignette * 2.2);
      col *= mix(0.35, 1.0, vig);
      // 피격: 가장자리 붉게
      float edge = smoothstep(0.08, 0.32, r2);
      col = mix(col, col * 0.4 + vec3(0.9,0.05,0.02) * 0.6, edge * uDamage);
      // 조준당함 경고: 가장자리 붉은 맥동
      col += vec3(1.0,0.1,0.05) * edge * uDanger * (0.16 + 0.12 * sin(uTime * 14.0));
      col += vec3(1.0) * uFlash;
      // 필름 그레인
      col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.01;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  viewScene = new THREE.Scene();
  viewCam: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  final: ShaderPass;
  sun: THREE.DirectionalLight;
  cubeLight: THREE.PointLight;
  floorU = {
    uTime: { value: 0 },
    uCubePos: { value: new THREE.Vector3() },
    uCubeGlow: { value: 1 },
    uWaves: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
    uWarn: { value: 0 },
    /** 격자 폭발: (x 기준, z 기준, 먼저 터지는 쪽, 켜짐) / (경고0, 폭발0, 경고1, 폭발1) */
    uGrid: { value: new THREE.Vector4(0, 0, 0, 0) },
    uGridK: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSeam: { value: PALETTE.seam.clone() },
    uHot: { value: PALETTE.hot.clone() },
    uHorizon: { value: PALETTE.horizon.clone() },
  };
  /** 페이즈 색: 경기장 빛도 천천히 따라가요 */
  seamTarget = PALETTE.seam.clone();
  private skyU = { uTime: { value: 0 }, uHorizon: { value: PALETTE.horizon.clone() }, uPx: { value: 1 } };
  private dust!: THREE.Points;
  private backdrop = new THREE.Group();
  private skyMat!: THREE.ShaderMaterial;
  private stars!: THREE.Points;
  /** 후처리를 모두 끄면 합성 단계 없이 화면에 바로 그려요 (휴대폰에서 가장 큰 절약) */
  private direct = false;
  private gfx: Gfx | null = null;
  /** 자동 해상도가 곱하는 값 (0.7~1) */
  dynRes = 1;
  private overlay: { root: HTMLElement; red: HTMLElement; flash: HTMLElement; dead: HTMLElement } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.95;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;

    this.camera = new THREE.PerspectiveCamera(85, window.innerWidth / window.innerHeight, 0.05, 3200);
    this.viewCam = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.01, 10);

    const pmrem = new THREE.PMREMGenerator(r);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.2;
    this.viewScene.environment = env;
    this.viewScene.environmentIntensity = 0.18;

    this.scene.background = PALETTE.bg.clone();
    this.scene.fog = new THREE.FogExp2(PALETTE.horizon.getHex(THREE.LinearSRGBColorSpace), 0.00105);

    // 조명
    this.scene.add(new THREE.HemisphereLight(0x3a5a99, 0x040506, 0.5));
    const sun = new THREE.DirectionalLight(0xb8c8ff, 1.1);
    sun.position.set(-260, 520, 170);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const sc = sun.shadow.camera;
    sc.left = -330; sc.right = 330; sc.top = 330; sc.bottom = -330; sc.near = 50; sc.far = 1200;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.8;
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.cubeLight = new THREE.PointLight(PALETTE.seam, 3000, 650, 2);
    this.scene.add(this.cubeLight);

    const vl = new THREE.DirectionalLight(0xffffff, 1.1);
    vl.position.set(1, 2, 1.5);
    // 왼쪽 아래에서 비추는 푸르스름한 보조광: 손에 든 무기의 그늘진 옆면도 모양이 읽히게
    const fill = new THREE.DirectionalLight(0x8fb4ff, 0.55);
    fill.position.set(-1.6, 0.4, 0.8);
    this.viewScene.add(vl, fill, new THREE.AmbientLight(0x6080c0, 0.35));

    this.buildSky();
    this.buildFloor();
    this.buildBoxes();
    this.buildBackdrop();
    this.buildDust();

    // 후처리
    const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const vp = new RenderPass(this.viewScene, this.viewCam);
    vp.clear = false;
    vp.clearDepth = true;
    this.composer.addPass(vp);
    this.bloom = new UnrealBloomPass(size, 0.6, 0.4, 1.25);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
  }

  apply(g: Gfx) {
    const prev = this.gfx;
    this.gfx = { ...g };
    // 그림자
    const size = g.shadows === 2 ? 4096 : 2048;
    if (!prev || prev.shadows !== g.shadows) {
      this.renderer.shadowMap.enabled = g.shadows > 0;
      this.sun.castShadow = g.shadows > 0;
      if (this.sun.shadow.mapSize.x !== size) {
        this.sun.shadow.mapSize.set(size, size);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
      this.renderer.shadowMap.needsUpdate = true;
    }
    // 후처리
    this.bloom.enabled = g.bloom;
    this.final.enabled = g.post;
    this.direct = !g.bloom && !g.post;
    // 배경
    this.dust.visible = g.scenery;
    const detail = g.scenery ? 1 : 0;
    if (this.skyMat.defines.DETAIL !== detail) {
      this.skyMat.defines.DETAIL = detail;
      this.skyMat.needsUpdate = true;
    }
    if (!this.direct && this.overlay) this.overlay.root.style.display = 'none';
    this.resize();
  }

  /** 기기 화면 밀도와 설정 배율, 자동 해상도를 합친 실제 픽셀 배율 */
  pixelRatio() {
    const g = this.gfx;
    const scale = g ? g.scale : 1;
    return Math.max(0.3, Math.min(window.devicePixelRatio, scale) * (g?.autoRes ? this.dynRes : 1));
  }

  setDynRes(k: number) {
    const v = Math.max(0.7, Math.min(1, k));
    if (Math.abs(v - this.dynRes) < 0.01) return;
    this.dynRes = v;
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.skyU.uPx.value = pr;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCam.aspect = w / h;
    this.viewCam.updateProjectionMatrix();
  }

  private buildSky() {
    // 은하수 띠: 이 법선에 수직인 큰 원을 따라 하늘을 가로질러요 (가장 높은 곳이 약 45°)
    const bn = new THREE.Vector3(0.3, 0.7, -0.65).normalize();
    const side = new THREE.Vector3().crossVectors(bn, new THREE.Vector3(0, 1, 0)).normalize();
    const upOnBand = new THREE.Vector3(0, 1, 0).addScaledVector(bn, -bn.y).normalize();
    // 은하 중심: 띠 위, 지평선에서 18° 정도 올라온 곳
    const gc = side.clone().multiplyScalar(Math.cos(0.5)).addScaledVector(upOnBand, Math.sin(0.5)).normalize();
    const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;
    // 깔끔한 하늘: 위는 깊은 남색, 지평선으로 내려올수록 은은하게 밝아지는 띠.
    // 얼룩진 성운 대신 아주 부드러운 빛 덩어리 하나와 희미한 은하수 띠만 둬요.
    const geo = new THREE.SphereGeometry(2800, 48, 24);
    const mat = new THREE.ShaderMaterial({
      defines: { DETAIL: 1 },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyU,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
      `,
      fragmentShader: screenFS(/* glsl */ `
        uniform float uTime;
        uniform vec3 uHorizon;
        varying vec3 vDir;
        #if DETAIL == 1
        float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        float n3d(vec3 p){
          vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x), mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x), f.y),
                     mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x), mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x), f.y), f.z);
        }
        float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * n3d(p); p *= 2.07; a *= 0.5; } return s / 0.9375; }
        #endif
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 zenith = vec3(0.0035, 0.0055, 0.013);
          vec3 mid = vec3(0.010, 0.017, 0.036);
          vec3 col = mix(mid, zenith, smoothstep(0.12, 0.85, h));
          // 지평선 띠: 넓고 부드럽게
          col = mix(col, uHorizon, exp(-max(h, 0.0) * 9.0));
          // 한쪽 하늘이 살짝 더 밝은 새벽빛 (차가운 보랏빛)
          vec3 dawnDir = normalize(vec3(-0.55, 0.0, 0.83));
          float dawn = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), dawnDir), 0.0), 3.0) * exp(-max(h, 0.0) * 4.0);
          col += vec3(0.030, 0.034, 0.070) * dawn;
          // ── 은하수
          {
            vec3 BN = ${v3(bn)};
            vec3 GC = ${v3(gc)};
            float t = dot(d, BN);
            float lift = smoothstep(-0.02, 0.32, h);
            float toCore = dot(normalize(d - BN * t), GC);       // 1: 은하 중심, -1: 반대편
            float core = pow(max(toCore, 0.0), 6.0);
            #if DETAIL == 1
            vec3 q = d * 3.2;
            float n1 = fbm(q);
            float n2 = fbm(d * 7.5 + vec3(3.1, 0.0, 1.7));
            float n3 = fbm(d * 22.0 + vec3(0.0, 5.3, 0.0));
            float w = 0.13 + 0.07 * n1 + 0.06 * core;
            float tt = t + (n1 - 0.5) * 0.05;
            float glow = exp(-pow(tt / w, 2.0));
            float clump = mix(0.35, 1.35, smoothstep(0.25, 0.75, n2));
            // 별구름의 자잘한 결
            float grain = 0.75 + 0.6 * smoothstep(0.45, 0.8, n3);
            // 가운데를 따라 흐르는 어두운 먼지띠
            float lane = 1.0 - 0.78 * exp(-pow((tt - (n2 - 0.5) * 0.04) / (0.028 + 0.02 * core), 2.0)) * smoothstep(0.3, 0.65, n1 + 0.2);
            float b = glow * clump * grain * lane;
            #else
            float glow = exp(-pow(t / 0.15, 2.0));
            float b = glow * (1.0 - 0.6 * exp(-pow(t / 0.03, 2.0)));
            #endif
            // 색: 바깥은 푸른빛과 보랏빛, 중심으로 갈수록 따뜻한 복숭아빛
            vec3 cBlue = vec3(0.050, 0.085, 0.20);
            vec3 cViolet = vec3(0.115, 0.060, 0.175);
            vec3 cWarm = vec3(0.30, 0.19, 0.13);
            float vio = 0.5 + 0.5 * sin(toCore * 3.0 + t * 20.0);
            vec3 bc = mix(cBlue, cViolet, vio * 0.55);
            bc = mix(bc, cWarm, core * 0.85);
            col += bc * b * (0.75 + 1.6 * core) * lift;
            // 띠 둘레의 넓고 아주 옅은 후광
            col += vec3(0.010, 0.013, 0.030) * exp(-pow(t / 0.42, 2.0)) * lift;
          }
          // 지평선 아래는 바닥이 녹아드는 색 그대로
          col = mix(col, uHorizon, smoothstep(0.0, -0.06, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `),
    });
    this.skyMat = mat;
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -10;
    this.scene.add(sky);

    // 별: 수는 줄이고, 대부분은 아주 희미하게, 몇 개만 또렷하게
    // 그리고 은하수 띠를 따라 자잘한 별을 더 촘촘하게
    const nSky = 900;
    const nBand = 2600;
    const n = nSky + nBand;
    const pos = new Float32Array(n * 3);
    const info = new Float32Array(n * 2);
    const gauss = () => Math.sqrt(-2 * Math.log(Math.random() + 1e-9)) * Math.cos(Math.random() * 6.283);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      let b: number;
      if (i < nSky) {
        const y = 0.1 + Math.pow(Math.random(), 0.8) * 0.9;
        const th = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(1 - y * y);
        v.set(Math.cos(th) * rr, y, Math.sin(th) * rr);
        b = Math.pow(Math.random(), 3.2);
      } else {
        // 띠 위의 한 점 + 띠 폭만큼 흩뿌림 (중심 쪽에 더 많이)
        let a = Math.random() * Math.PI * 2;
        if (Math.random() < 0.45) a = 0.5 + gauss() * 0.6;
        v.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(upOnBand, Math.sin(a)).addScaledVector(bn, gauss() * 0.075).normalize();
        if (v.y < 0.04) { i--; continue; }
        b = Math.pow(Math.random(), 4.5) * 0.7;
      }
      pos.set([v.x * 2600, v.y * 2600, v.z * 2600], i * 3);
      info.set([b, Math.random() * 6.283], i * 2);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('info', new THREE.BufferAttribute(info, 2));
    const starMat = new THREE.ShaderMaterial({
      uniforms: this.skyU,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime, uPx;
        attribute vec2 info;
        varying float vB;
        void main(){
          float h = normalize(position).y;
          float tw = 0.8 + 0.2 * sin(uTime * (0.6 + info.y * 0.3) + info.y * 9.0);
          vB = (0.25 + info.x * 1.1) * tw * smoothstep(0.1, 0.32, h);
          gl_PointSize = (1.3 + info.x * 1.9) * uPx;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: screenFS(/* glsl */ `
        varying float vB;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(c));
          gl_FragColor = vec4(vec3(0.75, 0.84, 1.0) * vB * a, 1.0);
        }
      `),
    });
    this.stars = new THREE.Points(sg, starMat);
    this.stars.renderOrder = -9;
    this.scene.add(this.stars);
  }

  private buildFloor() {
    // 바닥은 지평선까지 이어지고, 멀어질수록 지평선 빛으로 녹아들어 끝이 보이지 않아요
    const geo = new THREE.CircleGeometry(1400, 160);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.58, metalness: 0.4, fog: false });
    const U = this.floorU;
    const R = ARENA_RADIUS.toFixed(1);
    const FOOT = (CUBE_HALF * 1.2).toFixed(1);
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWPos;
          uniform float uTime, uCubeGlow, uWarn;
          uniform vec3 uCubePos, uSeam, uHot, uHorizon;
          uniform vec4 uGrid, uGridK;
          uniform vec2 uWaves[3];
          float lineAA(float v, float w){ return 1.0 - min(abs(v) / (fwidth(v) * w + 1e-4), 1.0); }
          float gridLine(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec2 p = vWPos.xz;
            float r = length(p);
            float camD = length(vWPos - cameraPosition);
            // 격자는 한 겹만, 경기장 안에서 가까운 곳에만 아주 옅게
            float near = smoothstep(240.0, 30.0, camD) * smoothstep(${R}, ${R} - 60.0, r);
            vec3 em = uSeam * gridLine(p, 24.0) * 0.05 * near;
            // 경기장 테두리: 가는 선 하나와 안쪽으로 번지는 은은한 빛
            em += uSeam * (lineAA(r - ${R}, 1.4) * 0.55 + exp(-pow((${R} - r) / 10.0, 2.0)) * 0.035 * step(r, ${R}));
            // 큐브 발밑 원
            em += uSeam * lineAA(r - ${FOOT}, 1.2) * 0.16;
            // 큐브 아래 빛 웅덩이
            float dc = length(p - uCubePos.xz);
            em += uSeam * uCubeGlow * exp(-dc * dc / (2.0 * ${(CUBE_HALF * 1.1).toFixed(1)} * ${(CUBE_HALF * 1.1).toFixed(1)})) * 0.3;
            // 내려찍기 경고: 큐브 아래 붉은 원
            em += uHot * uWarn * smoothstep(${(CUBE_HALF * 1.2 + 4).toFixed(1)}, ${(CUBE_HALF * 1.2).toFixed(1)}, dc) * (0.6 + 0.4 * sin(uTime * 20.0)) * 1.5;
            em += uHot * uWarn * smoothstep(3.0, 0.0, abs(dc - ${(CUBE_HALF * 1.2 + 2).toFixed(1)})) * 2.0;
            // 격자 폭발: 체스판 한쪽 칸이 깜빡이며 달아오르다 터지고, 이어서 반대쪽 칸
            if (uGrid.w > 0.5 && r < ${R}) {
              vec2 q = (p - uGrid.xy) / ${GRID.cell.toFixed(1)};
              vec2 c = floor(q);
              float first = 1.0 - abs(mod(c.x + c.y, 2.0) - uGrid.z);
              vec2 fq = abs(fract(q) - 0.5);
              float rim = smoothstep(0.43, 0.5, max(fq.x, fq.y));
              float inner = smoothstep(0.5, 0.0, max(fq.x, fq.y));
              vec2 wk = mix(uGridK.zw, uGridK.xy, first);
              float blink = 0.55 + 0.45 * sin(uTime * (10.0 + wk.x * 26.0));
              em += uHot * wk.x * (0.07 + rim * 1.1 + inner * 0.05) * blink;
              em += mix(uHot, vec3(1.0, 0.85, 0.65), 0.45) * wk.y * (0.9 + rim * 2.5);
            }
            // 충격파가 바닥을 훑고 지나감
            for (int i = 0; i < 3; i++) {
              float w = uWaves[i].y;
              if (w > 0.001) em += mix(uHot, vec3(1.0, 0.8, 0.6), 0.3) * w * exp(-pow((dc - uWaves[i].x) / 3.2, 2.0)) * 4.0;
            }
            totalEmissiveRadiance += em;
          }`,
        )
        .replace(
          '#include <tonemapping_fragment>',
          `{
            // 멀리 갈수록 지평선 빛으로 (하늘 아래쪽과 같은 색이라 경계가 안 보여요)
            float camD = length(vWPos - cameraPosition);
            float r = length(vWPos.xz);
            float f = max(1.0 - exp(-pow(camD * 0.00105, 2.0)), smoothstep(700.0, 1350.0, r));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizon, f);
          }
          #include <tonemapping_fragment>`,
        );
    };
    const floor = new THREE.Mesh(geo, mat);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  /** 경기장 물체는 움직이지 않으니 재질별로 하나로 합쳐 그려요 (그리기 호출 수백 번 → 몇 번) */
  private buildBoxes() {
    // 테두리 선은 없애고, 차분한 돌색과 기둥 꼭대기의 빛 한 줄만 남겨요
    const stone = new THREE.MeshStandardMaterial({ color: 0x1d2432, roughness: 0.5, metalness: 0.3 });
    const padMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.8, 1).multiplyScalar(1.8) });
    const solids: THREE.BufferGeometry[] = [];
    const pads: THREE.BufferGeometry[] = [];
    for (const b of BOXES) {
      const sx = b.max[0] - b.min[0];
      const sy = b.max[1] - b.min[1];
      const sz = b.max[2] - b.min[2];
      const cx = (b.min[0] + b.max[0]) / 2;
      const cz = (b.min[2] + b.max[2]) / 2;
      const g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate(cx, sy / 2, cz);
      solids.push(g);
      if (b.kind === 'pillar') {
        const pad = new THREE.PlaneGeometry(sx * 0.7, 0.12);
        pad.rotateX(-Math.PI / 2);
        pad.translate(cx, sy + 0.02, cz);
        pads.push(pad);
      }
    }
    const m = new THREE.Mesh(mergeGeometries(solids), stone);
    m.castShadow = true;
    m.receiveShadow = true;
    this.scene.add(m);
    if (pads.length) this.scene.add(new THREE.Mesh(mergeGeometries(pads), padMat));
    for (const g of [...solids, ...pads]) g.dispose();
  }

  private buildBackdrop() {
    // 경기장을 멀리서 둘러싼 계단식 원형 관중석(테라스).
    // 가로로 겹친 띠가 안개 속에서 차례로 옅어지며 공간의 규모를 보여줘요.
    const mat = new THREE.MeshStandardMaterial({ color: 0x0d121c, roughness: 0.85, metalness: 0.15 });
    const tiers: [number, number][] = [[760, 16], [860, 44], [980, 86], [1120, 140]];
    const pts: THREE.Vector2[] = [new THREE.Vector2(tiers[0][0] - 60, -4)];
    let px = tiers[0][0] - 60;
    for (const [r, h] of tiers) {
      pts.push(new THREE.Vector2(px, h), new THREE.Vector2(r, h));
      px = r;
    }
    pts.push(new THREE.Vector2(1300, 140), new THREE.Vector2(1300, -4));
    const lathe = new THREE.LatheGeometry(pts, 128);
    mat.side = THREE.DoubleSide;
    mat.flatShading = true;
    // 각 단 윗모서리를 따라 흐르는 가는 빛줄: 선 물체 대신 셰이더로 그려서
    // 아주 멀어도 끊기지 않고 늘 1픽셀 정도로 또렷해요
    const hs = tiers.map(([, h]) => h.toFixed(1));
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSeam = this.floorU.uSeam;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying float vVert;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz; vVert = 1.0 - abs(normal.y);',
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying float vVert; uniform vec3 uSeam;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float y = vWPos.y;
            float e = 0.0;
            ${hs.map((h) => `e = max(e, 1.0 - min(abs(y - (${h} - 0.6)) / (fwidth(y) * 1.2 + 1e-4), 1.0));`).join(' ')}
            totalEmissiveRadiance += uSeam * e * 0.6;
          }`,
        );
    };
    const terr = new THREE.Mesh(lathe, mat);
    this.backdrop.add(terr);

    this.scene.add(this.backdrop);
  }

  private buildDust() {
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 320;
      pos.set([Math.cos(a) * r, Math.random() * 60 * BOSS_SCALE * 0.6, Math.sin(a) * r], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({
      color: new THREE.Color(0.6, 0.8, 1).multiplyScalar(1.4),
      size: 0.1,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(g, m);
    this.scene.add(this.dust);
  }

  update(time: number, dt: number) {
    this.skyU.uTime.value = time;
    this.floorU.uTime.value = time;
    this.floorU.uSeam.value.lerp(this.seamTarget, Math.min(1, dt * 2.5));
    this.dust.rotation.y += dt * 0.006;
    this.dust.position.y = Math.sin(time * 0.1) * 1.5;
    // 하늘과 별은 카메라를 따라다녀요 (먼 배경이 걸어가도 다가오지 않게)
    this.stars.position.copy(this.camera.position);
  }

  render() {
    // 네트워크 테스트 봇(?norender=1)은 그리기를 건너뛰어 CPU를 아껴요
    if (NO_RENDER) return;
    if (!this.direct) {
      this.composer.render();
      return;
    }
    // 바로 그리기: 장면 → 손에 든 무기(깊이만 지우고 위에)
    const r = this.renderer;
    r.setRenderTarget(null);
    r.autoClear = true;
    r.render(this.scene, this.camera);
    r.autoClear = false;
    r.clearDepth();
    r.render(this.viewScene, this.viewCam);
    r.autoClear = true;
    this.drawOverlay();
  }

  /** 후처리를 끄면 피격·경고·섬광 같은 화면 효과를 가벼운 HTML 층으로 대신해요 */
  private drawOverlay() {
    if (!this.overlay) {
      const root = document.createElement('div');
      root.id = 'fxov';
      root.innerHTML = '<i class="red"></i><i class="flash"></i><i class="dead"></i>';
      document.body.insertBefore(root, document.getElementById('dmg-layer'));
      this.overlay = { root, red: root.querySelector('.red')!, flash: root.querySelector('.flash')!, dead: root.querySelector('.dead')! };
    }
    const u = this.final.uniforms;
    const red = Math.min(1, Math.max(u.uDamage.value, u.uDanger.value * (0.55 + 0.45 * Math.sin(u.uTime.value * 14))));
    const flash = Math.min(1, u.uFlash.value);
    const dead = Math.min(1, u.uDesat.value);
    const o = this.overlay;
    const on = red > 0.01 || flash > 0.01 || dead > 0.01;
    o.root.style.display = on ? 'block' : 'none';
    if (!on) return;
    o.red.style.opacity = red.toFixed(3);
    o.flash.style.opacity = flash.toFixed(3);
    o.dead.style.opacity = dead.toFixed(3);
  }
}
