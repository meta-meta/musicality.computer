import {mock,previewPath} from './thereminMenu/mock.ts';
import {PitchLineSettings} from './thereminMenu/PitchLineSettings.tsx';
import {ThereminLogo} from './thereminMenu/ThereminLogo.tsx';
import {SPACE_SHADE, TABS, VOICE_SHADE, sectionColors, type TabId} from './thereminMenu/menuStyle.ts';
import {WithButtons} from './thereminMenu/ControllerButton.tsx';
import {MenuSection} from './thereminMenu/MenuChrome.tsx';
import {PresetList} from './thereminMenu/PresetList.tsx';
import {ToggleRow} from './thereminMenu/SettingRow.tsx';
import {Dropdown} from './components/Dropdown.tsx';
import {useFolded} from './thereminMenu/useFolded.ts';
import {useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import type {IconType} from 'react-icons';
import {
  LuGhost, LuPalette, LuLock, LuMic, LuPuzzle,
  LuScanFace, LuSettings, LuTag, LuWrench, LuBox, LuGamepad2, LuActivity, LuPiano,
  LuGauge, LuHouse, LuMoveHorizontal,
} from 'react-icons/lu';
import {Badge, Box, Button, Flex, Heading, IconButton, Input, SimpleGrid, Stack, Tabs, Text} from '@chakra-ui/react';
import {useTitle} from './useTitle.tsx';
import {Switch} from './components/chakra-ui/switch.tsx';
import {Checkbox} from './components/chakra-ui/checkbox.tsx';
import {Toaster, toaster} from './components/chakra-ui/toaster.tsx';
import {MenuContent, MenuItem, MenuRoot, MenuTrigger} from './components/chakra-ui/menu.tsx';
import {DialogBody, DialogCloseTrigger, DialogContent, DialogHeader, DialogRoot, DialogTitle} from './components/chakra-ui/dialog.tsx';
import {fromSettings, loadValues, saveValues, toSettings} from './thereminVoice/params.ts';
import {atKnobs, firstKnown, loadMacros, macroValues, positionsOf, readKnobs, readMacros, rememberKnobs, saveMacros} from './thereminVoice/macros.ts';
import {checkName, nextName} from './thereminVoice/presets.ts';
import {useDozenalLabels} from './thereminVoice/guide/useDozenalLabels.ts';
import {StudentGuide} from './thereminVoice/guide/StudentGuide.tsx';
import {loadSettings, SETTINGS_KEY, readSettings} from './acoustics/model.ts';
import {SPACE_PARAM_SET, withMacros, withSpaceValues} from './acoustics/spaceParams.ts';
import {CASE_SWATCHES, LIGHT_SWATCHES, ThereminColor} from './thereminMenu/ThereminColor.tsx';
import {MenuClient, listenToMenu, readCurrent, writeCurrent} from './thereminMenu/headset.ts';
import type {AddOn, Current, InstrumentPreset, ListKind, MenuLists, MenuReply, PitchRange, PresetHolds, PresetInfo, ToggleId, Toggles} from './thereminMenu/headset.ts';
import {addKeyboardNames, home, readKeyboard, saveKeyboard} from './thereminVoice/guide/keyboard.ts';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';

// The theremin's main menu, opened on the headset with the left controller's menu button
// (MusicalityVR's ThereminMenuBrowser). Presets are files on the headset. The voice and space presets
// are made with the editors (the Sound Lab add-on, a development flag for now); an instrument names
// one of each, with the macro knobs' positions and, if chosen, the range, tuning and home note. The player's
// instruments are their own; stock ones are made with Sound Lab. A load writes the voice and space
// where their editors keep their settings, and the headset applies them from there.
//
// Layout: four colour-coded tabs (Sound, Display, Performance, Add-ons), each of folding sections.
// The open tab and each section's state are kept in this browser. Results show as toasts. In a
// development build a gear menu opens the Unity mock's settings; nothing else differs from the headset.

const EMPTY: MenuLists = {voiceDefault: [], voiceUser: [], spaceDefault: [], spaceUser: [], instrumentDefault: [], instrumentUser: []};
const VOICE_EDITOR = '/theremin/voice?panel=controls';
const SPACE_EDITOR = '/acoustics?panel=controls';
const TAB_KEY = 'theremin.menu.tab.v1';
const FOLDED_KEY = 'theremin.menu.folded.v1';
// How long after the last turn of a range dial the headset's range is shown again.
const RANGE_SETTLE_MS = 600;

// The voice and space choosers in the colours of their editors' wordmarks.
const voiceAccent = sectionColors(VOICE_SHADE.palette, VOICE_SHADE.index, VOICE_SHADE.count).accent;
const spaceAccent = sectionColors(SPACE_SHADE.palette, SPACE_SHADE.index, SPACE_SHADE.count).accent;
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();


// The add-ons that lock parts of the menu, with their icons and what each one adds. A controller
// button named in the text is written [A], [B] and so on, and drawn as the button. The headset
// names them; Sound Lab's id is still "tinkerer", its name before 2026-12-19.
const ADDON_ICONS: Record<string, IconType> = {ghostHands: LuGhost, tinkerer: LuWrench};
const addonIcon = (id: string) => ADDON_ICONS[id] ?? LuPuzzle;
const ADDON_FEATURES: Record<string, string[]> = {
  ghostHands: [
    'Record a phrase with [A], and a ghost theremin plays it back on a loop.',
    'Layer ghosts to build up parts; hold one and press [B] to delete it.',
    'A metronome, and recordings that start on the beat.',
  ],
  tinkerer: [
    'Voice editor: shape the theremin\'s tone, and choose what its knobs change.',
    'Space editor: build the room you hear it in.',
    'Save your designs to the Defaults lists, and delete them.',
  ],
};

function readStored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Kept for this visit only.
  }
}

// The optional settings an instrument preset may hold: the same icon by its checkbox and on the presets.
const HOLDS: {key: keyof PresetHolds; label: string; detail: string; icon: ReactNode}[] = [
  {key: 'range', label: 'Range', detail: 'lowest frequency, octaves and low-note distance', icon: <LuMoveHorizontal/>},
  {key: 'tuning', label: 'Tuning', detail: 'A4', icon: <LuGauge/>},
  {key: 'homeNote', label: 'Home note', detail: 'the red note on the pitch line', icon: <LuHouse/>},
];
const heldBy = (preset: PresetHolds) => HOLDS.filter(({key}) => preset[key]);

function notify(title: string, type: 'success' | 'error' | 'info' = 'success') {
  toaster.create({title, type, duration: type === 'error' ? 6000 : 2500});
}

// ---- Layout ----

// The menu's sections, from MenuChrome (shared with the editors), folded state passed down.
function Section({folded, onFold, ...props}: Omit<Parameters<typeof MenuSection>[0], 'open' | 'onOpenChange'> & {
  folded: Record<string, boolean>; onFold: (id: string, open: boolean) => void;
}) {
  return <MenuSection {...props} open={!folded[props.id]} onOpenChange={onFold}/>;
}

// Something an add-on unlocks: the add-on's icon and a way to get it.
function Locked({addon, what, onGet}: {addon?: AddOn; what: string; onGet: (addon: AddOn) => void}) {
  if (!addon) return null;
  const Icon = addonIcon(addon.id);
  return (
    <Flex gap={2} alignItems="center" borderWidth="1px" borderStyle="dashed" rounded="md" px={3} py={2} color="fg.muted">
      <LuLock/>
      <Box color="green.fg"><Icon/></Box>
      <Text flex="1" fontSize="sm">{what} with {addon.name}</Text>
      <Button size="xs" variant="outline" colorPalette="orange" onClick={() => onGet(addon)}>Store</Button>
    </Flex>
  );
}

// ---- Presets ----

// Save and Save as, the same for every kind of preset. Save overwrites the player's preset that is
// loaded; Save as makes a new one, asking before it replaces one of the same name. With Sound Lab,
// Save as can also save a default; without it, that is shown locked.
function SaveControls({mine, defaults, current, suggested, busy, tinkerer, tinkererAddOn, onSave, onGet}: {
  mine: PresetInfo[];
  defaults: PresetInfo[];
  /** The player's own preset that is loaded, if one is. */
  current?: string;
  suggested: string;
  busy: boolean;
  tinkerer: boolean;
  tinkererAddOn?: AddOn;
  onSave: (name: string, asDefault: boolean, overwrite: boolean) => void;
  onGet: (addon: AddOn) => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [replacing, setReplacing] = useState<'mine' | 'default' | null>(null);
  const chosen = name || suggested;
  const problem = name ? checkName(name) : null;
  const finish = () => {
    setNaming(false);
    setName('');
    setReplacing(null);
  };
  const saveAs = (asDefault: boolean) => {
    const list = asDefault ? defaults : mine;
    const existing = list.find(preset => sameName(preset.name, chosen));
    const which = asDefault ? 'default' : 'mine';
    if (existing && replacing !== which) return setReplacing(which);
    // A replaced preset keeps its own name, whatever case was typed.
    onSave(existing?.name ?? chosen, asDefault, !!existing);
    finish();
  };
  if (!naming) {
    return (
      <Flex gap={2} wrap="wrap">
        {current && <Button size="sm" disabled={busy} onClick={() => onSave(current, false, true)}>Save “{current}”</Button>}
        <Button size="sm" variant={current ? 'outline' : 'solid'} disabled={busy} onClick={() => setNaming(true)}>Save as…</Button>
      </Flex>
    );
  }
  return (
    <Stack gap={2}>
      <Flex gap={2}>
        <Input size="sm" flex="1" value={name} placeholder={suggested} maxLength={48} autoFocus
          onChange={event => {
            setName(event.currentTarget.value);
            setReplacing(null);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !problem) saveAs(false);
            if (event.key === 'Escape') finish();
          }}/>
        <Button size="sm" disabled={busy || !!problem} colorPalette={replacing === 'mine' ? 'red' : undefined}
          onClick={() => saveAs(false)}>{replacing === 'mine' ? 'Replace?' : 'Save'}</Button>
        <Button size="sm" variant="ghost" onClick={finish}>Cancel</Button>
      </Flex>
      {problem && <Text fontSize="xs" color="fg.error">{problem}</Text>}
      {replacing && <Text fontSize="xs" color="fg.muted">“{chosen}” exists. Press again to replace it.</Text>}
      {tinkerer
        ? <Button size="sm" variant="outline" alignSelf="flex-start" disabled={busy || !!problem}
            colorPalette={replacing === 'default' ? 'red' : undefined}
            onClick={() => saveAs(true)}>{replacing === 'default' ? 'Replace default?' : 'Save as default'}</Button>
        : <Locked addon={tinkererAddOn} what="Save defaults" onGet={onGet}/>}
    </Stack>
  );
}

// ---- Add-ons ----

function AddOnRow({addon, busy, onGet, toggle, detail}: {
  addon: AddOn; busy: boolean; onGet: () => void; toggle?: ReactNode; detail?: string;
}) {
  const Icon = addonIcon(addon.id);
  return (
    <Stack gap={1} borderWidth="1px" borderRadius="md" px={3} py={2} bg="bg">
      <Flex gap={2} alignItems="center">
        <Box color="green.fg"><Icon/></Box>
        <Text flex="1" fontWeight="semibold">{addon.name}</Text>
        {toggle}
        {addon.owned
          ? <Badge colorPalette="green">{addon.devOnly ? '✔ development build' : '✔ owned'}</Badge>
          : <Button size="sm" colorPalette="orange" disabled={busy} onClick={onGet}>Store</Button>}
      </Flex>
      {ADDON_FEATURES[addon.id] && (
        <Box as="ul" ps={6} fontSize="sm" color="fg.muted" listStyleType="disc">
          {ADDON_FEATURES[addon.id].map(feature => <li key={feature}><WithButtons text={feature}/></li>)}
        </Box>
      )}
      {detail && <Text fontSize="xs" color="fg.muted" ps={6}>{detail}</Text>}
    </Stack>
  );
}

// ---- Development: the Unity mock ----

function DevelopmentMenu({addons}: {addons: AddOn[]}) {
  const [open, setOpen] = useState(false);
  if (!import.meta.env.DEV) return null;
  return (
    <>
      <MenuRoot positioning={{placement: 'bottom-end'}}>
        <MenuTrigger asChild>
          <IconButton size="xs" variant="ghost" aria-label="Development settings" color="fg.muted"><LuSettings/></IconButton>
        </MenuTrigger>
        <MenuContent>
          {mock
            ? <>
                <MenuItem value="mock" onClick={() => setOpen(true)}>Unity mock settings…</MenuItem>
                <MenuItem value="exit" onClick={() => window.location.assign('/theremin/menu')}>Exit preview</MenuItem>
              </>
            : <MenuItem value="preview" onClick={() => window.location.assign('/theremin/menu?mock=1')}>Preview with simulated Unity</MenuItem>}
        </MenuContent>
      </MenuRoot>
      {mock && (
        <DialogRoot open={open} onOpenChange={event => setOpen(event.open)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Unity mock</DialogTitle></DialogHeader>
            <DialogCloseTrigger/>
            <DialogBody>
              <Stack gap={3} pb={2} fontSize="sm">
                <Text color="fg.muted">Simulated add-ons and scene controls. Presets stay in this browser. No purchases or headset changes.</Text>
                {addons.map(addon => (
                  <Switch key={addon.id} checked={addon.owned} onCheckedChange={event => mock?.setOwned(addon.id, event.checked)}>
                    Own {addon.name}
                  </Switch>
                ))}
                <Button size="sm" variant="outline" alignSelf="flex-start" onClick={mock.reset}>Reset mock presets and switches</Button>
              </Stack>
            </DialogBody>
          </DialogContent>
        </DialogRoot>
      )}
    </>
  );
}

// ---- The page ----

export default function ThereminMenuPage() {
  useTitle('Theremin · musicality.computer');
  // What an instrument preset also keeps, where ticked: the pitch range, the tuning (A4) and the home note.
  // The ticks follow the loaded preset, so saving over it keeps what it held; null until ticked by hand.
  const [ticked,setTicked]=useState<PresetHolds|null>(null);
  const [range,setRange]=useState<PitchRange|null>(null);
  const rangeWanted = useRef<{lowestHz?: number; octaves?: number}>({});
  const rangeSending = useRef(false);
  const rangeTurned = useRef(0);
  const togglesSending = useRef<Partial<Toggles>>({});
  const client = useMemo(() => new MenuClient(), []);
  const [lists, setLists] = useState<MenuLists>(EMPTY);
  const [addons, setAddons] = useState<AddOn[]>([]);
  const [tinkerer, setTinkerer] = useState(false);
  const [toggles, setToggles] = useState<Toggles | null>(null);
  type PartColor = {color: string; standard: string};
  const [colors, setColors] = useState<{chassis?: PartColor; pitch?: PartColor; volume?: PartColor}>({});
  const [connected, setConnected] = useState(false);
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<TabId>(() => {
    const stored = readStored<string>(TAB_KEY, 'sound');
    return TABS.some(t => t.id === stored) ? stored as TabId : 'sound';
  });
  const [folded, fold] = useFolded(FOLDED_KEY);
  const [dozenal, setDozenal] = useDozenalLabels();
  const [current, setCurrentState] = useState<Current>(readCurrent);
  const setCurrent = (next: Current) => {
    setCurrentState(next);
    writeCurrent(next);
  };
  const addon = (id: string) => addons.find(a => a.id === id);

  // Every answer carries the lists, so any answer brings them up to date.
  useEffect(() => listenToMenu((reply: MenuReply) => {
    setConnected(true);
    setAddons(reply.addons ?? []);
    // The melody guide's answers (op 'guide') skip the lists, switches and Sound Lab to stay
    // cheap, but Unity's JsonUtility still writes them, as empty lists and all-false switches, so they
    // must not overwrite the real ones (they hid the pitch line, amplitude viz and mirror).
    if (reply.op !== 'guide') {
      setLists({voiceDefault: reply.voiceDefault ?? [], voiceUser: reply.voiceUser ?? [],
        spaceDefault: reply.spaceDefault ?? [], spaceUser: reply.spaceUser ?? [],
        instrumentDefault: reply.instrumentDefault ?? [], instrumentUser: reply.instrumentUser ?? []});
      setTinkerer(!!reply.tinkerer);
      const part = (color?: string, standard?: string) => color && standard ? {color, standard} : undefined;
      setColors({chassis: part(reply.color, reply.standardColor), pitch: part(reply.pitchColor, reply.standardPitchColor),
        volume: part(reply.volumeColor, reply.standardVolumeColor)});
      // A switch with a request in flight shows what was chosen: an answer to an older request still
      // carries its old state.
      if (reply.toggles) setToggles({...reply.toggles, ...togglesSending.current});
    }
    // Not while the dials are turned here: the answer may be to an older turn.
    if (reply.range?.saved && !rangeSending.current && Date.now() - rangeTurned.current > RANGE_SETTLE_MS) setRange(reply.range);
    client.receive(reply);
  }), [client]);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), 2000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(addKeyboardNames, []);

  const run = async (done: string, action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      if (done) notify(done);
    } catch (problem) {
      notify(problem instanceof Error ? problem.message : String(problem), 'error');
    } finally {
      setBusy(false);
    }
  };

  // ---- Instruments ----
  // An instrument is a voice preset and a space preset (the editors' own), the macro knobs where they
  // were, and the pitch range, tuning and home note if saved with it. Choosing a voice or a space here loads that
  // preset; Save keeps the lot under a name.

  // A voice or a space leaves the knobs where they are, as its presets do in the editors; an instrument
  // sets them.
  const knobsNow = () => firstKnown(readKnobs(), positionsOf(loadMacros()), positionsOf(loadSettings().macros));
  /** Writes a voice preset where the voice page keeps its settings, its macros setting what they map. */
  const applyVoice = (text: string, knobs = knobsNow()) => {
    const stored = JSON.parse(text || 'null') as {macros?: unknown} | null;
    // A preset from before macros were saved keeps the current ones.
    const hasMacros = !!stored && Array.isArray(stored.macros);
    const macros = atKnobs(hasMacros ? readMacros(stored!.macros) : loadMacros(), knobs);
    saveValues(macros.reduce((settings, macro) => ({...settings, ...macroValues(macro)}), fromSettings(stored)));
    saveMacros(macros);
  };
  /** Writes a space preset where the space editor keeps its settings, its macros setting what they map. */
  const applySpace = (text: string, knobs = knobsNow()) => {
    const space = readSettings(JSON.parse(text || 'null'));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(withMacros(space, atKnobs(space.macros, knobs))));
  };
  // A knob turned by hand while the menu is open: the editors' settings follow it, as they do in the editors.
  useEffect(() => {
    const onKnob = (event: Event) => {
      const {index, value} = (event as CustomEvent<{index: number; value: number}>).detail ?? {};
      if (!Number.isInteger(index) || index < 0 || !Number.isFinite(value)) return;
      const turned = Math.min(1, Math.max(0, value));
      rememberKnobs(Array.from({length: index + 1}, (_, i) => i === index ? turned : undefined));
      const macros = loadMacros();
      if (macros[index] && macros[index].value !== turned) {
        const next = {...macros[index], value: turned};
        saveValues({...loadValues(), ...macroValues(next)});
        saveMacros(macros.map((macro, i) => i === index ? next : macro));
      }
      const space = loadSettings();
      if (space.macros[index] && space.macros[index].value !== turned) {
        const next = {...space.macros[index], value: turned};
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({...withSpaceValues(space, macroValues(next, SPACE_PARAM_SET)),
          macros: space.macros.map((macro, i) => i === index ? next : macro)}));
      }
    };
    window.addEventListener('thereminKnob', onKnob);
    return () => window.removeEventListener('thereminKnob', onKnob);
  }, []);

  const loadVoice = (name: string) => void run(`Voice: ${name}.`, async () => {
    applyVoice((await client.send({op: 'load', kind: 'voiceDefault', name})).text);
    setCurrent({...readCurrent(), voice: {kind: 'voiceDefault', name, basedOn: name}});
  });

  const loadSpace = (name: string) => void run(`Space: ${name}.`, async () => {
    applySpace((await client.send({op: 'load', kind: 'spaceDefault', name})).text);
    setCurrent({...readCurrent(), space: {kind: 'spaceDefault', name}});
  });

  const loadInstrument = (kind: ListKind, name: string) => void run('', async () => {
    const reply = await client.send({op: 'load', kind, name});
    const stored = JSON.parse(reply.text || 'null') as Partial<InstrumentPreset> | null;
    if (!stored) throw new Error(`“${name}” is empty.`);
    // Its tuning and home note are set here, where the headset reads them; its range the headset has applied.
    const a4 = stored.tuning?.saved ? stored.tuning.a4 : undefined;
    if (typeof a4 === 'number' && a4 >= 380 && a4 <= 500) saveKeyboard({...readKeyboard(), a4});
    const homeNote = stored.homeNote?.saved ? stored.homeNote : undefined;
    if (homeNote?.follows) saveKeyboard({...readKeyboard(), mode: 'song'});
    else if (homeNote && Number.isInteger(homeNote.note) && homeNote.note >= 0 && homeNote.note < 12)
      saveKeyboard({...readKeyboard(), mode: 'custom', custom: homeNote.note});
    const next: Current = {...readCurrent(), instrument: {kind, name}};
    // A voice or space that is gone leaves what plays, and says so.
    const missing: string[] = [];
    if (Array.isArray(stored.knobs)) rememberKnobs(stored.knobs);
    const knobs = knobsNow();
    if (stored.voice) {
      try {
        applyVoice((await client.send({op: 'load', kind: 'voiceDefault', name: stored.voice})).text, knobs);
        next.voice = {kind: 'voiceDefault', name: stored.voice, basedOn: stored.voice};
      } catch {
        missing.push(`the voice “${stored.voice}”`);
      }
    } else applyVoice(JSON.stringify({...toSettings(loadValues()), macros: loadMacros()}), knobs);
    if (stored.space) {
      try {
        applySpace((await client.send({op: 'load', kind: 'spaceDefault', name: stored.space})).text, knobs);
        next.space = {kind: 'spaceDefault', name: stored.space};
      } catch {
        missing.push(`the space “${stored.space}”`);
      }
    } else applySpace(localStorage.getItem(SETTINGS_KEY) ?? 'null', knobs);
    setCurrent(next);
    setTicked(null);
    if (missing.length) notify(`Playing ${name}, but ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} gone: the current one stays.`, 'info');
    else notify(mock ? `Loaded ${name}.` : `Playing ${name}.`);
  });

  const loaded = current.instrument && lists[current.instrument.kind].find(preset => preset.name === current.instrument!.name);
  const keep: PresetHolds = ticked ?? {range: loaded?.range, tuning: loaded?.tuning, homeNote: loaded?.homeNote};

  const saveInstrument = (kind: ListKind, name: string, overwrite: boolean) => void run(`Saved ${name}.`, async () => {
    const now = readCurrent();
    const keyboard = readKeyboard();
    await client.send({op: 'saveInstrument', kind, name, overwrite,
      voice: now.voice?.kind === 'voiceDefault' ? now.voice.name : now.voice?.basedOn ?? '',
      space: now.space?.kind === 'spaceDefault' ? now.space.name : '',
      saveRange: !!keep.range, saveTuning: !!keep.tuning, a4: keyboard.a4,
      // Following a piece is kept as that, not as the note the piece now gives.
      saveHome: !!keep.homeNote, homeFollows: keyboard.mode === 'song', homeNote: home(keyboard)});
    setCurrent({...readCurrent(), instrument: {kind, name}});
    setTicked(null);
  });

  const remove = (kind: ListKind, name: string) => void run(`Deleted ${name}.`, async () => {
    await client.send({op: 'delete', kind, name});
    const now = readCurrent();
    if (now.instrument?.kind === kind && now.instrument.name === name) delete now.instrument;
    setCurrent(now);
  });

  // ---- Add-ons and switches ----

  // The store's checkout where the headset has one; a placeholder for the rest for now.
  const get = (item: AddOn) => {
    if (!item.sku || item.devOnly) return notify(`${item.name} is not in the store yet.`, 'info');
    void run(`${item.name} is yours.`, async () => {
      await client.send({op: 'buy', sku: item.sku});
    });
  };

  // The range dials. Shown at once. The headset reads a request a few times a second, so a turn
  // keeps only its latest value: one request is in flight at a time, and the next carries whatever
  // the dials say once it is answered.
  const setLowest = (lowestHz: number) => changeRange({lowestHz});
  const setOctaves = (octaves: number) => changeRange({octaves});
  const changeRange = (change: {lowestHz?: number; octaves?: number}) => {
    setRange(r => r && {...r, ...change});
    rangeWanted.current = {...rangeWanted.current, ...change};
    rangeTurned.current = Date.now();
    sendRange();
  };
  const sendRange = () => {
    const wanted = rangeWanted.current;
    if (rangeSending.current || (wanted.lowestHz === undefined && wanted.octaves === undefined)) return;
    rangeWanted.current = {};
    rangeSending.current = true;
    client.send({op: 'setRange', ...wanted})
      .catch(problem => notify(problem instanceof Error ? problem.message : String(problem), 'error'))
      .finally(() => {
        rangeSending.current = false;
        rangeTurned.current = Date.now();
        sendRange();
      });
  };

  const toggle = (name: ToggleId, on: boolean) => {
    setToggles(t => t && {...t, [name]: on});
    togglesSending.current = {...togglesSending.current, [name]: on};
    client.send({op: 'toggle', name, on})
      .then(() => finish(), problem => {
        finish();
        notify(problem instanceof Error ? problem.message : String(problem), 'error');
        // Refused: show the headset's own state.
        client.send({op: 'list'}).catch(() => undefined);
      });
    // Its own answer has arrived (or failed): later answers say how it stands, unless it was flipped again.
    function finish() {
      if (togglesSending.current[name] === on) {
        const rest = {...togglesSending.current};
        delete rest[name];
        togglesSending.current = rest;
      }
    }
  };

  const instrumentName = (kind: ListKind) => current.instrument?.kind === kind ? current.instrument.name : undefined;
  const userInstrumentName = nextName(lists.instrumentUser, 'My preset');
  // The voice and space playing, as the editors' presets name them ('' when it is none of them).
  const playingVoice = current.voice?.kind === 'voiceDefault' ? current.voice.name : current.voice?.basedOn ?? '';
  const playingSpace = current.space?.kind === 'spaceDefault' ? current.space.name : '';
  // A section's colour: its tab's, in the shade for its place among the tab's sections.
  const section = (palette: string, index = 0, count = 1) => ({palette, index, count, folded, onFold: fold});
  const waiting = <Text fontSize="sm" color="fg.muted">Shown once the headset answers.</Text>;

  return (
    <Box minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice" p={3}>
      <Toaster/>
      <Stack gap={3} maxW="720px" mx="auto">
        <Flex alignItems="center" gap={2}>
          <Heading as="h1" flex="1" lineHeight={0} py={1}><ThereminLogo/></Heading>
          {busy && <Text fontSize="xs" color="fg.muted">Working…</Text>}
          {mock && <Badge colorPalette="cyan" size="sm">mock</Badge>}
          <DevelopmentMenu addons={addons}/>
        </Flex>
        {!connected && (
          <Text fontSize="sm" color="fg.muted">
            {waited ? 'Waiting for the headset. The presets are kept on it, so this menu works in the theremin app.' : 'Connecting…'}
          </Text>
        )}

        <Tabs.Root value={tab} lazyMount unmountOnExit variant="line" fitted
          onValueChange={event => {
            setTab(event.value as TabId);
            store(TAB_KEY, event.value);
          }}>
          <Tabs.List>
            {TABS.map(({id, label, icon: Icon, palette}) => (
              <Tabs.Trigger key={id} value={id} colorPalette={palette}>
                <Box color={`${palette}.fg`}><Icon/></Box>{label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          <Tabs.Content value="sound">
            <Stack gap={3}>
              <Section id="instrument" title="Instrument Presets" icon={LuPiano} {...section('cyan', 0, 2)}
                detail="Pick a preset to play, or choose a voice and a space, set the knobs, and save your own.">
                <SimpleGrid columns={{base: 1, md: 2}} gap={3}>
                  <PresetList title="Stock" marks={heldBy} presets={lists.instrumentDefault} current={instrumentName('instrumentDefault')} busy={busy}
                    onLoad={name => loadInstrument('instrumentDefault', name)}
                    empty="None yet."/>
                  <PresetList title="Mine" marks={heldBy} presets={lists.instrumentUser} current={instrumentName('instrumentUser')} busy={busy}
                    onLoad={name => loadInstrument('instrumentUser', name)} onDelete={name => remove('instrumentUser', name)}
                    empty="None yet."/>
                </SimpleGrid>
                <Text fontSize="xs" color="fg.muted" textTransform="uppercase" letterSpacing="wider" borderTopWidth="1px" pt={3}>Edit and save</Text>
                <SimpleGrid columns={{base: 1, sm: 2}} gap={3}>
                  <Stack gap={1}>
                    <Flex alignItems="center" gap={2} color={voiceAccent}><LuMic/><Text fontSize="sm" fontWeight="semibold">Voice</Text></Flex>
                    <Dropdown aria-label="Voice" placeholder="Choose a voice" style={{width: '100%'}} value={playingVoice} disabled={busy || !connected}
                      items={[...(playingVoice && !lists.voiceDefault.some(p => p.name === playingVoice) ? [{label: `${playingVoice} (gone)`, value: playingVoice}] : []),
                        ...lists.voiceDefault.map(p => ({label: p.name, value: p.name}))]}
                      onValueChange={(name: string) => name && loadVoice(name)}/>
                  </Stack>
                  <Stack gap={1}>
                    <Flex alignItems="center" gap={2} color={spaceAccent}><LuBox/><Text fontSize="sm" fontWeight="semibold">Space</Text></Flex>
                    <Dropdown aria-label="Space" placeholder="Choose a space" style={{width: '100%'}} value={playingSpace} disabled={busy || !connected}
                      items={[...(playingSpace && !lists.spaceDefault.some(p => p.name === playingSpace) ? [{label: `${playingSpace} (gone)`, value: playingSpace}] : []),
                        ...lists.spaceDefault.map(p => ({label: p.name, value: p.name}))]}
                      onValueChange={(name: string) => name && loadSpace(name)}/>
                  </Stack>
                </SimpleGrid>
                <Stack gap={1} fontSize="sm" css={{'& [data-part=control][data-state=unchecked]': {borderColor: 'border.emphasized'}}}>
                  <Text fontSize="xs" color="fg.muted">Also keep with the preset:</Text>
                  {HOLDS.map(({key, label, detail, icon}) => (
                    <Checkbox key={key} checked={!!keep[key]} onCheckedChange={e => setTicked({...keep, [key]: !!e.checked})}>
                      <Flex as="span" gap={2} alignItems="center">
                        <Box as="span" color="fg.muted" flexShrink={0}>{icon}</Box>
                        <span>{label} <Text as="span" color="fg.muted">· {detail}</Text></span>
                      </Flex>
                    </Checkbox>
                  ))}
                </Stack>
                <SaveControls mine={lists.instrumentUser} defaults={lists.instrumentDefault} current={instrumentName('instrumentUser')}
                  suggested={userInstrumentName} busy={busy || !connected} tinkerer={tinkerer} tinkererAddOn={addon('tinkerer')}
                  onGet={get} onSave={(name, asDefault, overwrite) => saveInstrument(asDefault ? 'instrumentDefault' : 'instrumentUser', name, overwrite)}/>
              </Section>

              {/* The editors are Sound Lab's; without it the section is not there at all (Add-ons sells it). */}
              {tinkerer && <Section id="advanced" title="Advanced" icon={LuWrench} {...section('cyan', 1, 2)}
                detail="Go beyond the presets and design your own sounds. Menu, at the top of each editor, brings you back here.">
                <Stack gap={2}>
                  <Flex gap={3} alignItems="center">
                    <Button size="sm" variant="outline" minW="8.5rem" onClick={() => window.location.assign(previewPath(VOICE_EDITOR))}>Voice editor</Button>
                    <Text fontSize="sm" color="fg.muted">Shape the theremin's tone, and choose what its knobs change.</Text>
                  </Flex>
                  <Flex gap={3} alignItems="center">
                    <Button size="sm" variant="outline" minW="8.5rem" onClick={() => window.location.assign(previewPath(SPACE_EDITOR))}>Space editor</Button>
                    <Text fontSize="sm" color="fg.muted">Build the room you hear it in, down to its walls and echoes.</Text>
                  </Flex>
                </Stack>
              </Section>}
            </Stack>
          </Tabs.Content>

          <Tabs.Content value="display">
            <Stack gap={3}>
              <Section id="controllers" title="Controllers" icon={LuGamepad2} {...section('purple', 0, 5)}>
                {!toggles ? waiting : <>
                  <ToggleRow label="Controller models" detail="Shows a 3D model of each controller in its place." checked={toggles.controllerModels}
                    onChange={on => toggle('controllerModels', on)}/>
                  <ToggleRow label="Controller tooltips" detail="Labels each button with its current assignment."
                    checked={toggles.controllerTooltips} onChange={on => toggle('controllerTooltips', on)}/>
                  <ToggleRow label="Pitch in Hz" detail="Shows the pitch your hand is at, just past the butt of the right controller. Dimmed while the theremin is silent."
                    checked={!!toggles.controllerPitch} onChange={on => toggle('controllerPitch', on)}/>
                </>}
              </Section>
              <Section id="viz" title="Pitch and volume displays" icon={LuActivity} {...section('purple', 1, 5)}>
                {!toggles ? waiting : <>
                  <ToggleRow label="Pitch line" detail="Shows where each note is in the air between the pitch antenna and your hand. The longest marks, in red, are the home note."
                    checked={toggles.freqViz} onChange={on => toggle('freqViz', on)}/>
                  <ToggleRow label="Pitch line labels" detail="Names the notes under the pitch line, as in the preview below."
                    checked={!!toggles.freqLabels} disabled={!toggles.freqViz} onChange={on => toggle('freqLabels', on)}/>
                  <ToggleRow label="Amplitude curve" detail="Shows how loud each height above the volume antenna is: the wider the line, the louder. The lines below your hand light up." checked={toggles.ampViz} onChange={on => toggle('ampViz', on)}/>
                </>}
              </Section>
              <Section id="labels" title="Labels" icon={LuTag} {...section('purple', 2, 5)}>
                <ToggleRow label="Dozenal labels" detail="Pitch classes as 0–9, ૪, Ɛ." checked={dozenal} onChange={setDozenal}/>
              </Section>
              <Section id="keyboard" title="Pitch line and tuning" icon={LuPalette} {...section('purple', 3, 5)}>
                <PitchLineSettings pitchLine={toggles ? toggles.freqViz : null} onShowPitchLine={() => toggle('freqViz', true)}
                  range={range} onLowest={setLowest} onOctaves={setOctaves}/>
              </Section>
              <Section id="scene" title="Scene" icon={LuScanFace} {...section('purple', 4, 5)}>
                {!toggles ? waiting : <>
                  {colors.chassis && <ThereminColor client={client} label="Theremin color" swatches={CASE_SWATCHES}
                    detail="The color of the theremin's case. Lit in your room, it looks lighter than the swatch." {...colors.chassis}/>}
                  {colors.pitch && <ThereminColor client={client} part="pitchAntenna" label="Pitch antenna color" swatches={LIGHT_SWATCHES}
                    detail="The highlight on the upright antenna, and the marker at your right hand." {...colors.pitch}/>}
                  {colors.volume && <ThereminColor client={client} part="volumeAntenna" label="Volume antenna color" swatches={LIGHT_SWATCHES}
                    detail="The highlight on the loop, and the marker at your left hand." {...colors.volume}/>}
                  <ToggleRow label="Chrome antennas" detail="Makes both antennas solid chrome instead of glass. Their highlights keep the colors above."
                    checked={!!toggles.chromeAntennas} onChange={on => toggle('chromeAntennas', on)}/>
                  <ToggleRow label="Waveform" detail="A live picture of the sound wave you are making. Grab it to move it, or use two hands to resize it." checked={toggles.waveform} onChange={on => toggle('waveform', on)}/>
                  {toggles.mirrorAvailable && (
                    <ToggleRow label="Mirror" detail="Shows the mixed reality visuals in a real mirror when you stand in front of one. You need to place it by hand over the actual mirror in your space. Point at it and press [Y] or [B], whichever hand is pointing, to show or hide its size handles."
                      checked={toggles.mirror}
                      onChange={on => toggle('mirror', on)}/>
                  )}
                </>}
              </Section>
            </Stack>
          </Tabs.Content>

          <Tabs.Content value="performance">
            <StudentGuide menu={{folded, onFold: fold}}/>
          </Tabs.Content>

          <Tabs.Content value="addons">
            <Section id="addons" title="Add-ons" icon={LuPuzzle} {...section('orange', 0, 1)}>
              {addons.length === 0 && waiting}
              {addons.map(item => (
                <AddOnRow key={item.id} addon={item} busy={busy} onGet={() => get(item)}
                  toggle={item.id === 'ghostHands' && toggles?.ghostHandsOwned && (
                    <Switch size="md" checked={toggles.ghostHands} aria-label={`${item.name} on`}
                      onCheckedChange={event => toggle('ghostHands', event.checked)}/>
                  )}
                  detail={item.id === 'ghostHands' && item.owned ? 'Switched off, the ghosts and the metronome are hidden.' : undefined}/>
              ))}
            </Section>
          </Tabs.Content>
        </Tabs.Root>
      </Stack>
    </Box>
  );
}
