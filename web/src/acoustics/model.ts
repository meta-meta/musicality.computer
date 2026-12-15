// Settings for Meta XR Acoustics, edited on /acoustics and read by the headset's AcousticsController
// (MusicalityVR, Assets/App/Scripts/Musicality/AcousticsController.cs), which polls this page's
// localStorage the same way DevelopmentTheremin polls the theremin voice page.

export const SETTINGS_KEY = 'acoustics.settings.v1';
export const REQUEST_KEY = 'acoustics.request.v1';

/**
 * Meta's acoustic models (MetaXRAcousticNativeInterface.AcousticModel). Automatic uses geometry when
 * any is loaded and otherwise the shoebox room.
 */
export const MODELS = [
  {id: 'automatic', label: 'Automatic', detail: 'geometry when any is in use (the scene\'s or a loaded mesh), otherwise the shoebox'},
  {id: 'shoebox', label: 'Shoebox', detail: 'a box room around the listener or a point'},
  {id: 'geometry', label: 'Geometry', detail: 'ray-traced reflections from loaded meshes'},
  {id: 'none', label: 'Off', detail: 'no reflections or reverb'},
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
  /** The scene's own acoustic geometry and maps (the theremin scene's "La Sagrada Familia") take part. */
  sceneAcoustics: boolean;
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
};

// The room as XR-Platform.unity sets it; the send is what the reverb knob's starting value gave
// (0.3 between -60 and 10 dB).
export const DEFAULTS: AcousticsSettings = {
  version: 1,
  model: 'automatic',
  reverbSendDb: -39,
  sceneAcoustics: true,
  room: {
    width: 5, height: 8, depth: 13, clutter: 0.769, lockToListener: false,
    materials: {left: 'Marble', right: 'Marble', front: 'Marble', back: 'Marble', ceiling: 'WoodThick', floor: 'CarpetHeavy'},
  },
  geometry: {file: '', absorption: 0.1, transmission: 0, scattering: 0.5, x: 0, y: 0, z: 0, yaw: 0, scale: 1, show: true},
};

const finite = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const isMaterial = (value: unknown): value is MaterialName => MATERIALS.includes(value as MaterialName);

/** Stored settings, each field checked; anything missing or malformed takes its default. */
export function readSettings(stored: unknown): AcousticsSettings {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Partial<AcousticsSettings>;
  const room = (raw.room ?? {}) as Partial<AcousticsSettings['room']>;
  const geometry = (raw.geometry ?? {}) as Partial<AcousticsSettings['geometry']>;
  const materials = (room.materials ?? {}) as Partial<Record<Wall, unknown>>;
  const d = DEFAULTS;
  return {
    version: 1,
    model: MODELS.some(model => model.id === raw.model) ? raw.model! : d.model,
    reverbSendDb: finite(raw.reverbSendDb, d.reverbSendDb, -60, 20),
    sceneAcoustics: typeof raw.sceneAcoustics === 'boolean' ? raw.sceneAcoustics : d.sceneAcoustics,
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
