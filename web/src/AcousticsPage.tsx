import {Dropdown} from './components/Dropdown.tsx';
import {useEffect, useRef, useState} from 'react';
import {Box, Button, Flex, SimpleGrid, Stack, Text} from '@chakra-ui/react';
import {LuBox, LuBuilding2, LuCuboid, LuLibrary, LuSlidersHorizontal} from 'react-icons/lu';
import {Toaster} from './components/chakra-ui/toaster.tsx';
import {SpacePresetsPanel} from './acoustics/SpacePresetsPanel.tsx';
import {ModelPicker} from './acoustics/ModelPicker.tsx';
import {SPACE_SHADE, sectionColors} from './thereminMenu/menuStyle.ts';
import {Switch} from './components/chakra-ui/switch.tsx';
import {ColorModeButton} from './colorMode.tsx';
import {useTitle} from './useTitle.tsx';
import {SpiralDial} from './thereminVoice/SpiralDial.tsx';
import {CONTROLS_ONLY} from './spiral/remote.ts';
import {mock} from './thereminMenu/mock.ts';
import {MENU_PATH} from './thereminMenu/headset.ts';
import {EditorHeader, MenuSection} from './thereminMenu/MenuChrome.tsx';
import {useFolded} from './thereminMenu/useFolded.ts';
import {
  DEFAULTS, MATERIALS, MODELS, REQUEST_KEY, SETTINGS_KEY, WALLS, hasRoom,
  listenToHeadset, loadSettings, pageId,
} from './acoustics/model.ts';
import type {AcousticsSettings, GeometryFile, HeadsetReply, MaterialName, Wall} from './acoustics/model.ts';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';

// Controls for how the theremin's voice reaches the ears on the headset: a shoebox room or ray-traced
// geometry (Meta XR Acoustics), or no room at all, spatialized or mono. Only the chosen model's section
// shows: the shoebox room, or the geometry (the scene's own and mesh files loaded as acoustic geometry). The headset's AcousticsController reads these settings from this
// page's storage, so in a desktop browser the page only edits them.

const GEOMETRY_FOLDER_HINT = '/sdcard/Android/data/city.cyberfunk.theremin.devtheremin/files/AcousticGeometry/';
const fixed = (digits: number, unit = '') => (value: number) => value.toFixed(digits) + unit;

// As the menu that opens it: the Sound tab's colour (the menu's Space presets sit there), shaded per section.
const PALETTE = 'cyan';
// The wordmark in the colour of the menu's Space presets.
const SPACE_ACCENT = sectionColors(SPACE_SHADE.palette, SPACE_SHADE.index, SPACE_SHADE.count).accent;
const SECTIONS = ['presets', 'model', 'room', 'geometry'];

export default function AcousticsPage() {
  useTitle('Acoustics · musicality.computer');
  const [folded, fold] = useFolded('acoustics.folded.v1');
  const section = (id: string) => ({id, palette: PALETTE, index: SECTIONS.indexOf(id), count: SECTIONS.length, open: !folded[id], onOpenChange: fold});
  const [settings, setSettings] = useState<AcousticsSettings>(loadSettings);
  useEffect(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)), [settings]);

  const room = (change: Partial<AcousticsSettings['room']>) => setSettings(s => ({...s, room: {...s.room, ...change}}));
  const material = (wall: Wall, name: MaterialName) => room({materials: {...settings.room.materials, [wall]: name}});
  const geometry = (change: Partial<AcousticsSettings['geometry']>) => setSettings(s => ({...s, geometry: {...s.geometry, ...change}}));

  // Files and load results come from the headset; a desktop browser has neither.
  const [files, setFiles] = useState<GeometryFile[] | null>(null);
  const [folder, setFolder] = useState(GEOMETRY_FOLDER_HINT);
  const [loaded, setLoaded] = useState<HeadsetReply['loaded'] | null>(null);
  const [sceneAcoustics, setSceneAcoustics] = useState<string[] | null>(null);
  const seq = useRef(0);
  const askForFiles = () => {
    if(mock){
      setFiles([{name:'Studio.obj',bytes:143360},{name:'Hall.xrageo',bytes:393216}]);
      setFolder('Unity mock');
      setSceneAcoustics(['geometry: Studio']);
      return;
    }
    seq.current += 1;
    localStorage.setItem(REQUEST_KEY, JSON.stringify({page: pageId(), seq: seq.current, op: 'list'}));
  };
  useEffect(() => listenToHeadset(reply => {
    if (reply.files) setFiles(reply.files);
    if (reply.folder) setFolder(reply.folder);
    if (reply.loaded) setLoaded(reply.loaded);
    if (reply.sceneAcoustics) setSceneAcoustics(reply.sceneAcoustics);
  }), []);
  useEffect(askForFiles, []);

  const g = settings.geometry;
  const r = settings.room;
  useEffect(()=>{
    if(mock)setLoaded({file:g.file,triangles:g.file==='Studio.obj'?1680:4260,error:''});
  },[g.file]);
  const loadedHere = loaded && loaded.file === g.file;

  return (
    <Box minH="100vh" textAlign="left" className="rate-picker-scope theremin-voice" p={3}>
      <Toaster/>
      <Stack gap={3} maxW="720px" mx="auto">
        <EditorHeader title="Space Editor" icon={LuBuilding2} palette={PALETTE} wordmark={SPACE_ACCENT}
          detail="Where the theremin sounds: in a room (Meta XR Acoustics on the headset), or dry. The theremin's reverb knob is a macro knob now; the reverb send is set here."
          onMenu={CONTROLS_ONLY ? () => window.location.assign(MENU_PATH) : undefined}>
          {!CONTROLS_ONLY && <ColorModeButton/>}
        </EditorHeader>

        <MenuSection {...section('presets')} title="Presets" icon={LuLibrary}>
          <SpacePresetsPanel settings={settings} onLoad={setSettings} inHeadset={CONTROLS_ONLY}/>
        </MenuSection>

        <MenuSection {...section('model')} title="Model" icon={LuSlidersHorizontal}
          summary={MODELS.find(model => model.id === settings.model)?.label}>
          <ModelPicker value={settings.model} onChange={model => setSettings(s => ({...s, model}))}/>
          <Text fontSize="xs" color="fg.muted">{MODELS.find(model => model.id === settings.model)?.detail}</Text>
          {hasRoom(settings.model) && (
            <SimpleGrid columns={{base: 2, md: 4}} gap={3}>
              <SpiralDial label="reverb send" value={settings.reverbSendDb} min={-60} max={20} perTurn={20}
                initial={DEFAULTS.reverbSendDb} format={fixed(1, ' dB')}
                onChange={value => setSettings(s => ({...s, reverbSendDb: value}))}/>
            </SimpleGrid>
          )}
        </MenuSection>

        {settings.model === 'shoebox' && <MenuSection {...section('room')} title="Shoebox room" icon={LuBox}
          summary={`${r.width.toFixed(1)} × ${r.height.toFixed(1)} × ${r.depth.toFixed(1)} m`}
          detail="A box of six walls, each with a material.">
          <SimpleGrid columns={{base: 2, md: 4}} gap={3}>
            <SpiralDial label="width (x)" value={r.width} min={1} max={50} perTurn={10} initial={DEFAULTS.room.width}
              format={fixed(2, ' m')} onChange={width => room({width})}/>
            <SpiralDial label="height (y)" value={r.height} min={1} max={50} perTurn={10} initial={DEFAULTS.room.height}
              format={fixed(2, ' m')} onChange={height => room({height})}/>
            <SpiralDial label="depth (z)" value={r.depth} min={1} max={50} perTurn={10} initial={DEFAULTS.room.depth}
              format={fixed(2, ' m')} onChange={depth => room({depth})}/>
            <SpiralDial label="clutter" value={r.clutter} min={0} max={1} perTurn={1} initial={DEFAULTS.room.clutter}
              format={fixed(2)} onChange={clutter => room({clutter})}/>
          </SimpleGrid>
          <Text fontSize="xs" color="fg.muted">Clutter 0 is an empty room; more diffuses the reflections.</Text>
          <Switch size="sm" checked={r.lockToListener} onCheckedChange={event => room({lockToListener: event.checked})}>
            Centre the box on the listener
          </Switch>
          <SimpleGrid columns={{base: 2, md: 3}} gap={2}>
            {WALLS.map(wall => (
              <Stack key={wall} gap={1}>
                <Text fontSize="xs" color="fg.muted">{wall}</Text>
                <Dropdown aria-label={wall} style={{width: '100%'}} value={r.materials[wall]} items={[...MATERIALS]}
                  onValueChange={choiceValue => material(wall, choiceValue as MaterialName)}/>
              </Stack>
            ))}
          </SimpleGrid>
        </MenuSection>}

        {settings.model === 'geometry' && <MenuSection {...section('geometry')} title="Geometry" icon={LuCuboid} summary={g.file || 'Scene only'}
          detail="The scene's own acoustic geometry, and a mesh file from the headset if one is loaded. One material covers the whole mesh.">
          <Text fontSize="xs" color="fg.muted">
            From the scene: {sceneAcoustics === null ? 'waiting for the headset to say what it has.'
              : sceneAcoustics.length === 0 ? 'none; it has no acoustic geometry or maps.'
              : sceneAcoustics.join(' · ')}
          </Text>
          <Text fontSize="xs" color="fg.muted">
            Put .obj or .xrageo files in {folder} (for example with adb push).
          </Text>
          <Flex gap={2} wrap="wrap" alignItems="center">
            <Dropdown aria-label="Geometry file" style={{width: '100%', maxWidth: '320px'}} value={g.file}
              items={[{label: files === null ? '(waiting for the headset)' : 'none', value: ''},
                ...(files ?? []).map(file => ({label: `${file.name} · ${file.bytes < 1024 ? `${file.bytes} B` : `${(file.bytes / 1024).toFixed(0)} KB`}`, value: file.name})),
                ...(g.file && !(files ?? []).some(file => file.name === g.file) ? [{label: `${g.file} (not found)`, value: g.file}] : [])]}
              onValueChange={choiceValue => geometry({file: choiceValue})}/>
            <Button size="sm" variant="outline" onClick={askForFiles}>Rescan</Button>
            {g.file && <Button size="sm" variant="outline" onClick={() => geometry({file: ''})}>Unload</Button>}
          </Flex>
          {g.file && (
            <Text fontSize="xs" color={loadedHere && loaded.error ? 'fg.error' : 'fg.muted'}>
              {!loadedHere ? 'Waiting for the headset to load it…'
                : loaded.error ? `Not loaded: ${loaded.error}`
                : `Loaded: ${loaded.triangles.toLocaleString()} triangles.`}
            </Text>
          )}
          <SimpleGrid columns={{base: 2, md: 4}} gap={3}>
            <SpiralDial label="absorption" value={g.absorption} min={0} max={1} perTurn={1} initial={DEFAULTS.geometry.absorption}
              format={fixed(2)} onChange={absorption => geometry({absorption})}/>
            <SpiralDial label="transmission" value={g.transmission} min={0} max={1} perTurn={1} initial={DEFAULTS.geometry.transmission}
              format={fixed(2)} onChange={transmission => geometry({transmission})}/>
            <SpiralDial label="scattering" value={g.scattering} min={0} max={1} perTurn={1} initial={DEFAULTS.geometry.scattering}
              format={fixed(2)} onChange={scattering => geometry({scattering})}/>
            <SpiralDial label="scale" value={g.scale} min={0.1} max={10} perTurn={2} initial={1}
              format={fixed(2, '×')} onChange={scale => geometry({scale})}/>
            <SpiralDial label="x" value={g.x} min={-20} max={20} perTurn={5} initial={0} format={fixed(2, ' m')} onChange={x => geometry({x})}/>
            <SpiralDial label="y" value={g.y} min={-20} max={20} perTurn={5} initial={0} format={fixed(2, ' m')} onChange={y => geometry({y})}/>
            <SpiralDial label="z" value={g.z} min={-20} max={20} perTurn={5} initial={0} format={fixed(2, ' m')} onChange={z => geometry({z})}/>
            <SpiralDial label="yaw" value={g.yaw} min={-180} max={180} perTurn={90} initial={0} format={fixed(0, '°')} onChange={yaw => geometry({yaw})}/>
          </SimpleGrid>
          <Text fontSize="xs" color="fg.muted">Absorption 0 reflects everything; transmission 0 lets nothing through; scattering 0 reflects like a mirror.</Text>
          <Switch size="sm" checked={g.show} onCheckedChange={event => geometry({show: event.checked})}>Show the mesh</Switch>
        </MenuSection>}
      </Stack>
    </Box>
  );
}
