import {useEffect,useState} from 'react';
import type {ReactNode} from 'react';
import {Box,Button,Flex,Stack,Text} from '@chakra-ui/react';
import {HertzDial} from '../thereminVoice/HertzDial.tsx';
import {SpiralDial} from '../thereminVoice/SpiralDial.tsx';
import {highestHz, type PitchRange} from './headset.ts';
import {Dropdown} from '../components/Dropdown.tsx';
import {describeKey,hasPiece,home,keyboardKey,pitchNames,readKeyboard,saveKeyboard,spelling,type Keyboard} from '../thereminVoice/guide/keyboard.ts';
import {useDozenalLabels} from '../thereminVoice/guide/useDozenalLabels.ts';
import {pitchLabel} from '../lumatone/leadSheet/labels.ts';
import {PERFORMANCE,sectionColors} from './menuStyle.ts';
import {PitchLinePreview} from './PitchLinePreview.tsx';
import {ChoiceDial} from '../ChoiceDial.tsx';
import {Switch} from '../components/chakra-ui/switch.tsx';

// The pitch line's settings (the menu's "Pitch line and tuning"): its home note, which it colours red
// and starts the piano-key shading from (what the code calls the keyboard's "red C", kept in
// theremin.keyboard.v1), and A4, the tuning reference. Each setting is a row: what it is and does on
// the left, its control in a column on the right. Dozenal labels are a separate switch, under Labels.

const piece=sectionColors(PERFORMANCE.palette,0,1);
const PerformanceIcon=PERFORMANCE.icon;

// The control column is one width, and every control fills it.
const COLUMN='12rem';
const FULL={width:'100%'};

function Setting({title,children,control}:{title:string;children:ReactNode;control:ReactNode}){
  return <Flex gap={3} align="flex-start" borderTopWidth="1px" borderColor="border.subtle" pt={2}>
    <Box flex="1" minW={0}>
      <Text fontSize="sm" fontWeight="semibold">{title}</Text>
      <Text fontSize="xs" color="fg.muted">{children}</Text>
    </Box>
    <Flex width={COLUMN} flexShrink={0} direction="column" align="stretch" gap={1}>{control}</Flex>
  </Flex>;
}

// The voice page's dials cap their size; these fill the column.
const fill={'& .frequency-dial-container':{maxWidth:'none'}};

/**
 * pitchLine: whether the pitch line is shown; range: the theremin's lowest frequency and octaves (the lowest-note and octaves
 * knob's). Each is null until the headset says.
 */
export function PitchLineSettings({pitchLine,onShowPitchLine,range,onLowest,onOctaves}:{
  pitchLine:boolean|null; onShowPitchLine:()=>void; range:PitchRange|null;
  onLowest:(hertz:number)=>void; onOctaves:(octaves:number)=>void;
}){
  const lowestHz=range?.lowestHz ?? null;
  const [k,set]=useState(readKeyboard);
  // The home note under the dial's handle while dragging, shown in the preview before it is chosen.
  const [previewNote,setPreviewNote]=useState<number|null>(null);
  const [dozenal]=useDozenalLabels();
  // The piece is chosen in Performance (re-read when this tab mounts) or in another window.
  useEffect(()=>{
    const reread=(e:StorageEvent)=>{ if(e.key===keyboardKey) set(readKeyboard()); };
    window.addEventListener('storage',reread);
    return ()=>window.removeEventListener('storage',reread);
  },[]);
  function change(values:Partial<Keyboard>){
    const next={...k,...values};
    set(next);
    saveKeyboard(next);
  }
  function tune(value:number){
    // To 0.01 Hz, the dial's finest step.
    const a4=Math.round(Math.min(500,Math.max(380,value))*100)/100;
    change({a4});
  }
  const following=k.mode==='song';
  // The dial shows the piece's own home note.
  const linked=following && hasPiece(k);
  // The home note's own (sounding) name, for the explanation's example; D when it is C or not yet known.
  const homeName=k.mode==='custom' ? pitchNames[k.custom].split(' / ')[0]
    : following && hasPiece(k) ? spelling(k,0)[home(k)] : 'C';
  const example=homeName==='C' ? 'D' : homeName;
  return <Stack gap={2}>
    {/* Off, the pitch line hides these marks, but the guide still uses the home note and A4: a warning, not a lock. */}
    {pitchLine===false && <Flex gap={2} align="center" borderWidth="1px" borderColor="border.warning" bg="bg.warning" rounded="md" px={3} py={2}>
      <Text flex="1" fontSize="sm">The pitch line is off, so these change only the performance guide.</Text>
      <Button size="xs" colorPalette="purple" onClick={onShowPitchLine}>Show it</Button>
    </Flex>}
    {/* Stays in view while the settings below scroll, on the section's background so they pass under it. */}
    <Box position="sticky" top={0} zIndex={2} bg="bg.subtle" py={1}>
      <Box opacity={pitchLine===false?0.4:1} transition="opacity 0.2s">
        <PitchLinePreview dozenal={dozenal} range={range}
          keyboard={previewNote===null || (following && previewNote===home(k)) ? k : {...k,mode:'custom',custom:previewNote}}/>
      </Box>
    </Box>

    {/* A4 on the site's frequency picker, as the voice page's frequencies are; a double-click resets it to 440. */}
    <Setting title="Tuning" control={
      <Box width="100%" css={fill}><HertzDial label="A4" value={k.a4} min={380} max={500} initial={440} narrow onChange={tune}/></Box>
    }>
      Every note is tuned from A4, the A above middle C. 440 Hz is the usual standard; some orchestras tune a
      little higher, near 442, and baroque groups lower, near 415. Double-click the dial for 440.
    </Setting>

    <Setting title="Home note" control={<>
      {/* On, the home note follows the piece (mode 'song'); the dial shows it, its handle in the Performance
          accent while it rests there. Choosing another note turns it off; turning it off keeps the note. */}
      <Switch size="sm" css={{'& [data-part=control][data-state=checked]':{bg:piece.accent}}} checked={following} onCheckedChange={e=>change(e.checked ? {mode:'song'} : {mode:'custom',custom:home(k)})}>
        The piece's key
      </Switch>
      {/* The gallery's pitch-class dial. Dozenal labels number a pitch class from C here, where the note is
          chosen, not from the home note. */}
      <Box width="100%" css={{...fill,'& svg':{userSelect:'none'}}}>
        <ChoiceDial label="Home note" value={home(k)} highlight={linked ? home(k) : undefined} highlightColor={piece.accent}
          onPreview={setPreviewNote}
          choose={note=>{ if(!(following && note===home(k))) change({mode:'custom',custom:note}); }}
          choices={pitchNames.map((name,i)=>({phase:i/12, name, caption:dozenal ? pitchLabel(i,'dozenal') : name.split(' / ')[0]}))}/>
      </Box>
    </>}>
      The pitch line treats this note as C: it is shown in red with the longest mark, named C (0 with dozenal
      labels), and the piano-key shading starts from it. {homeName===example
        ? `The ${example} you hear is named C, `
        : `For a piece in ${example}, the ${example} you hear is named C, `}
      as a written C sounds {example} on a transposing instrument in {example}. Every tune then reads as if it were in C, much as
      in movable-do solfège, where the home note is always do{following ? ', and it moves with each piece' : ''}.
      {following && !hasPiece(k) && ' With no piece chosen in Performance, it is C itself.'}
    </Setting>

    {following && hasPiece(k) && <Setting title="Minor pieces" control={
      <Dropdown aria-label="Home note in a minor key" style={FULL} value={k.relative?'relative':'tonic'} onValueChange={v=>change({relative:v==='relative'})}>
        <option value="tonic">Its own home</option>
        <option value="relative">Relative major</option>
      </Dropdown>
    }>
      A minor piece can start from its own home note (D in D minor) or from its relative major's, three
      semitones up (F), which shares its key signature.
    </Setting>}

    {/* The piece chosen in the performance guide, in the Performance tab's colour and icon. */}
    {hasPiece(k) && <Flex direction="column" bg={piece.tint} borderInlineStartWidth="3px" borderColor={piece.accent} rounded="sm" px={3} py={2}>
      <Flex align="center" gap={2} color={piece.accent}><PerformanceIcon/><Text fontSize="sm" fontWeight="semibold">Current piece</Text></Flex>
      <Text fontSize="sm">{describeKey(k)}</Text>
      <Text fontSize="xs" color="fg.muted">Use Fit range in the guide after changing A4 to realign the antenna limits.</Text>
    </Flex>}

    {/* The headset's own range, unlike the settings around it, which are kept in this browser. */}
    <Setting title="Lowest frequency" control={lowestHz===null
      ? <Text fontSize="xs" color="fg.muted" textAlign="right">Shown once the headset answers.</Text>
      : <Box width="100%" css={fill}><HertzDial label="lowest" value={lowestHz} min={0.125} max={5000} initial={20} onChange={onLowest}/></Box>
    }>
      The note at the far end of the pitch antenna, with your hand furthest away; it rises from there as your hand
      comes closer. The theremin's lowest-note knob sets the same thing, and Fit range in the guide sets it for a piece.
      Double-click the dial for 20 Hz.
    </Setting>

    {/* The headset's octaves knob, a spiral there too. */}
    <Setting title="Octaves" control={range===null
      ? <Text fontSize="xs" color="fg.muted" textAlign="right">Shown once the headset answers.</Text>
      : <Box width="100%" css={fill}><SpiralDial label="octaves" value={range.octaves} min={0.25} max={10} initial={4.5}
          perTurn={2} unit="octaves" format={n=>String(Number(n.toFixed(2)))} onChange={onOctaves}/></Box>
    }>
      How far the pitch rises from the far end of the antenna to the near end. The near end reaches a tenth further
      than the knob says, so the highest note is {Number((range ? range.octaves*1.1 : 4.95).toFixed(2))} octaves above the lowest
      {range && `, ${Math.round(highestHz(range.lowestHz,range.octaves)).toLocaleString()} Hz`}.
    </Setting>
  </Stack>;
}
