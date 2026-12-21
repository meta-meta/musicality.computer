// Settings for Meta XR Acoustics, edited on /acoustics and read by the headset's AcousticsController
// (MusicalityVR, Assets/App/Scripts/Musicality/AcousticsController.cs), which polls this page's
// localStorage the same way DevelopmentTheremin polls the theremin voice page.

import {readMacros} from '../thereminVoice/macros.ts';
import type {Macro} from '../thereminVoice/macros.ts';
import {SPACE_PARAM_SET} from './spaceParams.ts';

export const SETTINGS_KEY = 'acoustics.settings.v1';
export const REQUEST_KEY = 'acoustics.request.v1';

/**
 * How the theremin's voice reaches the ears, since 2026-12-20. Shoebox and Geometry are Meta's acoustic
 * models (MetaXRAcousticNativeInterface.AcousticModel); Direct and Mono turn the model off and set the
 * voice's own MetaXRAudioSource. Before then the choice was Meta's Automatic, Shoebox, Geometry or Off,
 * with a separate switch for the scene's acoustics; readSettings carries those over.
 */
export const MODELS = [
  {id: 'shoebox', label: 'Shoebox', detail: 'Reflections and reverb from a box room of six walls, set below.'},
  {id: 'geometry', label: 'Geometry', detail: "Reflections and reverb ray-traced from the scene's own acoustic geometry, and from a mesh loaded below."},
  {id: 'direct', label: 'Direct spatialized', detail: 'The theremin voice is dry, with no early reflections or reverb, but the spatial HRTF is still applied, so it still sounds from where the theremin is.'},
  {id: 'mono', label: 'Mono', detail: 'The raw voice, as the synth makes it: no HRTF, reflections or reverb, and the same in both ears wherever you stand.'},
] as const;
export type ModelId = typeof MODELS[number]['id'];

/** MetaXRAudioRoomAcousticProperties.MaterialPreset, in the enum's order. */
export const MATERIALS = [
  'AcousticTile', 'Brick', 'BrickPainted', 'Cardboard', 'Carpet', 'CarpetHeavy', 'CarpetHeavyPadded',
  'CeramicTile', 'Concrete', 'ConcreteRough', 'ConcreteBlock', 'ConcreteBlockPainted', 'Curtain', 'Foliage',
  'Glass', 'GlassHeavy', 'Grass', 'Gravel', 'GypsumBoard', 'Marble', 'Mud', 'PlasterOnBrick',
  'PlasterOnConcreteBlock', 'Rubber', 'Soil', 'SoundProof', 'Snow', 'Steel', 'Stone', 'Vent', 'Water',
  'WoodThin', 'WoodThick', 'WoodFloor', 'WoodOnConcrete', 'MetaDefault',
] as const;
export type MaterialName = typeof MATERIALS[number];

export const WALLS = ['left', 'right', 'front', 'back', 'ceiling', 'floor'] as const;
export type Wall = typeof WALLS[number];

export type AcousticsSettings = {
  version: 1;
  model: ModelId;
  /** Reverb send of the theremin's audio source, in dB (MetaXRAudioSource.ReverbSendDb, -60..20). */
  reverbSendDb: number;
  room: {
    /** Metres: x, y, z of the box. */
    width: number; height: number; depth: number;
    /** 0 is an empty room; more diffuses the reflections. */
    clutter: number;
    /** The box follows the listener; otherwise it stays centred where the room object is. */
    lockToListener: boolean;
    materials: Record<Wall, MaterialName>;
  };
  geometry: {
    /** A file in the headset's AcousticGeometry folder, or '' for none. */
    file: string;
    /** One broadband material for the whole mesh, each 0..1. */
    absorption: number; transmission: number; scattering: number;
    /** Metres from the theremin's room origin (the XR rig's floor origin). */
    x: number; y: number; z: number;
    /** Degrees about the vertical axis. */
    yaw: number;
    scale: number;
    /** Draw the mesh's triangles as a wireframe in the room. */
    show: boolean;
  };
  /**
   * The space's macro knobs (since 2026-12-21), mapping the settings in spaceParams.ts. The first three
   * are on the theremin's timbre, reverb and third knobs, beside the voice's macros of the same number:
   * one knob turns both. Each value is where its knob is.
   */
  macros: Macro[];
};

// The room as XR-Platform.unity sets it; the send is what the reverb knob's starting value gave
// (0.3 between -60 and 10 dB).
export const DEFAULTS: AcousticsSettings = {
  version: 1,
  model: 'geometry',
  reverbSendDb: -39,
  room: {
    width: 5, height: 8, depth: 13, clutter: 0.769, lockToListener: false,
    materials: {left: 'Marble', right: 'Marble', front: 'Marble', back: 'Marble', ceiling: 'WoodThick', floor: 'CarpetHeavy'},
  },
  geometry: {file: '', absorption: 0.1, transmission: 0, scattering: 0.5, x: 0, y: 0, z: 0, yaw: 0, scale: 1, show: true},
  macros: [],
};

const finite = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const isMaterial = (value: unknown): value is MaterialName => MATERIALS.includes(value as MaterialName);

/** A stored model, with the ones from before 2026-12-20 carried over as the headset reads them. */
function modelOf(model: unknown, sceneAcoustics: unknown): ModelId {
  if (MODELS.some(known => known.id === model)) return model as ModelId;
  if (model === 'none') return 'direct';
  if (model === 'automatic' && sceneAcoustics === false) return 'shoebox';
  return DEFAULTS.model;
}

/** Whether a model has a room, and so reflections and a reverb send. */
export const hasRoom = (model: ModelId) => model === 'shoebox' || model === 'geometry';

/** Stored settings, each field checked; anything missing or malformed takes its default. */
export function readSettings(stored: unknown): AcousticsSettings {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Partial<AcousticsSettings> & {sceneAcoustics?: unknown};
  const room = (raw.room ?? {}) as Partial<AcousticsSettings['room']>;
  const geometry = (raw.geometry ?? {}) as Partial<AcousticsSettings['geometry']>;
  const materials = (room.materials ?? {}) as Partial<Record<Wall, unknown>>;
  const d = DEFAULTS;
  return {
    version: 1,
    model: modelOf(raw.model, raw.sceneAcoustics),
    reverbSendDb: finite(raw.reverbSendDb, d.reverbSendDb, -60, 20),
    room: {
      width: finite(room.width, d.room.width, 1, 50),
      height: finite(room.height, d.room.height, 1, 50),
      depth: finite(room.depth, d.room.depth, 1, 50),
      clutter: finite(room.clutter, d.room.clutter, 0, 1),
      lockToListener: typeof room.lockToListener === 'boolean' ? room.lockToListener : d.room.lockToListener,
      materials: Object.fromEntries(WALLS.map(wall =>
        [wall, isMaterial(materials[wall]) ? materials[wall] : d.room.materials[wall]])) as Record<Wall, MaterialName>,
    },
    geometry: {
      file: typeof geometry.file === 'string' ? geometry.file : '',
      absorption: finite(geometry.absorption, d.geometry.absorption, 0, 1),
      transmission: finite(geometry.transmission, d.geometry.transmission, 0, 1),
      scattering: finite(geometry.scattering, d.geometry.scattering, 0, 1),
      x: finite(geometry.x, 0, -20, 20),
      y: finite(geometry.y, 0, -20, 20),
      z: finite(geometry.z, 0, -20, 20),
      yaw: finite(geometry.yaw, 0, -180, 180),
      scale: finite(geometry.scale, 1, 0.1, 10),
      show: typeof geometry.show === 'boolean' ? geometry.show : d.geometry.show,
    },
    macros: readMacros((raw as {macros?: unknown}).macros, SPACE_PARAM_SET),
  };
}

export function loadSettings(): AcousticsSettings {
  try {
    return readSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null'));
  } catch {
    return DEFAULTS;
  }
}

// ---- Headset messages ----
// The page asks for the geometry folder's files with {page, seq, op: 'list'} under REQUEST_KEY. The
// headset answers, and reports each geometry load, by pushing JSON onto window.__acousticsInbox and
// dispatching 'acousticsHeadset'.

export type GeometryFile = {name: string; bytes: number};
export type HeadsetReply = {
  seq: number;
  folder?: string;
  files?: GeometryFile[];
  /** The geometry now loaded, or the error loading it. */
  loaded?: {file: string; triangles: number; error: string};
  /** The scene's acoustic geometry and maps, as "geometry: name" or "map: name". */
  sceneAcoustics?: string[];
};

declare global {
  interface Window {
    __acousticsInbox?: HeadsetReply[];
    __acousticsPageId?: string;
  }
}

export function listenToHeadset(receive: (reply: HeadsetReply) => void) {
  const drain = () => {
    const inbox = window.__acousticsInbox ?? [];
    window.__acousticsInbox = [];
    for (const reply of inbox) receive(reply);
  };
  drain();
  window.addEventListener('acousticsHeadset', drain);
  return () => window.removeEventListener('acousticsHeadset', drain);
}

/** This page load's ID, which the headset uses to ignore requests left by an earlier load. */
export const pageId = () => (window.__acousticsPageId ??= crypto.randomUUID());
