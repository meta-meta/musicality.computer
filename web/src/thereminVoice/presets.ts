// Named presets for the theremin voice.
//
// In the headset they are files that DevelopmentTheremin keeps on the device
// (Application.persistentDataPath/ThereminPresets/<name>.json, through ThereminPresetLibrary). The
// page cannot reach them itself: it writes a request to localStorage, which Unity reads with the
// settings a few times a second, and Unity pushes the answer into the page with JavaScript
// (window.__thereminHeadsetInbox, then a `thereminHeadset` event). Unity sends the list unasked when it
// first sees a load of the page, which is how the page knows a headset is there.
//
// A desktop browser reaches the same files through the development server, which copies them over
// adb (web/headset-presets.ts), so the presets can be kept from either place. Presets an earlier
// version kept in a browser's localStorage can be copied to the headset once.

import type {VoiceSettings} from './params.ts';
import type {Macro} from './macros.ts';

/**
 * What a preset holds: the voice's settings, in the snapshot format Unity checks, and the browser
 * audition's macro knobs with their mappings. A preset saved before macros were kept has none, and
 * loading it leaves the macros as they are.
 */
export type PresetSettings = VoiceSettings & {macros?: Macro[]};

export const PRESET_REQUEST_KEY = 'thereminVoice.presetRequest.v1';
const BROWSER_PRESETS_KEY = 'thereminVoice.presets.v1';
export const MAX_NAME_LENGTH = 48;

/** production: marked to be in the production build. */
export type PresetInfo = {name: string; modifiedUtc: string; production?: boolean};
export type PresetOp = 'list' | 'save' | 'rename' | 'delete' | 'load' | 'production';
export type PresetRequest = {
  page: string;
  seq: number;
  op: PresetOp;
  name?: string;
  newName?: string;
  overwrite?: boolean;
  /** Whether to mark the preset (op 'production'). */
  on?: boolean;
  settings?: PresetSettings;
};
/** DevelopmentTheremin.PresetReply. seq 0 is the list sent when Unity first sees this page load. */
export type PresetReply = {seq: number; ok: boolean; error?: string; name?: string; settings?: string; presets?: PresetInfo[]};

type HeadsetWindow = Window & {__thereminPageId?: string; __thereminHeadsetInbox?: PresetReply[]};
const headsetWindow = () => window as HeadsetWindow;

/** Null if usable, else why not. The same rule as ThereminPresetLibrary.CheckName. */
export function checkName(name: string): string | null {
  if (!name.trim()) return 'A preset needs a name.';
  if (name !== name.trim()) return 'A name cannot start or end with a space.';
  if (name.length > MAX_NAME_LENGTH) return `A name can be at most ${MAX_NAME_LENGTH} characters.`;
  if (!name.replace(/\./g, '')) return 'A name needs a letter or digit.';
  const bad = [...name].find(c => !/[A-Za-z0-9 \-_.()]/.test(c));
  return bad ? `"${bad}" cannot be used in a name.` : null;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** "Preset 1", or the next number not taken. */
export function nextName(presets: PresetInfo[], stem = 'Preset') {
  for (let n = 1; ; n++) {
    const name = `${stem} ${n}`;
    if (!presets.some(preset => sameName(preset.name, name))) return name;
  }
}

/** What a preset holds, without the capture time, for telling whether anything changed since it was saved. */
export const settingsKey = (settings: PresetSettings) =>
  JSON.stringify([settings.shapeMixFrequencyFade, settings.parameters.map(entry => [entry.id, entry.value]), settings.macros ?? []]);

export class PresetError extends Error {}

export interface PresetStore<T = PresetSettings> {
  /** Where the files are: always the headset now; kept so a remembered current preset says so. */
  readonly where: 'headset';
  list(): Promise<PresetInfo[]>;
  /** Writes a preset. Without overwrite, an existing name (in any capitalization) is refused. */
  save(name: string, settings: T, overwrite: boolean): Promise<PresetInfo[]>;
  rename(from: string, to: string): Promise<PresetInfo[]>;
  remove(name: string): Promise<PresetInfo[]>;
  /** Marks a preset, or not, to be in the production build. */
  setProduction(name: string, on: boolean): Promise<PresetInfo[]>;
  /** The preset's stored settings, unchecked: read them with fromSettings. */
  load(name: string): Promise<unknown>;
}

// ---- From a desktop browser ----

/** Why the desktop browser cannot reach the headset's presets, for the page to show. */
export class NoHeadsetError extends PresetError {}

const API = '/api/headset-presets';

/**
 * The headset's preset files, reached from a desktop browser through the development server, which
 * copies them over adb (web/headset-presets.ts). The headset needs to be connected (USB or wireless
 * adb), not running the theremin.
 */
export class DesktopPresetStore implements PresetStore<unknown> {
  readonly where = 'headset' as const;

  /** The voice presets (ThereminPresets), or the default spaces (AcousticsPresets). */
  constructor(private readonly folder: 'voice' | 'space' = 'voice') {}

  private async call(path: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    const url = new URL(API + path, window.location.origin);
    if (this.folder !== 'voice') url.searchParams.set('folder', this.folder);
    try {
      response = await fetch(url, {cache: 'no-store', ...init});
    } catch {
      throw new NoHeadsetError('The development server did not answer.');
    }
    if (response.ok) return response;
    const answer = await response.json().catch(() => null) as {error?: string} | null;
    if (response.status === 404 && !answer?.error)
      throw new NoHeadsetError('Headset presets need the development server (npm run dev) with the headset connected over adb.');
    const message = answer?.error || `The development server answered ${response.status}.`;
    throw response.status === 503 ? new NoHeadsetError(message) : new PresetError(message);
  }

  private async presets(response: Response) {
    return ((await response.json()) as {presets: PresetInfo[]}).presets;
  }

  async list() {
    return this.presets(await this.call(''));
  }

  async save(name: string, settings: unknown, overwrite: boolean) {
    requireName(name);
    const json = JSON.stringify({...settings as object, capturedUtc: new Date().toISOString()}, null, 2);
    return this.presets(await this.call(`/${encodeURIComponent(name)}${overwrite ? '?overwrite=1' : ''}`, {
      method: 'PUT', headers: {'Content-Type': 'application/json'}, body: json,
    }));
  }

  async rename(from: string, to: string) {
    requireName(to);
    return this.presets(await this.call(`/${encodeURIComponent(from)}/rename`, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({to}),
    }));
  }

  async remove(name: string) {
    return this.presets(await this.call(`/${encodeURIComponent(name)}`, {method: 'DELETE'}));
  }

  async setProduction(name: string, on: boolean) {
    return this.presets(await this.call(`/${encodeURIComponent(name)}/production`, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({on}),
    }));
  }

  async load(name: string) {
    const text = await (await this.call(`/${encodeURIComponent(name)}`)).text();
    try {
      return JSON.parse(text);
    } catch {
      throw new PresetError(`The preset "${name}" is not valid JSON.`);
    }
  }
}

// ---- Kept in this browser before presets moved to the headset ----

type BrowserEntry = {settings: PresetSettings; modifiedUtc: string};

/** Presets an earlier version kept in this browser's localStorage, for copying to the headset. */
export const oldBrowserPresets = {
  read(): Record<string, BrowserEntry> {
    try {
      const value = JSON.parse(localStorage.getItem(BROWSER_PRESETS_KEY) ?? 'null');
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  },
  /** Keeps only the named ones; with none left the entry is removed. */
  keep(names: string[]) {
    const entries = this.read();
    const kept = Object.fromEntries(Object.entries(entries).filter(([name]) => names.includes(name)));
    if (Object.keys(kept).length) localStorage.setItem(BROWSER_PRESETS_KEY, JSON.stringify(kept));
    else localStorage.removeItem(BROWSER_PRESETS_KEY);
  },
};

function requireName(name: string) {
  const problem = checkName(name);
  if (problem) throw new PresetError(problem);
}

// ---- In the headset ----

const REPLY_TIMEOUT_MS = 5000;

export class HeadsetPresetStore implements PresetStore {
  readonly where = 'headset' as const;
  private seq = Date.now();
  private waiting = new Map<number, {resolve: (reply: PresetReply) => void; reject: (error: Error) => void; timer: number}>();

  /** Every reply, answered or not, goes to onList too, since each carries the current list. */
  constructor(private readonly page: string, private readonly onList: (presets: PresetInfo[]) => void) {}

  receive(reply: PresetReply) {
    if (reply.presets) this.onList(reply.presets);
    const waiter = this.waiting.get(reply.seq);
    if (!waiter) return;
    this.waiting.delete(reply.seq);
    clearTimeout(waiter.timer);
    waiter.resolve(reply);
  }

  private async send(request: Omit<PresetRequest, 'page' | 'seq'>): Promise<PresetReply> {
    const seq = ++this.seq;
    const reply = new Promise<PresetReply>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.waiting.delete(seq);
        // Unity is suspended while the headset is off a head, and carries the request out on resuming;
        // the list then updates by itself, since every answer carries it.
        reject(new PresetError('The headset has not answered. If it is paused, this happens when it resumes.'));
      }, REPLY_TIMEOUT_MS);
      this.waiting.set(seq, {resolve, reject, timer});
    });
    localStorage.setItem(PRESET_REQUEST_KEY, JSON.stringify({...request, page: this.page, seq} satisfies PresetRequest));
    const answer = await reply;
    if (!answer.ok) throw new PresetError(answer.error || 'The headset refused.');
    return answer;
  }

  async list() {
    return (await this.send({op: 'list'})).presets ?? [];
  }

  async save(name: string, settings: PresetSettings, overwrite: boolean) {
    requireName(name);
    return (await this.send({op: 'save', name, settings, overwrite})).presets ?? [];
  }

  async rename(from: string, to: string) {
    requireName(to);
    return (await this.send({op: 'rename', name: from, newName: to})).presets ?? [];
  }

  async remove(name: string) {
    return (await this.send({op: 'delete', name})).presets ?? [];
  }

  async setProduction(name: string, on: boolean) {
    return (await this.send({op: 'production', name, on})).presets ?? [];
  }

  async load(name: string) {
    const reply = await this.send({op: 'load', name});
    try {
      return JSON.parse(reply.settings ?? 'null');
    } catch {
      throw new PresetError(`The preset "${name}" is not valid JSON.`);
    }
  }
}

/**
 * Calls onReply with each reply Unity pushes into the page, including any that arrived before this
 * was called. Returns the unsubscribe function.
 */
export function listenToHeadset(onReply: (reply: PresetReply) => void) {
  const drain = () => {
    const inbox = headsetWindow().__thereminHeadsetInbox;
    if (!inbox) return;
    while (inbox.length) onReply(inbox.shift()!);
  };
  drain();
  window.addEventListener('thereminHeadset', drain);
  return () => window.removeEventListener('thereminHeadset', drain);
}

/** The id Unity gave this load of the page, once it has read it. */
export const headsetPageId = () => headsetWindow().__thereminPageId;
