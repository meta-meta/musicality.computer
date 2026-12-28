// The space editor's settings a macro knob can map, in the voice's parameter shape so the voice
// editor's macro code and mapping handles serve both. IDs are stored in space presets' macros, so
// keep them: add new ones at the end. AcousticsController (MusicalityVR) reads the same IDs.
// Only continuous settings that the headset can change while playing are here: not the model, the
// walls' materials, or where the mesh sits.

import {macroValues} from '../thereminVoice/macros.ts';
import type {Macro, ParamSet} from '../thereminVoice/macros.ts';
import type {Values, VoiceParam} from '../thereminVoice/params.ts';
import type {AcousticsSettings} from './model.ts';

const param = (id: number, path: string, initial: number, min: number, max: number, perTurn: number): VoiceParam =>
  ({id, path, initial, min, max, kind: 'linear', perTurn});

export const SPACE_ID = {
  reverbSend: 0, width: 1, height: 2, depth: 3, clutter: 4, absorption: 5, transmission: 6, scattering: 7,
} as const;

export const SPACE_PARAMS: VoiceParam[] = [
  param(SPACE_ID.reverbSend, 'space/reverb send', -39, -60, 20, 20),
  param(SPACE_ID.width, 'room/width', 5, 1, 50, 10),
  param(SPACE_ID.height, 'room/height', 8, 1, 50, 10),
  param(SPACE_ID.depth, 'room/depth', 13, 1, 50, 10),
  param(SPACE_ID.clutter, 'room/clutter', 0.769, 0, 1, 1),
  param(SPACE_ID.absorption, 'geometry/absorption', 0.1, 0, 1, 1),
  param(SPACE_ID.transmission, 'geometry/transmission', 0, 0, 1, 1),
  param(SPACE_ID.scattering, 'geometry/scattering', 0.5, 0, 1, 1),
];

const clamp = (id: number, value: number) => {
  const p = SPACE_PARAMS[id];
  return p ? Math.min(p.max, Math.max(p.min, value)) : value;
};

export const SPACE_PARAM_SET: ParamSet = {byId: id => SPACE_PARAMS[id], clamp};

/** A mappable setting's value. */
export function spaceValue(s: AcousticsSettings, id: number): number {
  switch (id) {
    case SPACE_ID.reverbSend: return s.reverbSendDb;
    case SPACE_ID.width: return s.room.width;
    case SPACE_ID.height: return s.room.height;
    case SPACE_ID.depth: return s.room.depth;
    case SPACE_ID.clutter: return s.room.clutter;
    case SPACE_ID.absorption: return s.geometry.absorption;
    case SPACE_ID.transmission: return s.geometry.transmission;
    case SPACE_ID.scattering: return s.geometry.scattering;
    default: return 0;
  }
}

/** The settings with these mappable values set (as a macro's macroValues gives them). */
export function withSpaceValues(s: AcousticsSettings, values: Values): AcousticsSettings {
  const v = (id: number, current: number) => id in values ? clamp(id, values[id]) : current;
  return {
    ...s,
    reverbSendDb: v(SPACE_ID.reverbSend, s.reverbSendDb),
    room: {...s.room, width: v(SPACE_ID.width, s.room.width), height: v(SPACE_ID.height, s.room.height),
      depth: v(SPACE_ID.depth, s.room.depth), clutter: v(SPACE_ID.clutter, s.room.clutter)},
    geometry: {...s.geometry, absorption: v(SPACE_ID.absorption, s.geometry.absorption),
      transmission: v(SPACE_ID.transmission, s.geometry.transmission), scattering: v(SPACE_ID.scattering, s.geometry.scattering)},
  };
}

/** The settings with these macros, each setting what it maps. */
export const withMacros = (s: AcousticsSettings, macros: Macro[]): AcousticsSettings =>
  macros.reduce((settings, macro) => withSpaceValues(settings, macroValues(macro, SPACE_PARAM_SET)), {...s, macros});
