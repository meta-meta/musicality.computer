import {useDozenalLabels} from '../thereminVoice/guide/useDozenalLabels.ts';
import {useState} from 'react';
import {Button,Flex,Input,InputGroup,Text} from '@chakra-ui/react';
import {Dropdown} from '../components/Dropdown.tsx';
import {describeKey,pitchNames,readKeyboard,saveKeyboard,type Keyboard} from '../thereminVoice/guide/keyboard.ts';

export function KeyboardSettings({student}:{student:boolean}){
  const [dozenal,setDozenal]=useDozenalLabels();
  const [k,set]=useState(readKeyboard);
  const [text,edit]=useState(String(k.a4));
  function change(values:Partial<Keyboard>){
    const next={...k,...values};
    set(next);
    saveKeyboard(next);
  }
  function tune(value:number){
    const a4=Math.round(Math.min(500,Math.max(380,value))*10)/10;
    edit(String(a4));
    change({a4});
  }
  return <>
    <label><input type="checkbox" checked={dozenal} onChange={e=>setDozenal(e.target.checked)}/> Dozenal labels</label>
    <Flex gap={3} wrap="wrap" align="center">
      <label>Red C <Dropdown aria-label="Keyboard reference" value={k.mode}
        onValueChange={mode=>change({mode:mode as Keyboard['mode']})}>
        <option value="song">Song key</option>
        <option value="concert">Concert</option>
        <option value="custom">Custom</option>
      </Dropdown></label>
      {k.mode==='song' && <label>Minor keys <Dropdown aria-label="Minor key reference"
        value={k.relative?'relative':'tonic'} onValueChange={v=>change({relative:v==='relative'})}>
        <option value="tonic">Tonic</option><option value="relative">Relative major</option>
      </Dropdown></label>}
      {k.mode==='custom' && <label>Home <Dropdown aria-label="Custom home" value={k.custom}
        onValueChange={v=>change({custom:+v})}>
        {pitchNames.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </Dropdown></label>}
    </Flex>
    <Flex gap={2} wrap="wrap" align="center">
      <Button size="sm" variant="outline" onClick={()=>tune(k.a4-1)}>−1</Button>
      <InputGroup width="11rem" startElement="A4" endElement="Hz">
        <Input textAlign="center" ps="2.5rem" pe="2.5rem" size="sm" aria-label="A4 frequency" type="number" min={380} max={500} step={.1}
        value={text} onChange={e=>{
          const t=e.target.value;
          edit(t);
          if (+t>=380 && +t<=500) change({a4:Math.round(+t*10)/10});
        }} onBlur={()=>edit(String(k.a4))}/>
      </InputGroup>
      <Button size="sm" variant="outline" onClick={()=>tune(k.a4+1)}>+1</Button>
      <Button size="sm" variant="outline" onClick={()=>tune(440)}>Reset 440</Button>
    </Flex>
    <Text fontSize="xs" color="fg.muted">Red C anchors colors, labels and piano keys. A4 sets the tuning reference.</Text>
    {student && <Flex direction="column" bg="bg.subtle" borderInlineStartWidth="3px" borderColor="cyan.500" px={3} py={2}>
      <Text fontSize="sm" fontWeight="semibold">Current piece</Text>
      <Text fontSize="sm">{describeKey(k)}</Text>
      <Text fontSize="xs" color="fg.muted">Use Fit range in the guide after changing A4 to realign the antenna limits.</Text>
    </Flex>}
  </>;
}
