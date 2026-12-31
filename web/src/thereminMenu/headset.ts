import {mock,previewPath} from './mock.ts';

// The theremin main menu's messages to the headset (MusicalityVR's ThereminMenuService, through
// DevelopmentTheremin). As with the voice page's presets, a request is a localStorage entry the
// headset reads a few times a second; the answer is pushed onto window.__thereminMenuInbox and
// announced with a 'thereminMenu' event. Every answer carries the preset lists and the add-ons.

/** The menu's path on the headset's local site; the editors' Menu buttons come back to it. */
export const MENU_PATH = previewPath('/theremin/menu');
export const MENU_REQUEST_KEY = 'theremin.menu.request.v1';
/** What the menu last loaded, per kind, so the lists can mark it and a saved copy can name its default. */
export const MENU_CURRENT_KEY = mock?.currentKey ?? 'theremin.menu.current.v1';

/**
 * The headset's preset lists (ThereminMenuService). The menu shows the instruments (instrumentUser); the voice
 * and space defaults are the editors' presets, which instruments name. voiceUser and spaceUser are the menu's
 * own voice and space presets from before instruments (2026-12-20), no longer shown. ghostScene holds the saved
 * ghost scenes (ThereminGhostScenes), which are never sent here: 'loadScene' plays one on the headset.
 */
export type ListKind = 'voiceDefault' | 'voiceUser' | 'spaceDefault' | 'spaceUser' | 'instrumentUser' | 'ghostScene';

/** A preset's home note: the guide's piece's (follows), or note (0 = C to 11 = B). */
export type SavedHomeNote = {saved: boolean; follows: boolean; note: number};

/**
 * An instrument preset (ThereminMenuService.InstrumentPreset): a voice and a space preset by name ('' for
 * none: a load keeps what plays), each macro knob's position (-1 for none), and the pitch range,
 * tuning and home note where saved with it.
 */
export type InstrumentPreset = {
  voice: string; space: string; knobs: number[];
  pitchRange?: PitchRange; tuning?: {saved: boolean; a4: number}; homeNote?: SavedHomeNote;
};
export type MenuOp = 'list' | 'saveVoice' | 'saveSpace' | 'saveInstrument' | 'load' | 'rename' | 'delete' | 'production' | 'buy' | 'toggle' | 'guide' | 'setRange' | 'setColor' | 'saveMidi' | 'review' | 'loadAccompaniments' | 'saveAccompaniments' | 'saveScene' | 'loadScene';

/**
 * The theremin's pitch range (Theremin.PitchRange): the lowest frequency, at the far end of the antenna, and
 * the octaves knob. The near end reaches 10% further (Theremin.FreqDistMinPad): see highestHz.
 */
export type PitchRange = {saved: boolean; lowestHz: number; octaves: number; distance: number};
/** The frequency at the near end of the antenna, as Theremin.FreqAtDistMin computes it. */
export const highestHz = (lowestHz: number, octaves: number) => lowestHz * 2 ** (octaves * 1.1);

/** The headset's scene switches (ThereminSceneToggles). */
export type ToggleId = 'ghostHands' | 'soundLab' | 'waveform' | 'freqViz' | 'freqLabels' | 'ampViz' | 'mirror' | 'chromeAntennas' | 'controllerModels' | 'controllerTooltips' | 'controllerPitch';
export type Toggles = Record<ToggleId, boolean> & {ghostHandsOwned: boolean; mirrorAvailable: boolean};

/** Which of the optional settings an instrument preset holds; none are sent for other presets. */
export type PresetHolds = {range?: boolean; tuning?: boolean; homeNote?: boolean};
/** production: a voice or space marked, in its editor, to be in the production build. */
export type PresetInfo = PresetHolds & {name: string; modifiedUtc: string; production?: boolean;
  /** When a ghost scene was first saved; empty or missing for the rest. */
  createdUtc?: string};
export type AddOn = {id: string; name: string; sku: string; known: boolean; owned: boolean; devOnly: boolean};

export type MenuRequest = {
  page: string;
  seq: number;
  op: MenuOp;
  kind?: ListKind;
  name?: string;
  /** The preset's new name (op 'rename'). */
  newName?: string;
  overwrite?: boolean;
  /** Load an instrument without its range: the page is taking up what already plays. */
  keepRange?: boolean;
  saveRange?: boolean;
  /** Save A4 (a4) with a user voice preset. */
  saveTuning?: boolean;
  a4?: number;
  /** Save the home note (homeFollows, homeNote) with an instrument. */
  saveHome?: boolean;
  /** The home note follows the guide's piece, rather than being homeNote (0 = C to 11 = B). */
  homeFollows?: boolean;
  homeNote?: number;
  /** The lowest frequency and the octaves knob (op 'setRange'); either may be left out. */
  lowestHz?: number;
  octaves?: number;
  /** A colour as #rrggbb (op 'setColor'); '' puts back the standard one. name says whose: an antenna's
   *  highlight ('pitchAntenna' or 'volumeAntenna'), or '' for the case. */
  color?: string;
  /** A space preset's settings, as JSON text, or a MIDI file in base64 (op 'saveMidi'; the answer's text is its file name),
   *  or the accompaniments file (op 'saveAccompaniments'). */
  settings?: string;
  /** An instrument's voice and space presets (op 'saveInstrument'). */
  voice?: string;
  space?: string;
  /** The default a user voice preset was saved from. */
  basedOn?: string;
  sku?: string;
  /** Add a scene's ghosts to those there are (op 'loadScene'), rather than replace them. */
  add?: boolean;
  /** A switch's new state (op 'toggle'; name is the switch), or a preset's mark (op 'production'). */
  on?: boolean;
};

export type MenuLists = Record<ListKind, PresetInfo[]>;

// Unity's JsonUtility writes a missing string as "".
export type MenuReply = MenuLists & {
  seq: number;
  ok: boolean;
  error: string;
  op: string;
  kind: string;
  name: string;
  text: string;
  /** Sound Lab is in this build (development builds only) and switched on. */
  tinkerer: boolean;
  addons: AddOn[];
  /** Missing until the scene's switches are ready. */
  toggles?: Toggles;
  /** The theremin's pitch range now; missing (or not saved) before the theremin is ready. */
  range?: PitchRange;
  /** The ghost theremins there are, and whether one was made, moved or changed since it was saved or loaded;
   *  missing from older headset builds. */
  ghosts?: number;
  ghostsUnsaved?: boolean;
  /** The ghost scene playing: '' once its ghosts are gone or another was put on top. */
  scene?: string;
  /** What the headset's first launch played; '' or missing if it chose nothing. */
  firstInstrument?: string;
  /** The case's colour now, and the one it was made with, as #rrggbb; missing from older headset builds. */
  color?: string;
  standardColor?: string;
  /** Each antenna's highlight, likewise. */
  pitchColor?: string;
  standardPitchColor?: string;
  volumeColor?: string;
  standardVolumeColor?: string;
};

type MenuWindow = Window & {__thereminMenuInbox?: MenuReply[]; __thereminPageId?: string};
const menuWindow = () => window as MenuWindow;

// Every listener on the page gets every answer (the menu and the melody guide each listen), and
// one that starts late gets the last answer, which carries the lists, add-ons and switches.
const listeners = new Set<(reply: MenuReply) => void>();
let lastReply: MenuReply | null = null;
function drain() {
  const inbox = menuWindow().__thereminMenuInbox;
  if (!inbox) return;
  while (inbox.length) {
    const reply = inbox.shift()!;
    lastReply = reply;
    listeners.forEach(listener => listener(reply));
  }
}

/** Calls onReply with each answer, including the last one before. Returns the unsubscribe function. */
export function listenToMenu(onReply: (reply: MenuReply) => void) {
  if(mock)return mock.listen(onReply);
  if (listeners.size === 0) window.addEventListener('thereminMenu', drain);
  listeners.add(onReply);
  if (lastReply) onReply(lastReply);
  drain();
  return () => {
    listeners.delete(onReply);
    if (listeners.size === 0) window.removeEventListener('thereminMenu', drain);
  };
}

const REPLY_TIMEOUT_MS = 5000;
// Megabytes of recordings to write or read.
const SCENE_TIMEOUT_MS = 60000;
// The store's checkout stays open until the player closes it.
const PURCHASE_TIMEOUT_MS = 10 * 60 * 1000;

export class MenuError extends Error {}

/** Sends requests and matches answers to them by seq. */
export class MenuClient {
  // Shared, so two clients on one page never use the same number.
  private static seq = Date.now();
  private waiting = new Map<number, {resolve: (reply: MenuReply) => void; reject: (error: Error) => void; timer: number}>();

  receive(reply: MenuReply) {
    const waiter = this.waiting.get(reply.seq);
    if (!waiter) return;
    this.waiting.delete(reply.seq);
    clearTimeout(waiter.timer);
    waiter.resolve(reply);
  }

  // The headset reads one request slot a few times a second, so a request sent before the last
  // was answered could overwrite it: requests from every client on the page go one at a time.
  private static queue: Promise<unknown> = Promise.resolve();

  send(request: Omit<MenuRequest, 'page' | 'seq'>): Promise<MenuReply> {
    if(mock)return Promise.resolve().then(() => mock!.send(request));
    const task = MenuClient.queue.then(() => this.sendNow(request));
    MenuClient.queue = task.catch(() => undefined);
    return task;
  }

  private async sendNow(request: Omit<MenuRequest, 'page' | 'seq'>): Promise<MenuReply> {
    // Named by the headset on its first read of this page.
    const page = menuWindow().__thereminPageId;
    if (!page) throw new MenuError('The headset has not read this page yet.');
    const seq = ++MenuClient.seq;
    const reply = new Promise<MenuReply>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.waiting.delete(seq);
        reject(new MenuError('The headset has not answered.'));
      }, request.op === 'buy' ? PURCHASE_TIMEOUT_MS : request.op.endsWith('Scene') ? SCENE_TIMEOUT_MS : REPLY_TIMEOUT_MS);
      this.waiting.set(seq, {resolve, reject, timer});
    });
    const message=JSON.stringify({...request,page,seq} satisfies MenuRequest);
    localStorage.setItem(MENU_REQUEST_KEY,message);
    const answer = await reply.finally(()=>{
      if ((request.op==='guide' || request.op==='saveMidi') && localStorage.getItem(MENU_REQUEST_KEY)===message) localStorage.removeItem(MENU_REQUEST_KEY);
    });
    if (!answer.ok) throw new MenuError(answer.error || 'The headset refused.');
    return answer;
  }
}

export type Current = {voice?: {kind: ListKind; name: string; basedOn: string}; space?: {kind: ListKind; name: string}; instrument?: {kind: ListKind; name: string}};

export function readCurrent(): Current {
  try {
    const value = JSON.parse(localStorage.getItem(MENU_CURRENT_KEY) ?? 'null');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

export function writeCurrent(current: Current) {
  try {
    localStorage.setItem(MENU_CURRENT_KEY, JSON.stringify(current));
  } catch {
    // Kept for this visit only.
  }
}
