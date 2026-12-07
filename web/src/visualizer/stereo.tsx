import {useEffect, useMemo} from 'react';
import type {RefObject} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';

// Side-by-side stereo for a panel that shows the left half of the canvas to the left eye
// and the right half to the right eye (MusicalityVR's StereoWebViewEyes on a spatial-webview
// panel). Each eye gets an off-axis "window" projection, so the panel behaves as a window:
// the spiral's front face lies in the panel plane and its trail runs behind or in front.
//
// The host calls window.xrStereo.setEyes(lx, ly, lz, rx, ry, rz, panelWidth, panelHeight)
// in metres, in panel space: origin at the panel centre, +x right, +y up, +z toward the
// viewer. Without a host the pointer moves a stand-in head, for checking on a desktop.
// The same contract and projection are in musicality.meta, web/src/stereo.

type Vec3 = [number, number, number];

type Eyes = {
  left: Vec3;
  right: Vec3;
  /** Panel size in metres. */
  width: number;
  height: number;
  /** performance.now() of the last host update, or 0. */
  hostUpdatedAt: number;
};

const IPD = 0.064;
const DISTANCE = 0.6;
const HOST_TIMEOUT_MS = 500;
const MIN_EYE_DISTANCE = 0.05;
const NEAR = 0.02;
const FAR = 60;

declare global {
  interface Window {
    xrStereo?: {setEyes(lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, width?: number, height?: number): void};
    /** Injected by spatial-webview's Android bridge. */
    xrBrowser?: {notifyMediaActive?: (active: boolean) => void};
  }
}

const finite = (...values: number[]) => values.every(Number.isFinite);

function installBridge(eyes: Eyes) {
  window.xrStereo = {
    setEyes(lx, ly, lz, rx, ry, rz, width, height) {
      if (!finite(lx, ly, lz, rx, ry, rz)) return;
      eyes.left = [lx, ly, lz];
      eyes.right = [rx, ry, rz];
      eyes.hostUpdatedAt = performance.now();
      if (width !== undefined && height !== undefined && finite(width, height) && width > 0 && height > 0) {
        eyes.width = width;
        eyes.height = height;
      }
    },
  };
  // spatial-webview redraws at its full rate only while it believes media is playing, and
  // resets that after each page load, so keep asserting it.
  const keepAwake = () => window.xrBrowser?.notifyMediaActive?.(true);
  const timer = window.setInterval(keepAwake, 1000);
  keepAwake();
  return () => {
    window.clearInterval(timer);
    delete window.xrStereo;
  };
}

/** A camera at `eye` looking straight at the panel, whose image exactly fills the panel rectangle. */
function aim(camera: THREE.PerspectiveCamera, eye: Vec3, width: number, height: number) {
  const scale = NEAR / Math.max(eye[2], MIN_EYE_DISTANCE);
  camera.position.set(eye[0], eye[1], Math.max(eye[2], MIN_EYE_DISTANCE));
  camera.quaternion.identity();
  camera.updateMatrixWorld();
  // Written directly: updateProjectionMatrix() would rebuild a symmetric frustum.
  camera.projectionMatrix.makePerspective(
    (-width / 2 - eye[0]) * scale, (width / 2 - eye[0]) * scale,
    (height / 2 - eye[1]) * scale, (-height / 2 - eye[1]) * scale,
    NEAR, FAR,
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/**
 * Replaces the orbit controls and the ordinary render. `spiral` is scaled so that `extent`
 * of its units spans the panel's shorter side, with its origin at the panel centre.
 */
export function StereoView({spiral, extent}: {spiral: RefObject<THREE.Group>; extent: number}) {
  const eyes = useMemo<Eyes>(() => ({
    left: [-IPD / 2, 0, DISTANCE], right: [IPD / 2, 0, DISTANCE], width: 1, height: 0.625, hostUpdatedAt: 0,
  }), []);
  const left = useMemo(() => new THREE.PerspectiveCamera(), []);
  const right = useMemo(() => new THREE.PerspectiveCamera(), []);
  useEffect(() => installBridge(eyes), [eyes]);

  // A positive priority turns off react-three-fiber's own render.
  useFrame(({gl, scene, size, pointer, camera}) => {
    if (performance.now() - eyes.hostUpdatedAt > HOST_TIMEOUT_MS) {
      // The pointer is not finite until the first pointer event.
      const x = (Number.isFinite(pointer.x) ? pointer.x : 0) * eyes.width * 0.6;
      const y = (Number.isFinite(pointer.y) ? pointer.y : 0) * eyes.height * 0.6;
      eyes.left = [x - IPD / 2, y, DISTANCE];
      eyes.right = [x + IPD / 2, y, DISTANCE];
    }
    const object = spiral.current;
    if (object) {
      object.position.set(0, 0, 0);
      object.quaternion.identity();
      object.scale.setScalar(Math.min(eyes.width, eyes.height) / extent);
    }
    aim(left, eyes.left, eyes.width, eyes.height);
    aim(right, eyes.right, eyes.width, eyes.height);
    // The default camera sits between the eyes, for code that reads its projection (point sizes).
    if (camera instanceof THREE.PerspectiveCamera) {
      aim(camera, [
        (eyes.left[0] + eyes.right[0]) / 2, (eyes.left[1] + eyes.right[1]) / 2, (eyes.left[2] + eyes.right[2]) / 2,
      ], eyes.width, eyes.height);
    }

    const half = size.width / 2;
    gl.setScissorTest(true);
    gl.setViewport(0, 0, half, size.height);
    gl.setScissor(0, 0, half, size.height);
    gl.render(scene, left);
    gl.setViewport(half, 0, half, size.height);
    gl.setScissor(half, 0, half, size.height);
    gl.render(scene, right);
    gl.setScissorTest(false);
  }, 1);

  return null;
}
