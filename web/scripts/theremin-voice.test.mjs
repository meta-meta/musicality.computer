import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bankCycle, effectiveMix, partials, rectify, SAMPLES_PER_CYCLE, STAGE_IDS, toneCycle, toneResponse, waveshape} from '../src/thereminVoice/model.ts';
import {defaultValues, ID, PARAMS, SHAPE_MIX_FADE, SHAPE_MIX_FADE_ID} from '../src/thereminVoice/params.ts';

const N=SAMPLES_PER_CYCLE, sampleRate=48000, gain=.5;
const rich={...defaultValues(),[ID.duty]:.31,[ID.dutyKnee]:400,[ID.dutyFloor]:.05,[ID.dispersion]:3,[ID.oddOffset]:.4,[ID.evenOffset]:-1,[ID.rectification]:.3,
  [ID.drive]:3,[ID.bias]:.2,[ID.mix]:.6,[SHAPE_MIX_FADE_ID]:.5,[ID.tilt]:-.3,[ID.cutoff]:5000};
function stages(v,frequency) {
  const list=partials({values:v,frequency,gain,sampleRate});
  const bank=bankCycle(list,gain), rectified=bank.map(x=>rectify(x,v));
  const mix=effectiveMix(v,frequency), shaped=rectified.map(x=>waveshape(x,v,mix));
  return {bank,rectify:rectified,shape:shaped,tone:toneCycle(shaped,v,frequency,sampleRate)};
}

test('the drawn cycles match a direct sum of sines at every sample',()=>{
  for (const frequency of [65.4,110,523.25,3000]) {
    const {bank,shape,tone}=stages(rich,frequency);
    const response=toneResponse(rich,sampleRate), list=partials({values:rich,frequency,gain,sampleRate});
    const top=Math.min(N/2-1,Math.floor(sampleRate/2/frequency)), harmonics=[];
    for (let k=1;k<=top;k++) {
      let re=0,im=0;
      for (let i=0;i<N;i++) {const a=2*Math.PI*k*i/N;re+=shape[i]*Math.cos(a);im-=shape[i]*Math.sin(a);}
      const [hr,hi]=response(k*frequency).total;
      harmonics.push([k,(re*hr-im*hi)*2/N,(re*hi+im*hr)*2/N]);
    }
    const dc=shape.reduce((sum,x)=>sum+x,0)/N;
    for (let i=0;i<N;i++) {
      const a=2*Math.PI*i/N;
      const sum=list.reduce((s,p)=>s+gain*Math.abs(p.weight)*Math.sin(p.n*a+p.phase),0);
      assert.ok(Math.abs(bank[i]-sum)<1e-9);
      const filtered=harmonics.reduce((s,[k,re,im])=>s+re*Math.cos(k*a)-im*Math.sin(k*a),dc);
      assert.ok(Math.abs(tone[i]-filtered)<1e-9);
    }
  }
});

// The pictures compute a stage again only when one of its own settings changes, so the lists must be complete.
test('each stage lists every setting it uses',()=>{
  const order=['bank','rectify','shape','tone'];
  for (const param of [...PARAMS.filter(p=>!p.hidden),SHAPE_MIX_FADE]) {
    let used=false;
    for (const frequency of [40,110,700]) {
      const before=stages(rich,frequency);
      for (const t of [.2,.8]) {
        const after=stages({...rich,[param.id]:param.kind==='switch'?1:param.min+(param.max-param.min)*t},frequency);
        const first=order.find(stage=>after[stage].some((x,i)=>Math.abs(x-before[stage][i])>1e-9));
        if (!first) continue;
        used=true;
        assert.ok(STAGE_IDS[first].includes(param.id),param.path+' changes '+first);
      }
    }
    assert.ok(used,param.path+' changes nothing drawn');
  }
});
