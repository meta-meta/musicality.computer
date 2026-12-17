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

// Hammer impulse excites inharmonic, lossy string modes. Strike position
// determines coupling. A second string creates beats as the sound decays.
hardness = hslider("Hammer hardness",100,30,180,1)/100;
strike = hslider("Strike position",13.5,4,38,.5)/100;
ring = hslider("String decay",100,25,200,1)/100;
stiffness = hslider("Stiffness",100,0,300,1)/100;
unison = hslider("Second string",48,0,100,1)/100;
spread = hslider("Detune",2.77,0,12,.01);
noiseLevel = hslider("Felt noise",8,0,40,1)/100;
hammer = hit : fi.lowpass(2,min(.38*ma.SR,hardness*(1400+6500*v*v)));
mode(n,ratio) = pm.modeFilter(min(.44*ma.SR,hz),life,coupling,hammer)
with {
    hz = f*ratio*n*sqrt(1+.00024*stiffness*(n*n-1));
    life = .08+g*8*ring/(1+.26*n+f/480);
    coupling = safe(hz)*sin(ma.PI*strike*n)/pow(n,1.25);
};
physical = .135*v*damp*(sum(i,12,mode(i+1,1))+unison*sum(i,5,mode(i+1,pow(2,spread/1200)))+noiseLevel*felt(1));

// build-guide-piano.mjs selects one network at compile time.
process = studio;
