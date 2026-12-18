import {useState, type ReactNode} from 'react';
import {Link, useLocation, useNavigate} from 'react-router-dom';
import {ColorModeButton} from './components/chakra-ui/color-mode';
import {Dropdown} from './components/Dropdown';
import {Density, Intervals, Keys, Length, Rate, ScaleDial, SitarInterval, StringModel, Tension, Voice} from './DialDemos';
import './components/ratePicker/ratePicker.css';
import './thereminVoice/thereminVoice.css';
import './sitarString/sitarString.css';
import './DialGallery.css';

const groups = ['Home remakes', 'Rate & pitch', 'Voice & macros', 'Room & geometry', 'String model'];
const ring = 'RatePicker';
const spiral = 'SpiralDial';
const compact = 'HertzDial / RatePicker';
const stories: {
  id: string; group: number; title: string; component: string; source: string; brief: string;
  units: string; mapping: string; display: string; demo: ReactNode;
}[] = [
  {id:'log', group:0, title:'Log knob', component:ring, source:'Home · NotePicker',
    brief:'Set a continuous frequency. Start at 1 Hz and turn clockwise to explore doubling.',
    units:'Hz or BPM. This demo spans 0.000001 to 1,000,000 Hz.',
    mapping:'One octave per turn. At the starting reference, 1 Hz sits at noon and √2 Hz sits at six.',
    display:'Starts free of snapping. Change the clock reference and add equal divisions or custom ratios. Scroll over a digit to change its place.',
    demo:<Rate mode="home"/>},
  {id:'keys', group:0, title:'Key flash cards', component:'ChoiceDial / RateRing', source:'Home · PitchClassPicker',
    brief:'Find the tonic of the shuffled major scale. Correct answers advance the round and earn a time bonus.',
    units:'12 pitch classes in dozenal, including ૪ and Ɛ.',
    mapping:'Zero is at noon. Every clockwise step adds one semitone, or 30°. The next octave wraps to zero.',
    display:'Drag to preview the center symbol and release to answer. Arrow keys preview, Enter submits.',
    demo:<Keys/>},
  {id:'ear', group:0, title:'Interval by ear', component:'ChoiceDial / RateRing', source:'Home · IntervalCirclePicker',
    brief:'Play the reference and target together, then identify the interval by ear.',
    units:'17 named ratios above a 220 Hz reference.',
    mapping:'The angle is log₂(ratio) × 360°. A fifth lands near 211°. The 7:5 and 45:32 marks nearly coincide.',
    display:'Release to guess or use the named list for close ratios. Arrow keys preview, Enter submits. Play and Stop control audio.',
    demo:<Intervals/>},
  {id:'reference', group:1, title:'Spectrogram reference', component:ring, source:'Spiral spectrogram',
    brief:'Choose the frequency that the spectrogram treats as its 1:1 reference.',
    units:'27.5–1,760 Hz.',
    mapping:'Each turn doubles frequency. The initial clock puts written C at noon with 12 equal divisions.',
    display:'Set A4, instrument transposition, clock and landmarks independently. The precision caption is hidden.',
    demo:<Rate mode="reference"/>},
  {id:'tempo', group:1, title:'Practice tempo', component:ring, source:'Lumatone · PracticeTempoInput',
    brief:'Set a pulse rate and switch between beats per minute and cycles per second.',
    units:'10–420 BPM. 120 BPM equals 2 Hz.',
    mapping:'One turn doubles tempo. 60, 120 and 240 BPM all sit at noon on the initial 1 Hz clock.',
    display:'Starts with whole BPM steps. Change the step or disable snapping, or type a fractional tempo.',
    demo:<Rate mode="tempo"/>},
  {id:'interval', group:1, title:'String intervals', component:'IntervalDial / StringInterval', source:'Sitar · tuning',
    brief:'Tune one string against Sa at 220 Hz. Both sizes control the same string.',
    units:'Ratios to Sa, bounded by 1–1,500 Hz.',
    mapping:'One turn is an octave. The ring snaps to the selected ratios in every octave, with Sa at noon.',
    display:'Switch interval notation, open the small dial’s label for the picker, or edit the tuning lattice. Color follows pitch.',
    demo:<SitarInterval/>},
  {id:'hz', group:2, title:'Filter frequencies', component:compact, source:'Theremin · voice',
    brief:'Set the cutoff or a tone tilt boundary with the voice editor’s compact frequency control.',
    units:'Hz and kHz, with limits per parameter.',
    mapping:'One turn doubles Hz. The ring reads the voice editor’s shared clock and landmark settings.',
    display:'The center chooses a compact unit. Type in that unit or scroll over a digit.',
    demo:<Voice kind="hertz"/>},
  {id:'midi', group:2, title:'Pitch rolloff', component:compact, source:'Theremin · voice',
    brief:'Choose where pitch-dependent rolloff starts or ends.',
    units:'MIDI 0–127, displayed in Hz or kHz.',
    mapping:'One turn adds 12 MIDI notes. MIDI 69 is 440 Hz. Fractional notes are allowed.',
    display:'Switch the note label between standard and dozenal. The readout tracks the MIDI value.',
    demo:<Voice kind="midi"/>},
  {id:'voice', group:2, title:'Voice parameters', component:spiral, source:'Theremin · voice',
    brief:'Explore continuous synthesis settings, including signed tilt and duty cycle.',
    units:'Raw parameter values. The endpoints follow the selected control.',
    mapping:'Four turns span the range. Zero faces up and larger values move outward.',
    display:'Select a parameter to change its scale and default. Click the center for numeric entry.',
    demo:<Voice kind="linear"/>},
  {id:'fade', group:2, title:'Nyquist fade', component:spiral, source:'Theremin · antialias',
    brief:'Position a fade boundary relative to half the sample rate. Here each boundary can be explored independently.',
    units:'Percent of Nyquist. Enter 75 for a stored fraction of 0.75.',
    mapping:'Four turns span each boundary’s allowed range. The angle uses the underlying fraction.',
    display:'The center and both limits show percentages.',
    demo:<Voice kind="fade"/>},
  {id:'macro', group:2, title:'Macro amount', component:spiral, source:'Theremin · MacroKnobs',
    brief:'Interpolate between the two ends of a macro assignment.',
    units:'Unitless amount from 0 to 1.',
    mapping:'One full turn. The inner and outer endpoints share the same angle.',
    display:'Two decimals. The midpoint is 0.50 at six o’clock.',
    demo:<ScaleDial labels={['Macro']} min={0} max={1} turn={1} initial={0} unit=""/>},
  {id:'range', group:2, title:'Macro endpoints', component:'MappingHandles / RangeHandles', source:'Theremin · MacroMapping',
    brief:'Drag the two mapping handles independently. Reverse them to make a macro decrease the parameter.',
    units:'The endpoints below the dial use raw values, MIDI notes or Hz.',
    mapping:'Linear endpoints follow the parameter spiral. On a frequency ring the band winds once per octave, separating the ends radially.',
    display:'Choose a target to compare both geometries. The main handle controls the example value separately.',
    demo:<Voice kind="range"/>},
  {id:'send', group:3, title:'Reverb send', component:spiral, source:'Acoustics · Theremin menu',
    brief:'Control the level sent to the reverberant space.', units:'−60 to +20 dB.',
    mapping:'20 dB per turn. Zero sits at noon, three turns above the minimum.', display:'Signed decibels with a numeric center.',
    demo:<ScaleDial labels={['Reverb send']} min={-60} max={20} turn={20} initial={-12} unit="dB" digits={1}/>},
  {id:'size', group:3, title:'Room dimensions', component:spiral, source:'Acoustics · Theremin menu',
    brief:'Set a room dimension or try the menu’s room size control.', units:'1–50 m.',
    mapping:'10 metres per turn, so the inner endpoint starts 36° clockwise from noon.', display:'Choose a dimension to inspect it independently.',
    demo:<ScaleDial labels={['Room size','Width','Height','Depth']} min={1} max={50} turn={10} initial={6} unit="m" digits={1}/>},
  {id:'material', group:3, title:'Surface & clutter', component:spiral, source:'Acoustics',
    brief:'Adjust room clutter or a surface’s acoustic coefficients.', units:'Unitless fractions from 0 to 1.',
    mapping:'One clockwise turn covers the full range. Radius distinguishes zero from one.', display:'Choose clutter, absorption, transmission or scattering.',
    demo:<ScaleDial labels={['Clutter','Absorption','Transmission','Scattering']} min={0} max={1} turn={1} initial={0.3} unit=""/>},
  {id:'scale', group:3, title:'Object scale', component:spiral, source:'Acoustics',
    brief:'Resize room geometry relative to its original dimensions.', units:'0.1× to 10×.',
    mapping:'Add 2 per turn. Original size sits at six o’clock.', display:'The center shows a scale factor.',
    demo:<ScaleDial labels={['Scale']} min={0.1} max={10} turn={2} initial={1} unit="×"/>},
  {id:'position', group:3, title:'Position', component:spiral, source:'Acoustics',
    brief:'Move geometry along one axis about the origin.', units:'−20 to +20 m.',
    mapping:'5 metres per turn. The origin is halfway between the inner and outer endpoints.', display:'Switch X, Y and Z. Signed metres use two decimals.',
    demo:<ScaleDial labels={['X','Y','Z']} min={-20} max={20} turn={5} initial={0} unit="m"/>},
  {id:'yaw', group:3, title:'Yaw', component:spiral, source:'Acoustics',
    brief:'Rotate room geometry around its vertical axis.', units:'−180° to +180°.',
    mapping:'A complete dial turn rotates the object by 90°. Both limits face up at different radii.', display:'The readout rounds to whole degrees.',
    demo:<ScaleDial labels={['Yaw']} min={-180} max={180} turn={90} initial={0} unit="°" digits={0}/>},
  {id:'root', group:4, title:'Root pitch · Sa', component:spiral, source:'Sitar · tuning',
    brief:'Set the root for string intervals on a bounded octave spiral.', units:'20–1,000 Hz.',
    mapping:'The spiral stores log₂(Hz). Each turn doubles Hz and moves one winding outward.', display:'Type Hz directly. The readout converts back to two decimals.',
    demo:<ScaleDial labels={['Sa']} min={20} max={1000} turn={1} initial={220} unit="Hz" log/>},
  {id:'length', group:4, title:'String length', component:spiral, source:'Sitar · string',
    brief:'Change vibrating length at the model’s default wave speed.', units:'Centimetres, bounded by pitches of 1–1,500 Hz.',
    mapping:'One turn doubles length and halves frequency at fixed wave speed.', display:'The center converts the logarithmic position to centimetres.',
    demo:<Length/>},
  {id:'tension', group:4, title:'Tension', component:spiral, source:'Sitar · string',
    brief:'Set the force stretching the string.', units:'10–120 newtons.',
    mapping:'Each turn adds 30 N. The minimum starts one third of a turn from noon.', display:'Force is shown to one decimal place.',
    demo:<Tension/>},
  {id:'density', group:4, title:'Linear density', component:spiral, source:'Sitar · string',
    brief:'Set the string’s mass per unit length.', units:'0.2–3 g/m.',
    mapping:'Each turn adds 0.7 g/m. Four turns cover the range.', display:'Mass per metre is shown to two decimal places.',
    demo:<Density/>},
  {id:'model', group:4, title:'Model parameters', component:spiral, source:'Sitar · model',
    brief:'Inspect the continuous parameters of the physical model.', units:'The selected model parameter defines its unit and limits.',
    mapping:'A turn adds one quarter of the range. Negative values wind inward from zero.', display:'Select a parameter to see its native range and unit where supplied.',
    demo:<StringModel/>},
];

export default function DialGallery() {
  const navigate = useNavigate();
  const {hash} = useLocation();
  const story = stories.find(item => '#' + item.id === hash) ?? stories[0];
  const [revision, reset] = useState(0);
  const [query, search] = useState('');
  const matches = stories.filter(s => [groups[s.group], s.title, s.component, s.source, s.brief, s.units, s.display].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="dg">
    <header><Link to="/">← musicality.computer</Link><ColorModeButton/></header>
    <div className="dg-layout">
      <aside>
        <h1>Dial gallery</h1>
        <input type="search" aria-label="Filter examples" placeholder={'Search ' + stories.length + ' examples'} value={query} onChange={e => search(e.target.value)}/>
        <nav aria-label="Dial examples">
          {groups.map((group, i) => {
            const list = matches.filter(s => s.group === i);
            return list.length > 0 && <section key={group}><h2>{group}</h2>
              {list.map(s => <Link key={s.id} to={'#' + s.id} aria-current={story === s ? 'page' : undefined}>{s.title}</Link>)}
            </section>;
          })}
          {!matches.length && <p>No matching dials</p>}
        </nav>
        <div className="dg-mobile">
          <Dropdown aria-label="Select a dial" value={story.id} onValueChange={id => navigate('#' + id)}>
            {stories.map(s => <option key={s.id} value={s.id}>{groups[s.group]} / {s.title}</option>)}
          </Dropdown>
        </div>
      </aside>
      <main>
        <div className="dg-kicker">{groups[story.group]} / {String(stories.indexOf(story)+1).padStart(2,'0')}</div>
        <h2>{story.title}</h2>
        <p>{story.brief}</p>
        <div className="dg-work">
          <section className="dg-stage">
            <div className="dg-bar"><span>Live example</span><button onClick={() => reset(n => n+1)}>↺ Reset</button></div>
            <div key={story.id + revision} className="rate-picker-scope dg-demo">{story.demo}</div>
          </section>
          <dl>
            <dt>Units & range</dt><dd>{story.units}</dd>
            <dt>Mapping</dt><dd>{story.mapping}</dd>
            <dt>Display & input</dt><dd>{story.display}</dd>
            <dt>Component</dt><dd><code>{story.component}</code></dd>
            <dt>Used in</dt><dd>{story.source}</dd>
          </dl>
        </div>
        <footer>RatePicker and ChoiceDial share the same ring. SpiralDial draws a bounded path. The sitar’s IntervalDial has its own ratio picker. Examples run locally and reset when you switch.</footer>
      </main>
    </div>
  </div>;
}
