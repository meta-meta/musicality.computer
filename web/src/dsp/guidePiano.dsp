declare name "Guide Piano";
import("stdfaust.lib");

// One MIDI voice. The polyphonic worklet assigns freq/gain/gate per key.
f = hslider("freq",440,20,16000,.01);
v = hslider("gain",.5,0,1,.001);
g = button("gate");
hit = ba.impulsify(g);
age = (+(1) : *(1-hit)) ~ _ : /(ma.SR);
damp = en.asr(.001,1,.14,g);
decay(seconds) = exp(-age/seconds);
safe(hz) = min(1,max(0,(.46-hz/ma.SR)*25));

// Soft unisons with velocity-dependent partials and a brief felt noise.
brightness = hslider("Brightness",100,35,135,1)/100;
bodyTime = hslider("Body decay",100,25,250,1)/100;
stretch = hslider("Inharmonicity",100,0,300,1)/100;
second = hslider("Second string",27,0,85,1)/100;
studioTune = hslider("Detune",3.29,0,12,.01);
attackNoise = hslider("Felt noise",16,0,65,1)/100;
attackTone = hslider("Hammer tone",100,25,200,1)/100;
partial(n) = safe(hz)*os.osc(hz)*decay(2.1*bodyTime/(1+.45*n+f/550))*
    pow(min(.98,brightness*(.52+.35*v)),n-1)/n
with { hz = f*n*sqrt(1+.00017*stretch*(n*n-1)); };
felt(tone) = no.noise : fi.lowpass(2,min(.38*ma.SR,tone*(1800+2800*v))) : *(decay(.014));
studio = .19*v*damp*(sum(i,9,partial(i+1))+second*os.osc(f*pow(2,studioTune/1200))*decay(1.3*bodyTime)+attackNoise*felt(attackTone));

// Six operators in three FM pairs, with a short high-ratio tine attack.
depth = hslider("FM depth",100,0,200,1)/100;
modTime = hslider("FM decay",100,15,250,1)/100;
epTime = hslider("Body decay",100,25,250,1)/100;
chorusLevel = hslider("Chorus level",49,0,95,1)/100;
epTune = hslider("Detune",3.46,0,15,.01);
tine = hslider("Tine level",42,0,100,1)/100;
tineTime = hslider("Tine decay",100,15,300,1)/100;
pair(car,modulator,index,fall) = safe(f*car)*os.oscp(f*car,
  safe(f*modulator)*index*depth*(.18+v*v)*decay(fall*modTime)*os.osc(f*modulator));
electric = .21*v*damp*(pair(1,1,2.4,.55)*decay(1.65*epTime)
  +chorusLevel*pair(pow(2,epTune/1200),3,2.1,.42)*decay(1.1*epTime)
  +tine*pair(2,14,3.7,.075)*decay(.28*tineTime));

// Hammer impulse excites inharmonic, lossy string modes. Strike position determines coupling. A harder
// strike opens the hammer's filter, so it is brighter as well as louder. High modes die sooner, and a
// second, quieter string rings on after the first: the piano's two-stage decay.
hardness = hslider("Hammer hardness",100,30,180,1)/100;
strike = hslider("Strike position",12.5,4,38,.5)/100;
ring = hslider("String decay",100,25,200,1)/100;
stiffness = hslider("Stiffness",100,0,300,1)/100;
unison = hslider("Second string",45,0,100,1)/100;
spread = hslider("Detune",.8,0,12,.01);
noiseLevel = hslider("Felt noise",8,0,40,1)/100;
octave = log(f/261.63)/log(2); // from middle C
hammer = hit : fi.lowpass(2,min(.38*ma.SR,hardness*(200+5200*pow(v,1.5))*pow(2,.5*octave)));
B = .00022*stiffness*pow(2,1.1*max(-1.2,octave)); // stiffer in the treble
T0 = 14*ring*pow(2,-.7*octave); // seconds, fundamental
// The soundboard takes some frequencies more readily than others: those start louder and die sooner, so
// neighbouring keys differ. rnd is a fixed number from -1 to 1 for each key, the same at every strike.
ripple(hz) = (sin(hz*.0231)+sin(hz*.0097+1.3)+sin(hz*.0413+.7))/3;
rnd(k) = ma.frac(abs(sin(f*12.9898+k*78.233)*4375.85))*2-1;
life(hz,k) = .08+g*k*pow(1.7,0-ripple(hz))/(1/T0+pow(hz/5200,2)*1.6+hz/16000);
stringMode(n,ratio,k) = pm.modeFilter(min(.44*ma.SR,hz),life(hz,k),safe(hz)*pow(2,ripple(hz)*.95)*sin(ma.PI*strike*n)/pow(n,.6),hammer)
with { hz = f*ratio*n*sqrt((1+B*n*n)/(1+B)); };
strings = sum(i,32,stringMode(i+1,1,.55*(1+.12*rnd(1))))
  +unison*sum(i,10,stringMode(i+1,pow(2,spread*(1+.6*rnd(2))/1200),1.5*(1+.15*rnd(3))));
// The case and soundboard knock under each strike.
board = par(i,5,pm.modeFilter(ba.take(i+1,(98,147,214,318,463)),ba.take(i+1,(.32,.28,.22,.18,.14)),ba.take(i+1,(.5,.45,.4,.3,.2)),hammer)) :> *(noiseLevel*3);
release = en.asr(.001,1,.2,g);
physical = .062*v*release*(strings+board+noiseLevel*felt(1));

// A harp: a finger pulls the string aside and lets go. Where it plucks sets which modes sound, and a softer
// fingertip rounds the corner off, so it is duller as well as quieter. Gut and nylon lose their high modes
// quickly. The string swings in two directions that decay a little apart. Nothing damps a harp until a hand
// does, so notes ring on after they end.
harpBody = hslider("Body",100,0,200,1)/100;
finger = hslider("Finger hardness",100,30,200,1)/100;
fingerNoise = hslider("Finger noise",20,0,100,1)/100;
letRing = hslider("Let ring",100,0,200,1)/100;
pluck = hslider("Pluck position",38,5,50,.5)/100;
harpStiff = hslider("Stiffness",100,0,300,1)/100;
harpRing = hslider("String decay",100,25,200,1)/100;
flesh = hit : fi.lowpass(2,min(.38*ma.SR,finger*(700+4200*v)*pow(2,.45*octave)));
harpB = .00005*harpStiff*pow(2,.8*max(-1.2,octave));
harpT0 = 6*harpRing*pow(2,-.75*octave); // seconds, fundamental
harpLife(hz) = .04+g*1/(1/harpT0+hz/2600/harpRing);
harpMode(n,ratio,k) = pm.modeFilter(min(.44*ma.SR,hz),k*harpLife(hz),safe(hz)*pow(2,ripple(hz)*.5)*sin(ma.PI*pluck*n)/n,flesh)
with { hz = f*ratio*n*sqrt((1+harpB*n*n)/(1+harpB)); };
harpStrings = sum(i,26,harpMode(i+1,1,1))+.35*sum(i,6,harpMode(i+1,1.0006,1.5));
harpWood = par(i,5,pm.modeFilter(ba.take(i+1,(148,196,262,349,470)),ba.take(i+1,(.24,.2,.16,.12,.09)),ba.take(i+1,(.4,.5,.4,.25,.15)),flesh)) :> *(harpBody*.35);
touch = no.noise : fi.bandpass(1,900,min(.38*ma.SR,3500+3000*v)) : *(decay(.007)*fingerNoise*.5);
harpRelease = en.asr(.0005,1,.1+.8*letRing,g); // Piano.cpp keeps a harp voice for as long
harp = .075*v*harpRelease*(harpStrings+harpWood+touch);

// The physical piano's and the harp's notes then share one soundboard (pianoSoundboard.dsp).
// build-guide-piano.mjs selects one network at compile time.
process = studio;
