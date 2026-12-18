import {mock,previewPath} from './thereminMenu/mock.ts';
import {KeyboardSettings} from './thereminMenu/KeyboardSettings.tsx';
import {useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {Badge, Box, Button, Flex, Heading, Input, SimpleGrid, Stack, Text} from '@chakra-ui/react';
import {useTitle} from './useTitle.tsx';
import {Switch} from './components/chakra-ui/switch.tsx';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {fromSettings, saveValues} from './thereminVoice/params.ts';
import {loadMacros, macroValues, readMacros, saveMacros} from './thereminVoice/macros.ts';
import {checkName, nextName} from './thereminVoice/presets.ts';
import {DEFAULTS, MODELS, SETTINGS_KEY, loadSettings, readSettings} from './acoustics/model.ts';
import type {AcousticsSettings} from './acoustics/model.ts';
import {MenuClient, listenToMenu, readCurrent, writeCurrent} from './thereminMenu/headset.ts';
import type {AddOn, Current, ListKind, MenuLists, MenuReply, PresetInfo, ToggleId, Toggles} from './thereminMenu/headset.ts';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';

// The theremin's main menu, opened on the headset with the left controller's menu button
// (MusicalityVR's ThereminMenuBrowser). Voice and space presets are files on the headset: the
// defaults are made with the editors (the Tinkerer add-on, a development flag for now), and a
// user preset is a copy of a default as the knobs left it. A load writes the preset where the
// voice or space page keeps its settings, and the headset applies it from there.

const EMPTY: MenuLists = {voiceDefault: [], voiceUser: [], spaceDefault: [], spaceUser: []};
const VOICE_EDITOR = '/theremin/voice?panel=controls';
const SPACE_EDITOR = '/acoustics?panel=controls';
const fixed = (digits: number, unit = '') => (value: number) => value.toFixed(digits) + unit;

function Section({title, detail, children}: {title: string; detail?: string; children: ReactNode}) {
  return (
    <Stack gap={2} borderTopWidth="1px" pt={3}>
      <Heading as="h2" size="sm">{title}</Heading>
      {detail && <Text fontSize="xs" color="fg.muted">{detail}</Text>}
      {children}
    </Stack>
  );
}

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

function SaveRow({placeholder, busy, onSave, extra}: {
  placeholder: string;
  busy: boolean;
  onSave: (name: string) => void;
  extra?: (name: string, problem: string | null) => ReactNode;
}) {
  const [name, setName] = useState('');
  const problem = name ? checkName(name) : null;
  const chosen = name || placeholder;
  return (
    <Stack gap={1}>
      <Flex gap={2}>
        <Input size="sm" flex="1" value={name} placeholder={placeholder} maxLength={48}
          onChange={event => setName(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !problem) {
              onSave(chosen);
              setName('');
            }
          }}/>
        <Button size="sm" disabled={busy || !!problem} onClick={() => {
          onSave(chosen);
          setName('');
        }}>Save</Button>
        {extra?.(chosen, problem)}
      </Flex>
      {problem && <Text fontSize="xs" color="fg.error">{problem}</Text>}
    </Stack>
  );
}

function ToggleRow({label, detail, checked, disabled, onChange}: {
  label: string; detail?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <Flex gap={2} alignItems="center" borderWidth="1px" borderRadius="md" px={3} py={2}>
      <Box flex="1">
        <Text>{label}</Text>
        {detail && <Text fontSize="xs" color="fg.muted">{detail}</Text>}
      </Box>
      <Switch size="md" checked={checked} disabled={disabled} aria-label={label}
        onCheckedChange={event => onChange(event.checked)}/>
    </Flex>
  );
}

function AddOnRow({addon, busy, onBuy, toggle}: {addon: AddOn; busy: boolean; onBuy: () => void; toggle?: ReactNode}) {
  return (
    <Flex gap={2} alignItems="center" borderWidth="1px" borderRadius="md" px={3} py={2}>
      <Text flex="1">{addon.name}</Text>
      {toggle}
      {addon.devOnly
        ? <Badge colorPalette={addon.owned ? 'green' : 'gray'}>{addon.owned ? '✔ development build' : 'not available'}</Badge>
        : addon.owned
          ? <Badge colorPalette="green">✔ owned</Badge>
          : <Button size="sm" disabled={busy} onClick={onBuy}>{addon.known ? 'Get it' : 'Store'}</Button>}
    </Flex>
  );
}

export default function ThereminMenuPage() {
  useTitle('Theremin · musicality.computer');
  const [saveRange,setSaveRange]=useState(false);
  const client = useMemo(() => new MenuClient(), []);
  const [lists, setLists] = useState<MenuLists>(EMPTY);
  const [addons, setAddons] = useState<AddOn[]>([]);
  const student = addons.some(addon => addon.id === 'student' && addon.owned);
  const [tinkerer, setTinkerer] = useState(false);
  const [toggles, setToggles] = useState<Toggles | null>(null);
  const [connected, setConnected] = useState(false);
  const [waited, setWaited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [current, setCurrentState] = useState<Current>(readCurrent);
  const setCurrent = (next: Current) => {
    setCurrentState(next);
    writeCurrent(next);
  };

  // Every answer carries the lists, so any answer brings them up to date.
  useEffect(() => listenToMenu((reply: MenuReply) => {
    setConnected(true);
    setLists({voiceDefault: reply.voiceDefault ?? [], voiceUser: reply.voiceUser ?? [],
      spaceDefault: reply.spaceDefault ?? [], spaceUser: reply.spaceUser ?? []});
    setAddons(reply.addons ?? []);
    setTinkerer(!!reply.tinkerer);
    if (reply.toggles) setToggles(reply.toggles);
    client.receive(reply);
  }), [client]);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), 2000);
    return () => clearTimeout(timer);
  }, []);

  const run = async (done: string, action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await action();
      setStatus(done);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };

  // ---- Voice ----

  const loadVoice = (kind: ListKind, name: string) => void run(mock?`Loaded ${name}.`:`Playing ${name}.`, async () => {
    const reply = await client.send({op: 'load', kind, name});
    const stored = JSON.parse(reply.text || 'null') as {macros?: unknown; basedOn?: string} | null;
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

  const saveVoice = (kind: ListKind, name: string) => void run(`Saved ${name}.`, async () => {
    const basedOn = current.voice?.basedOn ?? '';
    await client.send({op: 'saveVoice', kind, name, overwrite: true, basedOn, saveRange:kind==='voiceUser' && saveRange});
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

  const saveSpace = (kind: ListKind, name: string) => void run(`Saved ${name}.`, async () => {
    await client.send({op: 'saveSpace', kind, name, overwrite: true, settings: JSON.stringify(space)});
    setCurrent({...readCurrent(), space: {kind, name}});
  });

  const remove = (kind: ListKind, name: string) => void run(`Deleted ${name}.`, async () => {
    await client.send({op: 'delete', kind, name});
    const now = readCurrent();
    if (now.voice?.kind === kind && now.voice.name === name) delete now.voice;
    if (now.space?.kind === kind && now.space.name === name) delete now.space;
    setCurrent(now);
  });

  const buy = (addon: AddOn) => void run(`${addon.name} is yours.`, async () => {
    await client.send({op: 'buy', sku: addon.sku});
  });

  // Shown at once; the headset's answer says what it did.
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

  return (
    <Box minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice" p={3}>
      <Stack gap={3} maxW="720px" mx="auto">
        <Flex alignItems="center" gap={2}>
          <Heading as="h1" size="md" flex="1">Theremin</Heading>
          {(student || (!connected && waited && !('__thereminPageId' in window))) &&
            <Button asChild size="sm" variant="outline"><a href={student?previewPath("/theremin/performance?headset=1"):"/theremin/performance"}>Performance guide</a></Button>}
          {busy && <Text fontSize="xs" color="fg.muted">Working…</Text>}
        </Flex>
        {mock && <Box as="details" borderWidth="1px" rounded="md" px={3} py={2} fontSize="sm">
          <summary style={{cursor:'pointer'}}><Badge colorPalette="cyan">Unity mock</Badge> Preview settings</summary>
          <Stack gap={2} pt={2}>
            <Text color="fg.muted">Simulated add-ons and scene controls. Presets stay in this browser. No purchases or headset changes.</Text>
            <Flex wrap="wrap" gap={3}>
              {addons.map(a=><label key={a.id}><input type="checkbox" checked={a.owned}
                onChange={e=>mock?.setOwned(a.id,e.target.checked)}/> Unlock {a.name}</label>)}
            </Flex>
            <Flex gap={2}>
              <Button size="xs" variant="outline" onClick={mock.reset}>Reset mock presets and switches</Button>
              <Button asChild size="xs" variant="ghost"><a href="/theremin/menu">Exit preview</a></Button>
            </Flex>
          </Stack>
        </Box>}
        {import.meta.env.DEV && !mock && !connected && <Button asChild size="sm" variant="outline">
          <a href="/theremin/menu?mock=1">Preview with simulated Unity</a>
        </Button>}
        {!connected && (
          <Text fontSize="sm" color="fg.muted">
            {waited ? 'Waiting for the headset. The presets are kept on it, so this menu works in the theremin app.' : 'Connecting…'}
          </Text>
        )}
        {status && <Text fontSize="sm" color="fg.muted">{status}</Text>}
        {error && <Text fontSize="sm" color="fg.error">{error}</Text>}

        <Section title="Voice presets" detail="The knobs on the theremin play each preset's macros. Save keeps the voice as the knobs left it.">
          <label><input type="checkbox" checked={saveRange} onChange={e=>setSaveRange(e.target.checked)}/> Save lowest frequency, octaves and low-note distance with user preset</label>
          <SaveRow placeholder={userVoiceName} busy={busy || !connected} onSave={name => saveVoice('voiceUser', name)}
            extra={(name, problem) => tinkerer && (
              <Button size="sm" variant="outline" disabled={busy || !connected || !!problem}
                onClick={() => saveVoice('voiceDefault', name)}>Save as default</Button>
            )}/>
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

        <Section title="Space presets" detail="The room the theremin sounds in.">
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
          <SaveRow placeholder={userSpaceName} busy={busy || !connected} onSave={name => saveSpace('spaceUser', name)}
            extra={(name, problem) => tinkerer && (
              <Button size="sm" variant="outline" disabled={busy || !connected || !!problem}
                onClick={() => saveSpace('spaceDefault', name)}>Save as default</Button>
            )}/>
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

        {tinkerer && (
          <Section title="Advanced" detail="The editors that make the defaults. Each opens in this panel; its Menu button comes back.">
            <Flex gap={2} wrap="wrap">
              <Button size="sm" variant="outline" onClick={() => window.location.assign(previewPath(VOICE_EDITOR))}>Voice editor</Button>
              <Button size="sm" variant="outline" onClick={() => window.location.assign(previewPath(SPACE_EDITOR))}>Space editor</Button>
            </Flex>
          </Section>
        )}

        <Section title="Keyboard and tuning">
          {toggles && <ToggleRow label="Frequency viz" checked={toggles.freqViz}
            onChange={on => toggle('freqViz', on)}/>}
          <KeyboardSettings student={student}/>
        </Section>
        <Section title="Show">
          {!toggles && <Text fontSize="sm" color="fg.muted">Shown once the headset answers.</Text>}
          {toggles && (
            <Stack gap={2}>

              <ToggleRow label="Amplitude viz" checked={toggles.ampViz}
                onChange={on => toggle('ampViz', on)}/>
              <ToggleRow label="Waveform" checked={toggles.waveform} onChange={on => toggle('waveform', on)}/>
              {toggles.mirrorAvailable && (
                <ToggleRow label="Mirror" detail="Y shows and hides it; pointing at it, Y shows its size handles." checked={toggles.mirror}
                  onChange={on => toggle('mirror', on)}/>
              )}
              <ToggleRow label="Controller models" checked={toggles.controllerModels}
                onChange={on => toggle('controllerModels', on)}/>
              <ToggleRow label="Controller tooltips" detail="Labels on the buttons that do something right now."
                checked={toggles.controllerTooltips} onChange={on => toggle('controllerTooltips', on)}/>
            </Stack>
          )}
        </Section>

        <Section title="Add-ons">
          {addons.length === 0 && <Text fontSize="sm" color="fg.muted">Shown once the headset answers.</Text>}
          {addons.map(addon => (
            <AddOnRow key={addon.id} addon={addon} busy={busy} onBuy={() => buy(addon)}
              toggle={addon.id === 'ghostHands' && toggles?.ghostHandsOwned && (
                <Switch size="md" checked={toggles.ghostHands} aria-label="Ghost hands on"
                  onCheckedChange={event => toggle('ghostHands', event.checked)}/>
              )}/>
          ))}
          {toggles?.ghostHandsOwned && (
            <Text fontSize="xs" color="fg.muted">Ghost hands: A records a ghost theremin, which plays it back. Off hides the looper, the metronome and the ghost theremins.</Text>
          )}
        </Section>
      </Stack>
    </Box>
  );
}
