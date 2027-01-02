import {StudentGuide} from './thereminVoice/guide/StudentGuide.tsx';
import {useEffect,useRef,useState} from 'react';
import {Box,Button,Flex,Heading,Stack,Text} from '@chakra-ui/react';
import {Link} from 'react-router-dom';
import {ColorModeButton} from './colorMode.tsx';
import {useTitle} from './useTitle.tsx';
import {VoiceEngine} from './thereminVoice/engine.ts';
import {loadValues,OVERSAMPLING_KEY,runtimeValues} from './thereminVoice/params.ts';
import {PlayPad} from './thereminVoice/views.tsx';
import {Guide} from './thereminVoice/guide/Guide.tsx';
import 'spiral-slider-dials/styles.css';
import './thereminVoice/thereminVoice.css';

export default function ThereminPerformancePage() {
  useTitle('Theremin performance · musicality.computer');
  if (new URLSearchParams(location.search).get('headset')==='1') return <StudentGuide/>;
  return <BrowserPerformance/>;
}

function BrowserPerformance() {
  const [engine,setEngine]=useState<VoiceEngine|null>(null);
  const [starting,setStarting]=useState(false);
  const [error,setError]=useState('');
  const [level,setLevel]=useState(.25);
  const [pad,setPad]=useState({frequency:220,gain:0,sounding:false});
  const generation=useRef(0);
  useEffect(()=>()=>{ generation.current++; void engine?.close(); },[engine]);
  useEffect(()=>engine?.setLevel(level),[engine,level]);
  useEffect(()=>{
    const release=()=>setPad(p=>({...p,sounding:false}));
    window.addEventListener('blur',release);
    return ()=>window.removeEventListener('blur',release);
  },[]);
  useEffect(()=>engine?.play(pad.frequency,pad.sounding?pad.gain:0),[engine,pad]);

  async function start() {
    const id=++generation.current;
    setStarting(true);
    setError('');
    try {
      const values=loadValues();
      let oversample=true;
      try {oversample=localStorage.getItem(OVERSAMPLING_KEY)!=='false';} catch { /* use default */ }
      const next=await VoiceEngine.create(rate=>runtimeValues(values,rate),pad.frequency,0,oversample);
      if (generation.current!==id) return void next.close();
      setEngine(next);
    } catch (e) {
      setError(String(e));
    } finally {
      setStarting(false);
    }
  }

  return <Box className="rate-picker-scope theremin-voice" minH="100vh" textAlign="left">
    <Stack maxW="1160px" mx="auto" p={{base:3,md:6}} gap={3}>
      <Flex align="center" gap={2} wrap="wrap">
        <Button asChild size="xs" variant="outline"><a href="/theremin/menu">← Theremin menu</a></Button>
        <Button asChild size="xs" variant="ghost"><Link to="/theremin/voice">Voice editor</Link></Button>
        <Box flex={1}/>
        <ColorModeButton/>
      </Flex>
      <Flex align="center" wrap="wrap" gap={3} borderBottomWidth="1px" pb={3}>
        <Heading as="h1" size="xl" flex="1 1 16rem">Theremin performance</Heading>
        <Flex as="label" align="center" gap={2} fontSize="xs">Pad level
          <input type="range" aria-label="Pad level" min={0} max={1} step={.01} value={level}
            onChange={e=>setLevel(e.target.valueAsNumber)}/>
        </Flex>
        <Button size="sm" loading={starting} colorPalette={engine?'red':'green'}
          onClick={()=>engine?setEngine(null):void start()}>{engine?'Stop audio':'Start audio'}</Button>
      </Flex>
      {error && <Text role="alert" color="fg.error">{error}</Text>}
      <Guide standalone engine={engine}>
        <PlayPad {...pad} markers={[]} onPlay={(frequency,gain,sounding)=>setPad({frequency,gain,sounding})}/>
      </Guide>
    </Stack>
  </Box>;
}
