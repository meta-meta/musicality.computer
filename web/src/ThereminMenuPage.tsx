import {mock,previewPath} from './thereminMenu/mock.ts';
import {PitchLineSettings} from './thereminMenu/PitchLineSettings.tsx';
import {ThereminLogo} from './thereminMenu/ThereminLogo.tsx';
import {TABS, sectionColors, type TabId} from './thereminMenu/menuStyle.ts';
import {WithButtons} from './thereminMenu/ControllerButton.tsx';
import {useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import type {IconType} from 'react-icons';
import {
  LuChevronDown, LuGhost, LuGraduationCap, LuPalette, LuLock, LuMic, LuMonitor, LuMusic, LuPuzzle,
  LuScanFace, LuSettings, LuTag, LuWaves, LuWrench, LuBox, LuGamepad2, LuActivity,
} from 'react-icons/lu';
import {Badge, Box, Button, Collapsible, Flex, Heading, IconButton, Input, SimpleGrid, Stack, Tabs, Text} from '@chakra-ui/react';
import {useTitle} from './useTitle.tsx';
import {Switch} from './components/chakra-ui/switch.tsx';
import {Checkbox} from './components/chakra-ui/checkbox.tsx';
import {Toaster, toaster} from './components/chakra-ui/toaster.tsx';
import {MenuContent, MenuItem, MenuRoot, MenuTrigger} from './components/chakra-ui/menu.tsx';
import {DialogBody, DialogCloseTrigger, DialogContent, DialogHeader, DialogRoot, DialogTitle} from './components/chakra-ui/dialog.tsx';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {fromSettings, saveValues} from './thereminVoice/params.ts';
import {loadMacros, macroValues, readMacros, saveMacros} from './thereminVoice/macros.ts';
import {checkName, nextName} from './thereminVoice/presets.ts';
import {useDozenalLabels} from './thereminVoice/guide/useDozenalLabels.ts';
import {StudentGuide} from './thereminVoice/guide/StudentGuide.tsx';
import {DEFAULTS, MODELS, SETTINGS_KEY, loadSettings, readSettings} from './acoustics/model.ts';
import type {AcousticsSettings} from './acoustics/model.ts';
import {MenuClient, listenToMenu, readCurrent, writeCurrent} from './thereminMenu/headset.ts';
import type {AddOn, Current, ListKind, MenuLists, MenuReply, PitchRange, PresetInfo, ToggleId, Toggles} from './thereminMenu/headset.ts';
import {readKeyboard, saveKeyboard} from './thereminVoice/guide/keyboard.ts';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';

// The theremin's main menu, opened on the headset with the left controller's menu button
// (MusicalityVR's ThereminMenuBrowser). Voice and space presets are files on the headset: the
// defaults are made with the editors (the Sound Lab add-on, a development flag for now), and a
// user preset is a copy of a default as the knobs left it. A load writes the preset where the
// voice or space page keeps its settings, and the headset applies it from there.
//
// Layout: four colour-coded tabs (Sound, Display, Performance, Add-ons), each of folding sections.
// The open tab and each section's state are kept in this browser. Results show as toasts. In a
// development build a gear menu opens the Unity mock's settings; nothing else differs from the headset.

const EMPTY: MenuLists = {voiceDefault: [], voiceUser: [], spaceDefault: [], spaceUser: []};
const VOICE_EDITOR = '/theremin/voice?panel=controls';
const SPACE_EDITOR = '/acoustics?panel=controls';
const TAB_KEY = 'theremin.menu.tab.v1';
const FOLDED_KEY = 'theremin.menu.folded.v1';
const fixed = (digits: number, unit = '') => (value: number) => value.toFixed(digits) + unit;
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

function notify(title: string, type: 'success' | 'error' | 'info' = 'success') {
  toaster.create({title, type, duration: type === 'error' ? 6000 : 2500});
}

// ---- Layout ----

function useFolded() {
  const [folded, setFolded] = useState<Record<string, boolean>>(() => readStored(FOLDED_KEY, {}));
  const toggle = (id: string, open: boolean) => setFolded(f => {
    const next = {...f, [id]: !open};
    store(FOLDED_KEY, next);
    return next;
  });
  return [folded, toggle] as const;
}

function Section({id, title, icon: Icon, palette, index = 0, count = 1, detail, folded, onFold, children}: {
  id: string; title: string; icon: IconType; palette: string; index?: number; count?: number; detail?: string;
  folded: Record<string, boolean>; onFold: (id: string, open: boolean) => void; children: ReactNode;
}) {
  const open = !folded[id];
  const {accent, tint} = useMemo(() => sectionColors(palette, index, count), [palette, index, count]);
  return (
    <Collapsible.Root open={open} onOpenChange={event => onFold(id, event.open)}>
      <Box colorPalette={palette} borderWidth="1px" borderColor="border.subtle" borderInlineStartWidth="3px"
        borderInlineStartColor={accent} rounded="md" bg="bg.subtle">
        <Collapsible.Trigger asChild>
          <Flex as="button" width="100%" alignItems="center" gap={2} px={3} py={2} cursor="pointer" textAlign="left"
            bg={tint} roundedTop="md" roundedBottom={open ? 0 : 'md'}>
            <Box color={accent}><Icon/></Box>
            <Heading as="h2" size="sm" flex="1" color={accent}>{title}</Heading>
            <Box color="fg.muted" transition="transform 0.15s" transform={open ? 'rotate(0deg)' : 'rotate(-90deg)'}>
              <LuChevronDown/>
            </Box>
          </Flex>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <Stack gap={2} px={3} pb={3}>
            {detail && <Text fontSize="xs" color="fg.muted">{detail}</Text>}
            {children}
          </Stack>
        </Collapsible.Content>
      </Box>
    </Collapsible.Root>
  );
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
      <Button size="xs" variant="outline" colorPalette="green" onClick={() => onGet(addon)}>Store</Button>
    </Flex>
  );
}

// A detail may name controller buttons as [A], [Y] and so on.
function ToggleRow({label, detail, checked, disabled, onChange}: {
  label: string; detail?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <Flex gap={2} alignItems="center" borderWidth="1px" borderRadius="md" px={3} py={2} bg="bg">
      <Box flex="1">
        <Text>{label}</Text>
        {detail && <Text fontSize="xs" color="fg.muted"><WithButtons text={detail}/></Text>}
      </Box>
      <Switch size="md" checked={checked} disabled={disabled} aria-label={label}
        onCheckedChange={event => onChange(event.checked)}/>
    </Flex>
  );
}

// ---- Presets ----

function PresetList({title, presets, current, busy, onLoad, onDelete, empty}: {
  title: string;
  presets: PresetInfo[];
  current?: string;
  busy: boolean;
  onLoad: (name: string) => void;
  onDelete?: (name: string) => void;
  empty: string;
}) {
  // A delete asks once, on the same button.
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <Stack gap={1}>
      <Text fontSize="xs" color="fg.muted" textTransform="uppercase" letterSpacing="wider">{title}</Text>
      {presets.length === 0 && <Text fontSize="sm" color="fg.muted">{empty}</Text>}
      {presets.map(preset => (
        <Flex key={preset.name} gap={2} alignItems="center">
          <Button flex="1" justifyContent="flex-start" size="sm" disabled={busy}
            variant={preset.name === current ? 'solid' : 'outline'} aria-pressed={preset.name === current}
            onClick={() => onLoad(preset.name)}>{preset.name}</Button>
          {onDelete && (
            <Button size="sm" variant={confirming === preset.name ? 'solid' : 'ghost'} colorPalette="red" disabled={busy}
              onBlur={() => setConfirming(null)}
              onClick={() => {
                if (confirming !== preset.name) return setConfirming(preset.name);
                setConfirming(null);
                onDelete(preset.name);
              }}>{confirming === preset.name ? 'Delete?' : '×'}</Button>
          )}
        </Flex>
      ))}
    </Stack>
  );
}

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
          : <Button size="sm" colorPalette="green" disabled={busy} onClick={onGet}>Store</Button>}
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
  // What a user voice preset keeps besides the voice: the pitch range, and the tuning (A4).
  const [saveRange,setSaveRange]=useState(false);
  const [saveTuning,setSaveTuning]=useState(false);
  const [range,setRange]=useState<PitchRange|null>(null);
  const client = useMemo(() => new MenuClient(), []);
  const [lists, setLists] = useState<MenuLists>(EMPTY);
  const [addons, setAddons] = useState<AddOn[]>([]);
  const [tinkerer, setTinkerer] = useState(false);
  const [toggles, setToggles] = useState<Toggles | null>(null);
  const [connected, setConnected] = useState(false);
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<TabId>(() => {
    const stored = readStored<string>(TAB_KEY, 'sound');
    return TABS.some(t => t.id === stored) ? stored as TabId : 'sound';
  });
  const [folded, fold] = useFolded();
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
    setLists({voiceDefault: reply.voiceDefault ?? [], voiceUser: reply.voiceUser ?? [],
      spaceDefault: reply.spaceDefault ?? [], spaceUser: reply.spaceUser ?? []});
    setAddons(reply.addons ?? []);
    setTinkerer(!!reply.tinkerer);
    if (reply.toggles) setToggles(reply.toggles);
    if (reply.range?.saved) setRange(reply.range);
    client.receive(reply);
  }), [client]);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), 2000);
    return () => clearTimeout(timer);
  }, []);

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

  // ---- Voice ----

  const loadVoice = (kind: ListKind, name: string) => void run(mock?`Loaded ${name}.`:`Playing ${name}.`, async () => {
    const reply = await client.send({op: 'load', kind, name});
    const stored = JSON.parse(reply.text || 'null') as {macros?: unknown; basedOn?: string; tuning?: {saved?: boolean; a4?: number}} | null;
    // A preset saved with its tuning sets A4 here, where the headset reads it.
    const a4 = stored?.tuning?.saved ? stored.tuning.a4 : undefined;
    if (typeof a4 === 'number' && a4 >= 380 && a4 <= 500) saveKeyboard({...readKeyboard(), a4});
    // As the voice page loads a preset: a preset from before macros were saved keeps the current ones,
    // and each macro sets what it maps, as the knobs do.
    const hasMacros = !!stored && Array.isArray(stored.macros);
    const macros = hasMacros ? readMacros(stored!.macros) : loadMacros();
    const values = macros.reduce((settings, macro) => ({...settings, ...macroValues(macro)}), fromSettings(stored));
    saveValues(values);
    if (hasMacros) saveMacros(macros);
    const basedOn = kind === 'voiceDefault' ? name : stored?.basedOn || '';
    setCurrent({...readCurrent(), voice: {kind, name, basedOn}});
  });

  const saveVoice = (kind: ListKind, name: string, overwrite: boolean) => void run(`Saved ${name}.`, async () => {
    const basedOn = current.voice?.basedOn ?? '';
    await client.send({op: 'saveVoice', kind, name, overwrite, basedOn, saveRange:kind==='voiceUser' && saveRange,
      saveTuning: kind === 'voiceUser' && saveTuning, a4: readKeyboard().a4});
    setCurrent({...readCurrent(), voice: {kind, name, basedOn: kind === 'voiceDefault' ? name : basedOn}});
  });

  // ---- Space ----

  const [space, setSpaceState] = useState<AcousticsSettings>(loadSettings);
  const setSpace = (change: (settings: AcousticsSettings) => AcousticsSettings) => setSpaceState(settings => {
    const next = change(settings);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    return next;
  });
  // The room's size: its depth, with width and height in proportion.
  const resize = (depth: number) => setSpace(s => {
    const factor = depth / s.room.depth;
    const scaled = (value: number) => Math.min(50, Math.max(1, value * factor));
    return {...s, room: {...s.room, width: scaled(s.room.width), height: scaled(s.room.height), depth}};
  });

  const loadSpace = (kind: ListKind, name: string) => void run(`Using ${name}.`, async () => {
    const reply = await client.send({op: 'load', kind, name});
    const settings = readSettings(JSON.parse(reply.text || 'null'));
    setSpace(() => settings);
    setCurrent({...readCurrent(), space: {kind, name}});
  });

  const saveSpace = (kind: ListKind, name: string, overwrite: boolean) => void run(`Saved ${name}.`, async () => {
    await client.send({op: 'saveSpace', kind, name, overwrite, settings: JSON.stringify(space)});
    setCurrent({...readCurrent(), space: {kind, name}});
  });

  const remove = (kind: ListKind, name: string) => void run(`Deleted ${name}.`, async () => {
    await client.send({op: 'delete', kind, name});
    const now = readCurrent();
    if (now.voice?.kind === kind && now.voice.name === name) delete now.voice;
    if (now.space?.kind === kind && now.space.name === name) delete now.space;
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

  // Shown at once; the headset's answer says what it did.
  // The lowest-note knob's value. Shown at once; quick turns of the dial send one request at a time.
  const setLowest = (lowestHz: number) => {
    setRange(r => r && {...r, lowestHz});
    void run('', async () => {
      await client.send({op: 'setRange', lowestHz});
    });
  };

  const toggle = (name: ToggleId, on: boolean) => {
    setToggles(t => t && {...t, [name]: on});
    void run('', async () => {
      await client.send({op: 'toggle', name, on});
    });
  };

  const voiceName = (kind: ListKind) => current.voice?.kind === kind ? current.voice.name : undefined;
  const spaceName = (kind: ListKind) => current.space?.kind === kind ? current.space.name : undefined;
  const userVoiceName = nextName(lists.voiceUser, current.voice?.basedOn || 'My voice');
  const userSpaceName = nextName(lists.spaceUser, current.space?.name || 'My space');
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
              <Section id="voice" title="Voice presets" icon={LuMic} {...section('cyan', 0, 3)}
                detail="The knobs on the theremin play each preset's macros. Save keeps the voice as the knobs left it.">
                <Stack gap={1} fontSize="sm" css={{'& [data-part=control][data-state=unchecked]': {borderColor: 'border.emphasized'}}}>
                  <Text fontSize="xs" color="fg.muted">Also keep with my presets:</Text>
                  <Checkbox checked={saveRange} onCheckedChange={e => setSaveRange(!!e.checked)}>
                    Range <Text as="span" color="fg.muted">· lowest frequency, octaves and low-note distance</Text>
                  </Checkbox>
                  <Checkbox checked={saveTuning} onCheckedChange={e => setSaveTuning(!!e.checked)}>
                    Tuning <Text as="span" color="fg.muted">· A4</Text>
                  </Checkbox>
                </Stack>
                <SaveControls mine={lists.voiceUser} defaults={lists.voiceDefault} current={voiceName('voiceUser')}
                  suggested={userVoiceName} busy={busy || !connected} tinkerer={tinkerer} tinkererAddOn={addon('tinkerer')}
                  onGet={get} onSave={(name, asDefault, overwrite) => saveVoice(asDefault ? 'voiceDefault' : 'voiceUser', name, overwrite)}/>
                <SimpleGrid columns={{base: 1, md: 2}} gap={3}>
                  <PresetList title="Defaults" presets={lists.voiceDefault} current={voiceName('voiceDefault')} busy={busy}
                    onLoad={name => loadVoice('voiceDefault', name)}
                    onDelete={tinkerer ? name => remove('voiceDefault', name) : undefined}
                    empty="None yet: defaults are made in the voice editor."/>
                  <PresetList title="Mine" presets={lists.voiceUser} current={voiceName('voiceUser')} busy={busy}
                    onLoad={name => loadVoice('voiceUser', name)} onDelete={name => remove('voiceUser', name)}
                    empty="None yet: load a default, turn the knobs, and save."/>
                </SimpleGrid>
              </Section>

              <Section id="space" title="Space presets" icon={LuBox} {...section('cyan', 1, 3)} detail="The room the theremin sounds in.">
                <Flex gap={2} wrap="wrap">
                  {MODELS.map(model => (
                    <Button key={model.id} size="sm" variant={space.model === model.id ? 'solid' : 'outline'}
                      aria-pressed={space.model === model.id}
                      onClick={() => setSpace(s => ({...s, model: model.id}))}>{model.label}</Button>
                  ))}
                </Flex>
                <SimpleGrid columns={3} gap={3}>
                  <SpiralDial label="reverb" value={space.reverbSendDb} min={-60} max={20} perTurn={20}
                    initial={DEFAULTS.reverbSendDb} format={fixed(1, ' dB')}
                    onChange={value => setSpace(s => ({...s, reverbSendDb: value}))}/>
                  <SpiralDial label="room size" value={space.room.depth} min={1} max={50} perTurn={10}
                    initial={DEFAULTS.room.depth} format={fixed(1, ' m')} onChange={resize}/>
                  <SpiralDial label="clutter" value={space.room.clutter} min={0} max={1} perTurn={1}
                    initial={DEFAULTS.room.clutter} format={fixed(2)}
                    onChange={clutter => setSpace(s => ({...s, room: {...s.room, clutter}}))}/>
                </SimpleGrid>
                <SaveControls mine={lists.spaceUser} defaults={lists.spaceDefault} current={spaceName('spaceUser')}
                  suggested={userSpaceName} busy={busy || !connected} tinkerer={tinkerer} tinkererAddOn={addon('tinkerer')}
                  onGet={get} onSave={(name, asDefault, overwrite) => saveSpace(asDefault ? 'spaceDefault' : 'spaceUser', name, overwrite)}/>
                <SimpleGrid columns={{base: 1, md: 2}} gap={3}>
                  <PresetList title="Defaults" presets={lists.spaceDefault} current={spaceName('spaceDefault')} busy={busy}
                    onLoad={name => loadSpace('spaceDefault', name)}
                    onDelete={tinkerer ? name => remove('spaceDefault', name) : undefined}
                    empty="None yet: defaults are made in the space editor."/>
                  <PresetList title="Mine" presets={lists.spaceUser} current={spaceName('spaceUser')} busy={busy}
                    onLoad={name => loadSpace('spaceUser', name)} onDelete={name => remove('spaceUser', name)}
                    empty="None yet: turn the dials above and save."/>
                </SimpleGrid>
              </Section>

              <Section id="advanced" title="Advanced" icon={LuWrench} {...section('cyan', 2, 3)}
                detail="Go beyond the presets and design your own sounds. Menu, at the top of each editor, brings you back here.">
                {tinkerer
                  ? <Stack gap={2}>
                      <Flex gap={3} alignItems="center">
                        <Button size="sm" variant="outline" minW="8.5rem" onClick={() => window.location.assign(previewPath(VOICE_EDITOR))}>Voice editor</Button>
                        <Text fontSize="sm" color="fg.muted">Shape the theremin's tone, and choose what its knobs change.</Text>
                      </Flex>
                      <Flex gap={3} alignItems="center">
                        <Button size="sm" variant="outline" minW="8.5rem" onClick={() => window.location.assign(previewPath(SPACE_EDITOR))}>Space editor</Button>
                        <Text fontSize="sm" color="fg.muted">Build the room you hear it in, down to its walls and echoes.</Text>
                      </Flex>
                    </Stack>
                  : <Locked addon={addon('tinkerer')} what="Design your own voices and rooms" onGet={get}/>}
              </Section>
            </Stack>
          </Tabs.Content>

          <Tabs.Content value="display">
            <Stack gap={3}>
              <Section id="controllers" title="Controllers" icon={LuGamepad2} {...section('purple', 0, 5)}>
                {!toggles ? waiting : <>
                  <ToggleRow label="Controller models" checked={toggles.controllerModels}
                    onChange={on => toggle('controllerModels', on)}/>
                  <ToggleRow label="Controller tooltips" detail="Labels on the buttons that do something right now."
                    checked={toggles.controllerTooltips} onChange={on => toggle('controllerTooltips', on)}/>
                </>}
              </Section>
              <Section id="viz" title="Theremin viz" icon={LuActivity} {...section('purple', 1, 5)}>
                {!toggles ? waiting : <>
                  <ToggleRow label="Pitch line" detail="Coloured note marks along the pitch antenna, over piano-key shading." checked={toggles.freqViz} onChange={on => toggle('freqViz', on)}/>
                  <ToggleRow label="Amplitude viz" checked={toggles.ampViz} onChange={on => toggle('ampViz', on)}/>
                </>}
              </Section>
              <Section id="labels" title="Labels" icon={LuTag} {...section('purple', 2, 5)}>
                <ToggleRow label="Dozenal labels" detail="Pitch classes as 0–9, ૪, Ɛ." checked={dozenal} onChange={setDozenal}/>
              </Section>
              <Section id="keyboard" title="Pitch line and tuning" icon={LuPalette} {...section('purple', 3, 5)}>
                <PitchLineSettings pitchLine={toggles ? toggles.freqViz : null} onShowPitchLine={() => toggle('freqViz', true)}
                  lowestHz={range?.lowestHz ?? null} onLowest={setLowest}/>
              </Section>
              <Section id="scene" title="Scene" icon={LuScanFace} {...section('purple', 4, 5)}>
                {!toggles ? waiting : <>
                  <ToggleRow label="Waveform" checked={toggles.waveform} onChange={on => toggle('waveform', on)}/>
                  {toggles.mirrorAvailable && (
                    <ToggleRow label="Mirror" detail="[Y] shows and hides it; pointing at it, [Y] shows its size handles." checked={toggles.mirror}
                      onChange={on => toggle('mirror', on)}/>
                  )}
                </>}
              </Section>
            </Stack>
          </Tabs.Content>

          <Tabs.Content value="performance">
            <Section id="guide" title="Performance guide" icon={LuWaves} {...section('orange', 0, 1)}>
              <StudentGuide embedded/>
            </Section>
          </Tabs.Content>

          <Tabs.Content value="addons">
            <Section id="addons" title="Add-ons" icon={LuPuzzle} {...section('green', 0, 1)}>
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
