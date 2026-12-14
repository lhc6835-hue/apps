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
import type { Gfx } from '../gfx';
import { screenFS } from './out';

const NO_RENDER = new URLSearchParams(location.search).has('norender');

export const PALETTE = {
  seam: new THREE.Color(0.55, 0.85, 1.0),
  hot: new THREE.Color(1.0, 0.28, 0.12),
  gold: new THREE.Color(1.0, 0.72, 0.25),
  bg: new THREE.Color(0x05070d),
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
      col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.025;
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
    uSeam: { value: PALETTE.seam.clone() },
    uHot: { value: PALETTE.hot.clone() },
  };
  private skyU = { uTime: { value: 0 } };
  private dust!: THREE.Points;
  private monoliths: THREE.Mesh[] = [];
  private backdrop = new THREE.Group();
  private skyMat!: THREE.ShaderMaterial;
  private floaters = new THREE.Group();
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
    this.scene.fog = new THREE.FogExp2(0x070a12, 0.0017);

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
    this.floaters.visible = g.scenery;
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
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCam.aspect = w / h;
    this.viewCam.updateProjectionMatrix();
  }

  private buildSky() {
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
        varying vec3 vDir;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        float n3(vec3 p){
          vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x), mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x), f.y),
                     mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x), mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x), f.y), f.z);
        }
        float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*n3(p); p*=2.03; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(vec3(0.035,0.05,0.085), vec3(0.006,0.008,0.016), smoothstep(-0.02, 0.55, h));
          #if DETAIL == 1
          float n = fbm(d * 2.6 + vec3(uTime * 0.004, 0.0, 0.0));
          float n2 = fbm(d * 5.0 - vec3(0.0, uTime * 0.003, 0.0));
          col += vec3(0.07,0.1,0.22) * pow(n, 3.2) * 1.6 * smoothstep(-0.1, 0.5, h);
          col += vec3(0.16,0.06,0.18) * pow(n2, 5.0) * 0.9 * smoothstep(0.0, 0.6, h);
          #else
          // 가벼운 하늘: 성운 대신 은은한 띠 하나
          col += vec3(0.05,0.07,0.16) * smoothstep(0.5, 0.0, abs(d.x * 0.6 + d.z * 0.8 - 0.1)) * smoothstep(-0.1, 0.5, h) * 0.5;
          #endif
          // 지평선 아래 어두운 안개
          col = mix(col, vec3(0.028,0.04,0.07), smoothstep(0.05, -0.2, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `),
    });
    this.skyMat = mat;
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -10;
    this.scene.add(sky);

    // 별
    const n = 2200;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.05;
      const rr = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * rr * 2600, y * 2600, Math.sin(th) * rr * 2600], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ color: 0xbfd4ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.scene.add(stars);
  }

  private buildFloor() {
    const geo = new THREE.CircleGeometry(620, 220);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x0c1018, roughness: 0.6, metalness: 0.35 });
    const U = this.floorU;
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
          uniform vec3 uCubePos, uSeam, uHot;
          uniform vec2 uWaves[3];
          float gridLine(vec2 p, float s){ vec2 q = p / s; vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q); return 1.0 - min(min(g.x, g.y), 1.0); }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec2 p = vWPos.xz;
            float r = length(p);
            float fade = smoothstep(420.0, 60.0, r);
            vec3 em = uSeam * (gridLine(p, 4.0) * 0.04 + gridLine(p, 24.0) * 0.14 + gridLine(p, 96.0) * 0.12) * fade;
            float rq = r / 48.0;
            float ring = 1.0 - min(abs(fract(rq - 0.5) - 0.5) / fwidth(rq), 1.0);
            em += uSeam * ring * 0.06 * fade;
            // 경기장 경계선
            em += uHot * smoothstep(1.2, 0.0, abs(r - ${ARENA_RADIUS.toFixed(1)})) * 0.9;
            // 큐브 아래 빛 웅덩이
            float dc = length(p - uCubePos.xz);
            em += uSeam * uCubeGlow * exp(-dc * dc / (2.0 * ${(CUBE_HALF * 1.1).toFixed(1)} * ${(CUBE_HALF * 1.1).toFixed(1)})) * 0.3;
            // 내려찍기 경고: 큐브 아래 붉은 원
            em += uHot * uWarn * smoothstep(${(CUBE_HALF * 1.2 + 4).toFixed(1)}, ${(CUBE_HALF * 1.2).toFixed(1)}, dc) * (0.6 + 0.4 * sin(uTime * 20.0)) * 1.5;
            // 경고 원 테두리
            em += uHot * uWarn * smoothstep(3.0, 0.0, abs(dc - ${(CUBE_HALF * 1.2 + 2).toFixed(1)})) * 2.0;
            // 충격파가 바닥을 훑고 지나감
            for (int i = 0; i < 3; i++) {
              float w = uWaves[i].y;
              if (w > 0.001) em += mix(uHot, vec3(1.0, 0.8, 0.6), 0.3) * w * exp(-pow((dc - uWaves[i].x) / 3.2, 2.0)) * 4.0;
            }
            totalEmissiveRadiance += em;
          }`,
        );
    };
    const floor = new THREE.Mesh(geo, mat);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  /** 경기장 물체는 움직이지 않으니 재질별로 하나로 합쳐 그려요 (그리기 호출 수백 번 → 몇 번) */
  private buildBoxes() {
    const stone = new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.55, metalness: 0.4 });
    const edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.35, 0.6, 0.9).multiplyScalar(1.6) });
    const padMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.8, 1).multiplyScalar(2.2) });
    const solids: THREE.BufferGeometry[] = [];
    const edges: THREE.BufferGeometry[] = [];
    const pads: THREE.BufferGeometry[] = [];
    for (const b of BOXES) {
      const sx = b.max[0] - b.min[0];
      const sy = b.max[1] - b.min[1];
      const sz = b.max[2] - b.min[2];
      const cx = (b.min[0] + b.max[0]) / 2;
      const cz = (b.min[2] + b.max[2]) / 2;
      const g = new THREE.BoxGeometry(sx, sy, sz);
      const e = new THREE.EdgesGeometry(g);
      e.scale(1.004, 1.004, 1.004);
      e.translate(cx, sy / 2, cz);
      g.translate(cx, sy / 2, cz);
      solids.push(g);
      edges.push(e);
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
    this.scene.add(m, new THREE.LineSegments(mergeGeometries(edges), edgeMat));
    if (pads.length) this.scene.add(new THREE.Mesh(mergeGeometries(pads), padMat));
    for (const g of [...solids, ...edges, ...pads]) g.dispose();
  }

  private buildBackdrop() {
    // 멀리 서 있는 거대한 검은 기둥/큐브들: 공간의 규모감을 줘요.
    // 서 있는 기둥은 하나로 합치고, 떠서 도는 큐브만 따로 그려요
    const mat = new THREE.MeshStandardMaterial({ color: 0x0a0d14, roughness: 0.8, metalness: 0.2 });
    const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.25, 0.45, 0.8).multiplyScalar(0.9), transparent: true, opacity: 0.55 });
    const solids: THREE.BufferGeometry[] = [];
    const edges: THREE.BufferGeometry[] = [];
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
      const r = 800 + Math.random() * 700;
      const floating = i % 3 === 0;
      const s = (floating ? 30 + Math.random() * 40 : 24 + Math.random() * 30) * 2.5;
      const h = floating ? s : (60 + Math.random() * 220) * 2.5;
      const g = new THREE.BoxGeometry(s, h, s);
      if (floating) {
        const m = new THREE.Mesh(g, mat);
        m.position.set(Math.cos(a) * r, 200 + Math.random() * 400, Math.sin(a) * r);
        m.rotation.set(Math.random(), Math.random(), Math.random());
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), lineMat));
        m.userData.spin = (Math.random() - 0.5) * 0.04;
        this.floaters.add(m);
        this.monoliths.push(m);
      } else {
        M.compose(new THREE.Vector3(Math.cos(a) * r, h / 2 - 25, Math.sin(a) * r), Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI), new THREE.Vector3(1, 1, 1));
        const e = new THREE.EdgesGeometry(g);
        g.applyMatrix4(M);
        e.applyMatrix4(M);
        solids.push(g);
        edges.push(e);
      }
    }
    this.backdrop.add(new THREE.Mesh(mergeGeometries(solids), mat), new THREE.LineSegments(mergeGeometries(edges), lineMat));
    for (const g of [...solids, ...edges]) g.dispose();
    this.backdrop.add(this.floaters);
    this.scene.add(this.backdrop);
  }

  private buildDust() {
    const n = 4000;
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
      size: 0.12,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dust = new THREE.Points(g, m);
    this.scene.add(this.dust);
  }

  update(time: number, dt: number) {
    this.skyU.uTime.value = time;
    this.floorU.uTime.value = time;
    this.dust.rotation.y += dt * 0.006;
    this.dust.position.y = Math.sin(time * 0.1) * 1.5;
    if (this.floaters.visible) for (const m of this.monoliths) {
      if (m.userData.spin) {
        m.rotation.x += m.userData.spin * dt;
        m.rotation.y += m.userData.spin * 0.7 * dt;
      }
    }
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
