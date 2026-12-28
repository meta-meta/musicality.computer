import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atKnobs, firstKnown, followKnobs, macroValues, positionsOf, withoutTurns} from '../src/thereminVoice/macros.ts';
import {DEFAULTS} from '../src/acoustics/model.ts';
import {SPACE_ID, withMacros} from '../src/acoustics/spaceParams.ts';

const macro=(value,mappings=[])=>({id:`m${value}`,name:'',value,mappings});

test('a preset takes the knobs as they are, and keeps the turn of a macro with no knob',()=>{
  const loaded=atKnobs([macro(.1),macro(.2),macro(.3),macro(.4)],[.9,undefined,-1,.8]);
  assert.deepEqual(positionsOf(loaded),[.9,.2,.3]);
  assert.equal(loaded[3].value,.4);
});
test('only a macro whose knob moved elsewhere sets its values again',()=>{
  const cutoff=[{paramId:2,from:1000,to:4000}], tilt=[{paramId:22,from:0,to:1}];
  const {macros,values}=followKnobs([macro(.2,cutoff),macro(.4,tilt)],[.5,.4]);
  assert.deepEqual(positionsOf(macros),[.5,.4]);
  assert.deepEqual(values,{2:2000});
});
test('the first list that knows a knob gives its position',()=>{
  assert.deepEqual(firstKnown([undefined,-1],[.5,.6,null],[.1,.1,.1]),[.5,.6,.1]);
  assert.deepEqual(firstKnown([]),[undefined,undefined,undefined]);
});
test('a preset is the same however far its knobs are turned, but not when a mapping changes',()=>{
  const reverb=(value,to=-10)=>withMacros(DEFAULTS,[macro(0),{...macro(value,[{paramId:SPACE_ID.reverbSend,from:-60,to}]),id:'r'}]);
  const kept=space=>JSON.stringify(withMacros(space,withoutTurns(space.macros)));
  assert.equal(reverb(.5).reverbSendDb,-35);
  assert.equal(kept(reverb(.5)),kept(reverb(1)));
  assert.equal(Object.values(macroValues(macro(.5,[]))).length,0);
  const other=reverb(.5); other.macros[1].mappings=[{paramId:SPACE_ID.reverbSend,from:-60,to:0}];
  assert.notEqual(kept(other),kept(reverb(.5)));
});
