import {useSyncExternalStore} from 'react';

// Input from a 3Dconnexion SpaceNavigator or SpaceMouse: six axes, each about -1 to 1,
// in the order translate x, y, z then rotate x, y, z. Two routes are tried:
//  - WebHID, after the user picks the device once (Chromium browsers only);
//  - the Gamepad API, where the browser lists the device as a six-axis gamepad.
// The device handle stays in this module, out of React state.

const VENDORS = [0x256f, 0x046d]; // 3Dconnexion; Logitech, for older 3Dconnexion devices
const HID_FULL_SCALE = 350; // typical full deflection of a raw axis
const GAMEPAD_NAME = /3dconnexion|space ?(navigator|mouse|pilot|explorer)|256f/i;
const DEAD_ZONE = 0.06;

// The parts of WebHID used here; TypeScript's DOM library does not include it.
type HidDevice = {
  opened: boolean;
  productName: string;
  vendorId: number;
  open(): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: 'inputreport', listener: (event: {reportId: number; data: DataView}) => void): void;
};
type Hid = {
  getDevices(): Promise<HidDevice[]>;
  requestDevice(options: {filters: {vendorId: number; usagePage: number; usage: number}[]}): Promise<HidDevice[]>;
  addEventListener(type: 'disconnect', listener: (event: {device: HidDevice}) => void): void;
};
const hid = (navigator as Navigator & {hid?: Hid}).hid;

export const spaceMouseCanConnect = Boolean(hid);

const hidAxes = new Float32Array(6);
let device: HidDevice | undefined;
let name = '';
const listeners = new Set<() => void>();

function setName(next: string) {
  if (next === name) return;
  name = next;
  for (const listener of listeners) listener();
}

async function use(next: HidDevice) {
  if (!next.opened) await next.open();
  device = next;
  hidAxes.fill(0);
  next.addEventListener('inputreport', ({reportId, data}) => {
    // Report 1 carries translation and report 2 rotation, as three little-endian
    // int16 each; newer devices send all six in report 1.
    const offset = reportId === 1 ? 0 : reportId === 2 ? 3 : -1;
    if (offset < 0) return;
    const count = Math.min(6 - offset, data.byteLength >> 1);
    for (let i = 0; i < count; i++) hidAxes[offset + i] = data.getInt16(i * 2, true) / HID_FULL_SCALE;
  });
  setName(next.productName || '3D mouse');
}

hid?.addEventListener('disconnect', event => {
  if (event.device !== device) return;
  device = undefined;
  hidAxes.fill(0);
  setName('');
});

/** Reopen a device the user allowed on an earlier visit. Needs no prompt. */
export async function resumeSpaceMouse() {
  if (!hid || device) return;
  try {
    const known = (await hid.getDevices()).find(candidate => VENDORS.includes(candidate.vendorId));
    if (known) await use(known);
  } catch {
    // Another program may hold the device; the Gamepad route can still work.
  }
}

/** Ask the user to pick a device. Must be called from a click. Returns an error message, or ''. */
export async function connectSpaceMouse() {
  if (!hid) return 'This browser does not support WebHID.';
  try {
    const [picked] = await hid.requestDevice({
      filters: VENDORS.map(vendorId => ({vendorId, usagePage: 1, usage: 8})), // generic desktop, multi-axis controller
    });
    if (picked) await use(picked);
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : 'Could not open the device.';
  }
}

/**
 * Copy the current axes into `out`, with a dead zone applied. Returns false when no
 * device is present or it is at rest. Call once per frame.
 */
export function readSpaceMouse(out: Float32Array) {
  let source: ArrayLike<number> | undefined = device ? hidAxes : undefined;
  if (!source) {
    const pad = navigator.getGamepads?.().find(candidate => candidate && candidate.axes.length >= 6 && GAMEPAD_NAME.test(candidate.id));
    source = pad?.axes;
    setName(pad ? pad.id.replace(/\s*\(.*\)\s*$/, '') : '');
  }
  if (!source) return false;
  let moving = false;
  for (let i = 0; i < 6; i++) {
    const value = Math.max(-1, Math.min(1, source[i]));
    out[i] = Math.abs(value) < DEAD_ZONE ? 0 : value;
    if (out[i]) moving = true;
  }
  return moving;
}

let resetRequested = false;

/** Ask the 3D view to return the spiral and the camera to where they started. */
export const requestViewReset = () => {
  resetRequested = true;
};

/** True once after each request. */
export function consumeViewReset() {
  const requested = resetRequested;
  resetRequested = false;
  return requested;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Name of the connected device, or '' when none is seen. */
export const useSpaceMouseName = () => useSyncExternalStore(subscribe, () => name);
