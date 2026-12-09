import {useEffect, useMemo, useRef} from 'react';
import type {MutableRefObject, RefObject} from 'react';
import {Canvas, useFrame, useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {computeThickness, describeHz, drawGuides, emptyFrames, followFundamental, followTurn, guidesKey, HALF_RING, INNER, MARGIN, minFrequency, newFollower, PALETTE, readFrames, weightsDb} from './display.ts';
import type {Frames} from './display.ts';
import type {ColorFunction, SpiralVisualizerProps} from './frame.ts';
import {consumeViewReset, readSpaceMouse, resumeSpaceMouse} from './spaceMouse.ts';
import {StereoView} from './stereo.tsx';

// The flat spiral at z = 0, with its recent past extruded behind it. Each mark keeps
// its angle, radius, thickness, and color, so a held note draws a straight fin and a
// glide or vibrato draws a curve. The trail is drawn as solid ribbons or as particles.

const DEPTH = 2.4; // default trail length in units of the spiral's outer radius
const GUIDE_PIXELS = 1024;
const GUIDE_SCALE = 1.6; // guide texture pixels per CSS pixel, so labels match the flat view
const CAMERA: [number, number, number] = [1.7, 1.0, 3.3];
const TARGET: [number, number, number] = [0.1, -0.05, -0.6];
const FOV = 45; // default vertical field of view, in degrees
const FAR = 40;

// Both shaders read each vertex's (column, age) from `position.xy` and look its level up
// in the scrolling history texture, so the geometry never changes after it is built.
const shared = /* glsl */ `
  uniform sampler2D uHistory;
  uniform sampler2D uColors;
  uniform float uHead;
  uniform float uFraction;
  uniform float uRows;
  uniform float uCols;
  uniform float uColsPerOctave;
  uniform float uOctaves;
  uniform float uOffset;
  uniform float uInner;
  uniform float uTurn;
  uniform float uHalf;
  uniform float uDepth;
  varying float vThickness;
  varying float vConstancy;
  varying float vAge;
  varying vec3 vColor;

  vec4 readHistory(float row) {
    vec4 history = texture2D(uHistory, vec2((position.x + 0.5) / uCols, (row + 0.5) / uRows));
    vThickness = history.r;
    vConstancy = history.g;
    vAge = position.y / uRows;
    vColor = texture2D(uColors, vec2((position.x + 0.5) / uCols, 0.5)).rgb;
    return history;
  }

  // The newest row is live at z = 0; older rows slide back smoothly between steps.
  vec4 place(float column, float offset, float age) {
    float octave = column / uColsPerOctave + uOffset;
    float angle = 6.28318530718 * octave;
    float radius = uInner + (1.0 - uInner) * octave / uOctaves + offset;
    float z = -max(0.0, age - 1.0 + uFraction) / uRows * uDepth;
    return modelViewMatrix * vec4(uTurn * radius * sin(angle), radius * cos(angle), z, 1.0);
  }
`;

const shade = /* glsl */ `
  uniform float uGrey;
  uniform float uAlphaFloor;
  uniform float uBoth;
  varying float vThickness;
  varying float vConstancy;
  varying float vAge;
  varying vec3 vColor;

  vec4 shadeMark() {
    float constancy = mix(1.0, vConstancy, uBoth);
    vec3 color = mix(vec3(uGrey), vColor, constancy);
    float alpha = (uAlphaFloor + (1.0 - uAlphaFloor) * vThickness) * mix(1.0, 0.45 + 0.55 * constancy, uBoth);
    return vec4(color, alpha * (1.0 - 0.8 * vAge));
  }
`;

// Ribbons: position.z is the wall (-1 inner, +1 outer); +-2 marks the front face.
const ribbonVertex = /* glsl */ `
  ${shared}
  varying float vShade;

  void main() {
    vec4 history = readHistory(mod(uHead - position.y + uRows, uRows));
    vShade = abs(position.z) > 1.5 ? 1.0 : (position.z > 0.0 ? 0.85 : 0.6);
    gl_Position = projectionMatrix * place(position.x, sign(position.z) * uHalf * history.r, position.y);
  }
`;

const ribbonFragment = /* glsl */ `
  ${shade}
  uniform vec3 uBackground;
  varying float vShade;

  void main() {
    if (vThickness < 0.02) discard;
    vec4 mark = shadeMark();
    gl_FragColor = vec4(mix(uBackground, mark.rgb, mark.a * vShade), 1.0);
  }
`;

// Particles: one per column and time step, scattered within its cell and across the
// mark's thickness. The scatter is seeded by the history row, so a particle keeps its
// place as it ages.
const particleVertex = /* glsl */ `
  ${shared}
  uniform float uPointScale;
  uniform float uPointSize;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    float row = mod(uHead - position.y + uRows, uRows);
    vec4 history = readHistory(row);
    vec2 seed = vec2(position.x, row);
    vec4 view = place(
      position.x + hash(seed) - 0.5,
      (2.0 * hash(seed + 17.0) - 1.0) * uHalf * history.r,
      position.y + hash(seed + 41.0)
    );
    gl_Position = projectionMatrix * view;
    gl_PointSize = history.r < 0.02 ? 0.0 : uPointScale * uPointSize * (0.4 + 0.6 * history.r) / -view.z;
  }
`;

const particleFragment = /* glsl */ `
  ${shade}
  uniform float uOpacity;
  uniform float uPigment;

  void main() {
    if (vThickness < 0.02) discard;
    vec2 offset = 2.0 * gl_PointCoord - 1.0;
    float soft = 1.0 - dot(offset, offset);
    if (soft <= 0.0) discard;
    vec4 mark = shadeMark();
    // Faint marks get faint particles, so the noise floor does not show as speckle.
    float alpha = min(1.0, mark.a * smoothstep(0.02, 0.25, vThickness) * soft * soft * uOpacity);
    // Light added to a dark ground, or pigment that filters a light one (blended by multiplying).
    gl_FragColor = vec4(mix(mark.rgb * alpha, mix(vec3(1.0), mark.rgb, alpha), uPigment), 1.0);
  }
`;

type Live = SpiralVisualizerProps;

/** Source bins per trail column, for a column of about `cents`. */
const strideFor = (frames: Frames, cents: number) => Math.max(1, Math.round(cents * frames.binsPerOctave / 1200));

type Trail = {
  key: string;
  bins: number;
  stride: number;
  rows: number;
  cols: number;
  particles: boolean;
  object: (THREE.Mesh | THREE.Points) & {geometry: THREE.BufferGeometry; material: THREE.ShaderMaterial};
  history: Uint8Array;
  historyTexture: THREE.DataTexture;
  colorTexture: THREE.DataTexture;
  thickness: Float32Array;
  weights: Float32Array;
  weightsKey: string;
  colorsKey: string;
  color?: ColorFunction;
  focus: Float32Array;
  head: number;
  sinceStep: number;
};

const srgb = (hex: string) => {
  const value = parseInt(hex.slice(1), 16);
  return new THREE.Vector3((value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255);
};

const trailKey = (frames: Frames, p: Live) =>
  [frames.binCount, frames.binsPerOctave, strideFor(frames, p.trail.pitchStepCents), p.trail.timeSteps, p.mode].join('|');

function ribbonGeometry(cols: number, rows: number) {
  const surface = cols * rows;
  const cap = surface * 2;
  const position = new Float32Array((cap + cols * 2) * 3);
  const put = (i: number, column: number, age: number, side: number) => {
    position[i * 3] = column;
    position[i * 3 + 1] = age;
    position[i * 3 + 2] = side;
  };
  // Inner and outer walls of each fin, then the front face: the flat view's marks.
  for (let s = 0; s < 2; s++) {
    for (let a = 0; a < rows; a++) {
      for (let b = 0; b < cols; b++) put(s * surface + a * cols + b, b, a, s ? 1 : -1);
    }
    for (let b = 0; b < cols; b++) put(cap + s * cols + b, b, 0, s ? 2 : -2);
  }
  const index = new Uint32Array(((cols - 1) * (rows - 1) * 4 + (cols - 1) * 2) * 3);
  let n = 0;
  const quad = (a: number, b: number, c: number, d: number) => {
    index[n++] = a; index[n++] = b; index[n++] = c;
    index[n++] = b; index[n++] = d; index[n++] = c;
  };
  for (let s = 0; s < 2; s++) {
    for (let a = 0; a < rows - 1; a++) {
      for (let b = 0; b < cols - 1; b++) {
        const i = s * surface + a * cols + b;
        quad(i, i + 1, i + cols, i + cols + 1);
      }
    }
  }
  for (let b = 0; b < cols - 1; b++) quad(cap + b, cap + b + 1, cap + cols + b, cap + cols + b + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

function particleGeometry(cols: number, rows: number) {
  const position = new Float32Array(cols * rows * 3);
  for (let a = 0; a < rows; a++) {
    for (let b = 0; b < cols; b++) {
      position[(a * cols + b) * 3] = b;
      position[(a * cols + b) * 3 + 1] = a;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  return geometry;
}

function buildTrail(frames: Frames, p: Live): Trail {
  const bins = frames.binCount;
  const stride = strideFor(frames, p.trail.pitchStepCents);
  const rows = p.trail.timeSteps;
  const particles = p.mode === 'particles';
  const cols = Math.ceil(bins / stride);

  const history = new Uint8Array(cols * rows * 2);
  const historyTexture = new THREE.DataTexture(history, cols, rows, THREE.RGFormat, THREE.UnsignedByteType);
  const colorTexture = new THREE.DataTexture(new Uint8Array(cols * 4), cols, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  for (const texture of [historyTexture, colorTexture]) {
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
  }

  const material = new THREE.ShaderMaterial({
    vertexShader: particles ? particleVertex : ribbonVertex,
    fragmentShader: particles ? particleFragment : ribbonFragment,
    side: THREE.DoubleSide,
    uniforms: {
      uHistory: {value: historyTexture},
      uColors: {value: colorTexture},
      uHead: {value: 0},
      uFraction: {value: 0},
      uRows: {value: rows},
      uCols: {value: cols},
      uColsPerOctave: {value: frames.binsPerOctave / stride},
      uOctaves: {value: 8},
      uOffset: {value: 0},
      uInner: {value: INNER},
      uTurn: {value: 1},
      uHalf: {value: 0},
      uDepth: {value: DEPTH},
      uBackground: {value: new THREE.Vector3()},
      uGrey: {value: 0.4},
      uAlphaFloor: {value: 0.25},
      uBoth: {value: 0},
      uPointScale: {value: 1},
      uPointSize: {value: 0.05},
      uOpacity: {value: 0.5},
      uPigment: {value: 0},
    },
  });
  if (particles) {
    // Particles blend with whatever is behind them, in any order, so depth is ignored.
    material.transparent = true;
    material.depthTest = false;
    material.depthWrite = false;
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrcAlpha = THREE.ZeroFactor;
    material.blendDstAlpha = THREE.OneFactor;
  }
  const object = particles
    ? new THREE.Points(particleGeometry(cols, rows), material)
    : new THREE.Mesh(ribbonGeometry(cols, rows), material);
  object.frustumCulled = false; // positions are computed in the shader
  object.renderOrder = 1; // after the guides
  return {
    key: trailKey(frames, p), bins, stride, rows, cols, particles, object, history, historyTexture, colorTexture,
    thickness: new Float32Array(bins), focus: new Float32Array(bins), weights: new Float32Array(bins), weightsKey: '', colorsKey: '', head: 0, sinceStep: 0,
  };
}

function disposeTrail(trail: Trail) {
  trail.object.geometry.dispose();
  trail.object.material.dispose();
  trail.historyTexture.dispose();
  trail.colorTexture.dispose();
}

const MIN_DISTANCE = 0.6;
const MAX_DISTANCE = 9;

function Controls({live, spiral}: {live: MutableRefObject<Live>; spiral: RefObject<THREE.Group>}) {
  const {camera, gl} = useThree();
  const controls = useRef<OrbitControls>();
  const mouse = useMemo(() => ({
    input: new Float32Array(6),
    axes: new Float32Array(6), // smoothed input: the current velocity
    move: new THREE.Vector3(),
    turn: new THREE.Vector3(),
    rotation: new THREE.Quaternion(),
  }), []);
  useEffect(() => void resumeSpaceMouse(), []);
  useEffect(() => {
    const next = new OrbitControls(camera, gl.domElement);
    next.target.set(...TARGET);
    next.enableDamping = true;
    next.minDistance = MIN_DISTANCE;
    next.maxDistance = MAX_DISTANCE;
    next.update();
    controls.current = next;
    return () => next.dispose();
  }, [camera, gl]);
  useFrame((_, delta) => {
    const orbit = controls.current;
    const object = spiral.current;
    if (!orbit || !object) return;
    const consumed = consumeViewReset();
    if (consumed) {
      object.position.set(0, 0, 0);
      object.quaternion.identity();
      camera.position.set(...CAMERA);
      orbit.target.set(...TARGET);
      // The starting position is for the default angle; the block below dollies it to the current one.
      if (camera instanceof THREE.PerspectiveCamera) camera.fov = FOV;
    }
    // Field of view. The camera dollies with the angle, so the spiral keeps its size on screen and
    // only the perspective changes: a narrow angle from far away is flat, a wide one up close is deep.
    // (A stereo view has no Controls and aims its own cameras.)
    const fov = live.current.fov ?? FOV;
    if (camera instanceof THREE.PerspectiveCamera && camera.fov !== fov) {
      const halfTan = (degrees: number) => Math.tan(degrees * Math.PI / 360);
      camera.position.sub(orbit.target).multiplyScalar(halfTan(camera.fov) / halfTan(fov)).add(orbit.target);
      const reach = halfTan(FOV) / halfTan(fov);
      orbit.minDistance = MIN_DISTANCE * reach;
      orbit.maxDistance = MAX_DISTANCE * reach;
      camera.far = FAR * Math.max(1, reach);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const {input, axes, move, turn, rotation} = mouse;
    if (consumed) axes.fill(0);
    if (!readSpaceMouse(input)) input.fill(0);
    // Inertia: velocity eases toward the puck's position, so motion builds up smoothly
    // and coasts to a stop after the puck is released.
    const step = Math.min(delta, 0.1);
    const inertia = live.current.mouse3d.inertia;
    const blend = inertia > 0 ? 1 - Math.exp(-step / inertia) : 1;
    let moving = false;
    for (let i = 0; i < 6; i++) {
      axes[i] += (input[i] - axes[i]) * blend;
      if (Math.abs(axes[i]) < 1e-3) axes[i] = 0;
      else moving = true;
    }
    if (moving) {
      // All six axes of a 3D mouse are applied to the spiral's own transform, so roll
      // works and the mouse's orbit controls are left alone. In spiral mode the spiral
      // follows the puck, turning about its own centre. In camera mode the camera should
      // follow the puck instead; since nothing else is in the scene, that is drawn as the
      // opposite motion of the spiral, turning about the camera.
      const m = live.current.mouse3d;
      // Device axes are x right, y toward the user, z down; camera axes are x right,
      // y up, z toward the viewer.
      move.set(
        m.invertX ? -axes[0] : axes[0],
        m.invertY ? axes[2] : -axes[2],
        m.invertZ ? -axes[1] : axes[1],
      );
      turn.set(
        m.invertTilt ? -axes[3] : axes[3],
        m.invertYaw ? axes[5] : -axes[5],
        m.invertRoll ? -axes[4] : axes[4],
      );
      const reach = Math.max(1, camera.position.distanceTo(object.position));
      move.multiplyScalar(reach * 0.7 * m.moveSpeed * step).applyQuaternion(camera.quaternion);
      const angle = turn.length() * 2 * m.rotateSpeed * step;
      if (angle > 0) rotation.setFromAxisAngle(turn.normalize().applyQuaternion(camera.quaternion), angle);
      else rotation.identity();
      if (m.mode === 'camera') {
        rotation.invert();
        object.position.sub(camera.position).applyQuaternion(rotation).add(camera.position).sub(move);
      } else {
        object.position.add(move);
      }
      object.quaternion.premultiply(rotation);
    }
    orbit.update();
  });
  return null;
}

function Scene({live, readout}: {live: MutableRefObject<Live>; readout: RefObject<HTMLDivElement>}) {
  const group = useRef<THREE.Group>(null);
  const scene = useThree(state => state.scene);
  const background = useRef('');
  const trail = useRef<Trail>();
  const lastReadout = useRef(0);
  const scratch = useMemo(emptyFrames, []);
  const follower = useMemo(newFollower, []);

  const guides = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = GUIDE_PIXELS;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const size = GUIDE_PIXELS / (GUIDE_PIXELS / 2 - MARGIN * GUIDE_SCALE);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false}),
    );
    mesh.position.z = -0.002; // just behind the front face, so marks cover spokes as in the flat view
    return {canvas, texture, mesh, key: '', size};
  }, []);

  useEffect(() => () => {
    guides.mesh.geometry.dispose();
    guides.mesh.material.dispose();
    guides.texture.dispose();
    if (trail.current) disposeTrail(trail.current);
    trail.current = undefined;
  }, [guides]);

  useFrame(({clock, size, viewport, camera}, delta) => {
    const p = live.current;
    const {frozen, theme} = p;
    const palette = PALETTE[theme];
    if (background.current !== palette.background) {
      scene.background = new THREE.Color(palette.background);
      background.current = palette.background;
    }

    // Following sets are drawn where the last frame's sound put them.
    const follow = followTurn(follower, p.landmarks);
    const key = guidesKey(p.range, p.landmarks, theme, p.counterclockwise, follow);
    if (key !== guides.key) {
      drawGuides(guides.canvas.getContext('2d')!, GUIDE_PIXELS, GUIDE_SCALE, p.range, p.landmarks, theme, true, p.counterclockwise, follow);
      guides.texture.needsUpdate = true;
      guides.key = key;
    }

    const frames = readFrames(p.sources, scratch);
    if (!frames) {
      if (trail.current) trail.current.object.visible = false;
      if (readout.current) readout.current.textContent = '';
      return;
    }
    if (trail.current?.key !== trailKey(frames, p)) {
      if (trail.current) {
        group.current!.remove(trail.current.object);
        disposeTrail(trail.current);
      }
      trail.current = buildTrail(frames, p);
      group.current!.add(trail.current.object);
    }
    const t = trail.current;
    t.object.visible = true;
    const {cols, rows, stride, history, thickness, focus} = t;
    // Where the source's grid starts within the visualizer's range, in octaves.
    const offset = Math.log2(frames.minFrequency / minFrequency(p.range));

    const weightsKey = JSON.stringify([p.level.aWeighting, frames.minFrequency]);
    if (weightsKey !== t.weightsKey) {
      t.weights = weightsDb(frames, p.level.aWeighting);
      t.weightsKey = weightsKey;
    }
    const colorsKey = JSON.stringify([theme, p.range.octavesBelow, offset]);
    if (colorsKey !== t.colorsKey || t.color !== p.color) {
      t.color = p.color;
      const data = t.colorTexture.image.data as Uint8Array;
      for (let c = 0; c < cols; c++) {
        const color = p.color(offset + c * stride / frames.binsPerOctave - p.range.octavesBelow, theme);
        data.set(color, c * 4);
        data[c * 4 + 3] = 255;
      }
      t.colorTexture.needsUpdate = true;
      t.colorsKey = colorsKey;
    }

    if (!frozen) {
      const interval = p.trail.seconds / rows;
      t.sinceStep += delta;
      if (t.sinceStep >= interval) {
        // After a stall, step once rather than racing to catch up.
        t.sinceStep = t.sinceStep >= 2 * interval ? 0 : t.sinceStep - interval;
        t.head = (t.head + 1) % rows;
      }
      // The head row is rewritten every frame, so the front face stays live.
      const peak = computeThickness(frames, p.level, t.weights, thickness, focus);
      if (p.landmarks.some(set => set.follows)) followFundamental(follower, thickness, frames, p.range, performance.now());
      const both = p.level.show === 'both';
      const head = t.head * cols * 2;
      for (let c = 0; c < cols; c++) {
        const start = c * stride;
        const end = Math.min(start + stride, t.bins);
        let best = start;
        for (let k = start + 1; k < end; k++) if (thickness[k] > thickness[best]) best = k;
        history[head + c * 2] = thickness[best] * 255;
        history[head + c * 2 + 1] = both ? focus[best] * 255 : 255;
      }
      t.historyTexture.needsUpdate = true;

      if (readout.current && clock.elapsedTime - lastReadout.current > 0.12) {
        lastReadout.current = clock.elapsedTime;
        readout.current.textContent = peak < 0 ? '' : (p.describe ?? describeHz)(frames.minFrequency * 2 ** (peak / frames.binsPerOctave));
      }
    }

    const material = t.object.material;
    const uniforms = material.uniforms;
    if (t.particles) {
      // Additive light on the dark canvas; on the light one, multiply, as layered pigment would.
      const pigment = theme === 'light';
      material.blendSrc = pigment ? THREE.ZeroFactor : THREE.OneFactor;
      material.blendDst = pigment ? THREE.SrcColorFactor : THREE.OneFactor;
      uniforms.uPigment.value = pigment ? 1 : 0;
      // Scaled by cell size, so a finer grid of more particles keeps the same overall weight.
      uniforms.uOpacity.value = p.trail.particleOpacity * (p.trail.pitchStepCents / 6) * (180 / rows);
      // Times the group's scale, which is 1 except in stereo, where the spiral is sized in metres.
      uniforms.uPointSize.value = (1 - INNER) / p.range.octaves * 0.6 * p.trail.particleSize * group.current!.scale.x;
      // From the projection itself (1 / tan(fov / 2) for the ordinary camera), so it also holds in stereo.
      uniforms.uPointScale.value = size.height * viewport.dpr * camera.projectionMatrix.elements[5] / 2;
    }
    uniforms.uHead.value = t.head;
    uniforms.uFraction.value = Math.min(1, t.sinceStep / (p.trail.seconds / rows));
    uniforms.uOctaves.value = p.range.octaves;
    uniforms.uTurn.value = p.counterclockwise ? -1 : 1;
    const depth = p.trail.depth ?? DEPTH;
    uniforms.uDepth.value = p.trail.towardViewer ? -depth : depth;
    uniforms.uOffset.value = offset;
    uniforms.uHalf.value = (1 - INNER) / p.range.octaves * HALF_RING * p.level.thickness;
    uniforms.uBackground.value.copy(srgb(palette.background));
    uniforms.uGrey.value = palette.grey / 255;
    uniforms.uAlphaFloor.value = palette.alphaFloor;
    uniforms.uBoth.value = p.level.show === 'both' ? 1 : 0;
  });

  return (
    <>
      <group ref={group}>
        <primitive object={guides.mesh}/>
      </group>
      {live.current.stereo ? <StereoView spiral={group} extent={guides.size}/> : <Controls live={live} spiral={group}/>}
    </>
  );
}

/** The spiral in 3D: the flat view in front, its recent past trailing away behind it as ribbons or particles. */
export default function SpiralTrail3D(props: SpiralVisualizerProps) {
  const readout = useRef<HTMLDivElement>(null);
  const live = useRef<Live>(props);
  live.current = props;
  const palette = PALETTE[props.theme];

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', minHeight: 320, background: palette.background, overflow: 'hidden'}}>
      <Canvas
        flat
        camera={{position: CAMERA, fov: FOV, near: 0.05, far: FAR}}
        dpr={[1, 2]}
        aria-label="Spiral spectrogram with a trail over time"
        fallback={<p style={{padding: 16}}>This browser does not support WebGL.</p>}
      >
        <Scene live={live} readout={readout}/>
      </Canvas>
      {/* Page text would land in one eye only, so stereo shows the canvas alone. */}
      {!props.stereo && <div
        ref={readout}
        aria-label="Strongest focused tone"
        style={{position: 'absolute', left: 12, top: 8, color: palette.readout, fontSize: 14, pointerEvents: 'none', whiteSpace: 'pre'}}
      />}
      {!props.stereo && <div style={{position: 'absolute', left: 12, bottom: 8, color: palette.readout, fontSize: 12, opacity: 0.6, pointerEvents: 'none'}}>
        Drag to orbit · scroll to zoom · right-drag to pan
      </div>}
    </div>
  );
}
