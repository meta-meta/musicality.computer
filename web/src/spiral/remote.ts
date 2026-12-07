import type {SpiralStatus} from './useSpiralEngine.ts';
import {STORAGE_KEY} from './settings.ts';

// Lets the controls and the view live in two pages of the same browser: /spiral?panel=controls
// shows only the control panel, and /spiral/stereo?remote=1 draws what it says. MusicalityVR
// uses this to show the controls once, in 2D, beside the stereo 3D panel; a stereo page
// cannot hold controls itself, since each eye sees only half of it.
//
// Everything travels through localStorage, whose `storage` event reaches the other pages
// of this origin: the settings (already saved there by /spiral), a command from the
// controls, and the status reported back by the view.

const COMMAND_KEY = 'spiralSpectrogram.remote.command.v1';
const STATUS_KEY = 'spiralSpectrogram.remote.status.v1';

export type RemoteCommand = {running: boolean; frozen: boolean};
export type RemoteStatus = {status: SpiralStatus; error: string};

const query = () => new URLSearchParams(window.location.search);
/** This page shows only the control panel and leaves the drawing to a view page. */
export const CONTROLS_ONLY = query().get('panel') === 'controls';
/** This view page takes Start, Stop, Freeze and settings changes from a controls page. */
export const REMOTE_VIEW = query().has('remote') && query().get('remote') !== '0';

function read<T extends object>(key: string, fallback: T): T {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null');
    return stored && typeof stored === 'object' ? {...fallback, ...stored} : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without storage the two pages cannot talk; each still works alone.
  }
}

function watch(key: string, changed: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === key || event.key === null) changed();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

const STOPPED: RemoteCommand = {running: false, frozen: false};
const OFF: RemoteStatus = {status: 'off', error: ''};

export const sendCommand = (command: RemoteCommand) => write(COMMAND_KEY, command);
export const readCommand = () => read(COMMAND_KEY, STOPPED);
export const watchCommand = (changed: (command: RemoteCommand) => void) => watch(COMMAND_KEY, () => changed(readCommand()));

export const sendStatus = (status: RemoteStatus) => write(STATUS_KEY, status);
export const watchStatus = (changed: (status: RemoteStatus) => void) => watch(STATUS_KEY, () => changed(read(STATUS_KEY, OFF)));

export const watchSettings = (changed: () => void) => watch(STORAGE_KEY, changed);
