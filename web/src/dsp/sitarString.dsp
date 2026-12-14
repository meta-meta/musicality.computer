declare name "sitarString";
declare description "Sitar string after S. Siddiq, A Physical Model of the Nonlinear Sitar String, Archives of Acoustics 37(1), 73-79 (2012)";

import("stdfaust.lib");

// The paper's design (its section 3): a digital waveguide carries most of the string, with a loss
// filter and a cascade of first-order allpass filters for dispersion in its loop; the part of the
// string over the flat bridge is a finite-difference segment (its Eq. 13) whose points cannot go
// below the bridge and lose their kinetic energy when they meet it; the output is the force of the
// string on the bridge.
//
// The paper gives no bridge profile, segment length, junction, allpass coefficients, loss filter or
// pluck shape. Those are filled in here and marked "not from the paper".

// Oversampling: the model is meant to run at OS times 48 kHz. The points over the bridge lie one
// sample of wave travel apart, so OS times the rate puts OS times as many points on the same length
// of bridge, which the paper's author advises (personal note, after the paper). The build script
// compiles this file for each OS it lists. Everything below that is counted in samples or in point
// spacings is scaled by OS so that the dials mean the same string at every rate.
OS = 1;
M = 8 * OS;   // finite-difference points over the bridge (not from the paper)
NPROBE = M;   // points reported to the page: all of them
NAP = 8;      // allpass sections in the dispersion cascade (the paper says "several")
MAXDELAY = 65536 * OS;   // a 1 Hz string is 48000 samples round at 48 kHz
NS = 4;       // strings (not from the paper, which has one); the build script compiles this file once for each size it lists
COUPLING_SCALE = 0.1;

//-------------------------------------------------------------------------------------------------
// Controls shared by every string. What a string is made of and its end on the bridge are each
// string's own: see "One string" below.

C0        = 2 * 0.88 * 146.83;          // reference wave speed, m/s: 146.83 Hz on 88 cm
T0        = 0.00055 * C0 * C0;          // reference tension for 0.55 g/m
// How far a string is pulled before it is let go; the page calls it the pluck impetus. The bridge's
// heights are in the same unit, so a harder pluck wraps further round the same bridge.
amplitude = hslider("string/pluck amplitude", 0.8, 0, 4, 0.001);
mute      = button("string/mute");

// Not from the paper, which has no body: see "Body" below.
coupling  = hslider("body/coupling", 0.3, 0, 1, 0.001) : si.smoo;
bodySize  = hslider("body/size", 1, 0.5, 2, 0.001) : si.smoo;
bodyQ     = hslider("body/resonance", 25, 2, 80, 0.1) : si.smoo;
split = hslider("output/split", 0, 0, 1, 1);
bodyLevel = hslider("body/level", 0.5, 0, 4, 0.001) : si.smoo;

// Not from the paper: an audio input, fed into every string's loop and onto the body.
inStrings = hslider("input/to strings", 0, 0, 1, 0.001) : si.smoo;
inBody    = hslider("input/to body", 0, 0, 1, 0.001) : si.smoo;

termination = hslider("output/termination only", 0, 0, 1, 1);
level       = hslider("output/level", 1, 0, 8, 0.001) : si.smoo;

//-------------------------------------------------------------------------------------------------
// Parts of a string that do not depend on its pitch. State fed back: y(1..M), the previous
// displacement of each point, and the wave leaving the segment; then two inputs, the wave fed into
// the loop and the displacement of the bridge. Point 0 is the string's end on the bridge; point
// M + 1 joins the waveguide.

N = 2 * M + 3;
Yb(i) = ba.selector(i - 1, N);         // y_i(t - 1)
Ypb(i) = ba.selector(M + i - 1, N);    // y_i(t - 2)
qB = ba.selector(2 * M, N);            // wave leaving the segment, one sample ago
excB = ba.selector(2 * M + 1, N);
bodyB = ba.selector(2 * M + 2, N);     // displacement of the bridge, which the body moves

E(j) = ba.selector(j + 1, M + 4);
d4(i) = si.bus(M + 4) <: E(i + 2), (E(i + 1) : *(-4)), (E(i) : *(6)), (E(i - 1) : *(-4)), E(i - 2) :> _;
newYp(i) = Yb(i);

// Output of one string: the transverse force of the string on the bridge, in displacement units per
// sample. It is the pull of the string where it leaves the segment less what accelerates the
// segment's own points, which is the force at the string's end plus every contact force.
R = 2 * M + 2;
y(i) = ba.selector(i - 1, R);
probe(i) = hbargraph("probe/y%2i", -1, 1);
total = si.bus(R) <: ba.selector(2 * M + 1, R), (y(M) : mem : *(-1)), par(i, M, y(i + 1) <: _, (mem : *(-2)), @(2) :> *(-1)) :> *(OS);   // times OS: a slope is OS times smaller between points OS times closer
pick(f, t) = select2(termination, f, t);
force = si.bus(R) <: (total, (y(1) : mem : *(OS))) : pick;
// The page's picture of the points over the bridge is of one string, the one this names.
probeString = hslider("probe/string", 1, 1, NS, 1);
probeAttach = (_, par(i, NPROBE, probe(i + 1))) : seq(i, NPROBE, (attach, si.bus(NPROBE - 1 - i)));
outStage(n) = force;
// The string's force on its far end, the nut. Not from the paper. A fixed end feels twice the slope
// of the wave that reaches it, and that wave is the one leaving the segment, later by the trip to
// the nut, which cannot be heard in one string alone; so this is taken where the wave leaves, with
// none of the loop's loss or dispersion yet applied. It has the bridge's effect on the wave in it,
// but not the push of the string on the bridge's surface that the bridge force includes.
nutForce = ba.selector(2 * M, R) <: _, (mem : *(-1)) :> *(2 * OS);
// A pickup on each string: the envelope of its own force on the bridge as it is heard, for the page
// to show. It follows a rise in 2 ms and falls over 150 ms, and does not change the sound.
// Oversampled, what is heard and metered is kept to the audio band: the model then also carries
// motion above it, which the bridge makes and nothing in the loop removes.
clean(1) = _;
clean(n) = fi.lowpass(4, 20000);
pickup(n) = _ <: attach(_, clean(OS) : an.amp_follower_ar(0.002, 0.15) : hbargraph("pickup/level %n", 0, 1));

// How many of the NS strings are strung. The rest still run, but pull on nothing and are not heard.
stringCount = hslider("strings/count", NS, 1, NS, 1);
defaultRatio(1) = 1;
defaultRatio(2) = 1.5;
defaultRatio(n) = 2;

// Oversampled, the bridge's surface follows the body's movement only up to SURFACE_HZ, while the
// string's end follows all of it. Without this a string at rest on the thread, with the body
// coupled, chatters on it for ever far above hearing (36 kHz at 2x, 84 kHz at 4x, 56 dB under a
// pluck, with a part at 12 kHz that can be heard): on a finer grid the points beside the one in
// contact clear the surface by less, and the body's own reaction to each touch sets them touching.
// At 3000 Hz the string sings at full coupling; at 5000 and 8000 Hz it does neither.
SURFACE_HZ = 8000;
surfaceLag(1) = _;
surfaceLag(n) = fi.lowpass(2, SURFACE_HZ);

//-------------------------------------------------------------------------------------------------
// One string: inputs are the bridge's displacement and the audio input. Outputs are its force on the
// nut, after its force on the bridge twice: as the body feels it and as it is heard. They differ only for a string heavier or
// tighter than the reference, whose extra pull is heard but does not move the bridge more: letting
// it would be truer, and makes the loop through the body unstable for the tightest strings.

string(n) = ro.cross(2) : (*(inStrings * 0.05) : +(excitation)), _ : (loop ~ si.bus(2 * M + 1)) <: (outStage(n) : *(n <= stringCount) <: *(min(1, impedance)), (*(impedance) : pickup(n))), (nutForce : *(impedance * (n <= stringCount))), par(i, M, y(i + 1) : *(n == probeString))
with {
  // What this string is made of, how it is plucked, and its end on the bridge: each string's own.
  density   = hslider("strings/density %n", 0.55, 0.05, 10, 0.001) : si.smoo;   // grams per metre
  // Fraction of the string's length from the bridge: the part of the shape nearest the bridge is fed in first.
  position  = hslider("strings/pluck position %n", 0.2, 0.02, 0.98, 0.001);
  // Not from the paper: its author advises exciting the string with filtered noise (personal note,
  // after the paper). This much of the pluck is noise in place of the triangle, low-passed at the cutoff.
  noiseMix  = hslider("strings/pluck noise %n", 0, 0, 1, 0.001);
  noiseHz   = hslider("strings/pluck noise cutoff %n", 3000, 200, 12000, 1) : si.smoo;
  t60       = hslider("strings/decay %n", 8, 0.1, 30, 0.01) : si.smoo;
  damping   = hslider("strings/damping %n", 0.05, 0, 0.5, 0.001) : si.smoo;
  dispersion = hslider("strings/allpass coefficient %n", 0.6, 0, 0.9, 0.001) : si.smoo;
  bridgeOn  = hslider("strings/flat bridge %n", 1, 0, 1, 1);
  // A negative slope has the surface rise toward the string before the curvature turns it down: its
  // crown lies ahead of the string's end, by -slope / (2 * curvature).
  slope     = hslider("strings/slope %n", 0, -0.05, 0.05, 0.0001) : si.smoo;
  curvature = hslider("strings/curvature %n", 0.0005, 0, 0.01, 0.00001) : si.smoo;
  // Not from the paper: the thread (jiva) a tanpura player puts between string and bridge. It lifts the
  // string's end off the surface by its height. (Its place along the bridge is the slope: sliding the
  // string's end back along a curved bridge is the same surface as a negative slope.)
  threadH   = hslider("strings/thread height %n", 0, 0, 0.1, 0.0001) : si.smoo;
  // Q is given for 48 kHz. The same stiffness on a grid OS times finer is OS squared times the Q, and
  // the scheme allows no more than 1/4, so it is held to 0.2: at 4x the dial's upper end is out of reach.
  stiffQ    = hslider("strings/stiffness Q %n", 0, 0, 0.05, 0.0001) : si.smoo : *(OS * OS) : min(0.2);
  lossD     = hslider("strings/loss d %n", 0.00005, 0, 0.002, 0.00001) / OS;   // per step at 48 kHz: OS steps cover the same time
  lossB     = hslider("strings/loss b %n", 0.97, 0, 1, 0.001);

  // Finite-difference coefficients (Eq. 13 to 15).
  // Eq. 14 prints a = 2bd - 1, which is close to -1 and would add the previous displacement instead of
  // subtracting it as Eq. 9 and 11 do; 1 - 2bd is used, which reduces to Eq. 11 when d = 0.
  aCoef = 1 - 2 * lossB * lossD;
  gCoef = 1 - lossD;
  // Not from the paper: with dx = c dt, as the paper sets it, Eq. 11 is unstable for any Q > 0 (at the
  // highest spatial frequency its roots leave the unit circle). The segment's Courant number is lowered
  // to lambda^2 = 1 - 4Q, the stability bound of this scheme; at Q = 0 this is the paper's equation.
  lam2 = 1 - 4 * stiffQ;
  lam = sqrt(lam2);
  stencil(i) = si.bus(M + 4) <: ((E(i + 1), E(i - 1)) :> *(gCoef * lam2)), (E(i) : *(2 * gCoef * (1 - lam2))), (d4(i) : *(0 - stiffQ)) :> _;

  // Not from the paper, which gives no length, tension or density: the pitch is set the physical
  // way, frequency = sqrt(tension / density) / (2 length). Length (metres) is what a fret changes
  // and is smoothed over a few milliseconds; set it about 20 ms before a pluck, or the pluck is
  // shaped for the pitch the string is leaving. Tension (newtons) is what a bend or a peg changes
  // and is smoothed over about 20 ms, so a bend glides.
  lengthM = hslider("strings/length %n", 0.88 / defaultRatio(n), 0.005, 700, 0.0001) : si.smooth(ba.tau2pole(0.003));
  tension = hslider("strings/tension %n", 36.73, 1, 4000, 0.01) : si.smoo;
  pluck   = button("strings/pluck %n");
  // A second way to pluck, which the page uses: any change of this number plucks the string. One
  // message does it, where the button needs an off and an on in different blocks, so the page can
  // send the strings of one strum step together and have them start in the same block. That
  // matters because strings that share partials add up differently when one starts a block late,
  // and a block is OS times shorter when oversampled.
  pluckCount = hslider("strings/pluck count %n", 0, 0, 1000000, 1);
  speed   = sqrt(tension / (density * 0.001));
  freq    = max(1, min(1500, speed / (2 * lengthM)));
  // Force per unit of slope, relative to the reference string.
  impedance = max(0.05, min(8, sqrt(tension * density / (T0 * 0.55))));
  // Distance between the segment's points, as a multiple of the spacing the bridge dials are given
  // in (wave speed over sample rate, at the reference wave speed). A tighter or lighter string has
  // a higher wave speed, so its points lie further apart over the same bridge.
  spacing = max(0.2, min(3.2, speed / C0));

  // Waveguide loop: loss, dispersion, tuning delay (and the reflection at the far end, in the sign).
  w0 = 2 * ma.PI * freq / ma.SR * OS;   // per sample at 48 kHz: the filters below are built on delays of OS samples, so they act as they do at 48 kHz
  // Not from the paper: the cascade's delay must fit inside one period, so the coefficient is held
  // to what the note has room for (above about 870 Hz at 48 kHz with the default of 0.6; at 1500 Hz
  // there is room for almost none).
  room = ((ma.SR / freq - (2 * M + 3) / lam - 4) / OS - damping) / NAP;
  apCoef = 0 - min(dispersion, max(0, (room - 1) / (room + 1)));   // negative: low frequencies are delayed more, so high ones arrive first
  // Phase delay of one allpass section at the fundamental, so the note stays in tune as dispersion changes.
  apDelay = 1 - 2 * atan2(apCoef * sin(w0), 1 + apCoef * cos(w0)) / w0;
  allpass = (+ ~ (@(OS - 1) : *(0 - apCoef))) <: *(apCoef), @(OS) :> _;   // a first-order allpass in steps of OS samples
  rho = pow(10, -3 / (t60 * freq)) * (1 - 0.7 * mute);
  lossFilter(x) = rho * ((1 - damping) * x + damping * (x : @(OS)));   // not from the paper: a two-point low-pass
  // A round trip is: the segment and back (2M + 3 samples at lambda = 1), one sample of feedback,
  // the filters, and this delay line.
  lossDelay = atan2(damping * sin(w0), 1 - damping + damping * cos(w0)) / w0;
  lineDelay = max(2, ma.SR / freq - (2 * M + 3) / lam - 1 - OS * (NAP * apDelay + lossDelay));
  waveguide = lossFilter : seq(i, NAP, allpass) : de.fdelay4(MAXDELAY, lineDelay);

  // Pluck. Not from the paper, which sets the string's initial shape: one period of the travelling
  // wave of a string pulled into a triangle at the pluck position and released at rest is fed into
  // the loop, which leaves the loop holding that shape.
  trig = (pluck > pluck') | (pluckCount != pluckCount');
  // Each string has its own share of the pluck amplitude, read as its pluck starts, so strings
  // plucked on the same sample can be plucked with different strengths.
  pluckShare = hslider("strings/pluck strength %n", 1, 0, 1, 0.001);
  held = ba.sAndH(trig, amplitude * pluckShare);
  phase = (step ~ _) with { step(x) = select2(trig, min(1, x + freq / ma.SR), 0); };
  triangle(u) = select2(u < position, (1 - u) / (1 - position), u / position);
  shape(ph) = select2(ph * 2 < 1, 0 - triangle(2 - ph * 2), triangle(ph * 2));
  // The noise is one period long, as the triangle is, faded over its first and last twentieth. It
  // is scaled by its bandwidth so that the cutoff and the sample rate change its colour, not its
  // level, and each string takes the one noise source at a different delay.
  burst = no.noise : @(n * 37) : fi.lowpass(2, noiseHz) : /(sqrt(2 * noiseHz / ma.SR)) : *(min(1, 20 * min(phase, 1 - phase)));
  excitation = 0.5 * held * ((1 - noiseMix) * shape(phase) + noiseMix * 0.3 * burst);

  // Wave travelling toward the bridge at point M + 2.
  Pb = si.bus(N) <: excB, (qB : waveguide) : -;
  // Junction after Karjalainen (2002), which the paper cites: the points just outside the segment
  // are the sum of the incoming wave and the wave that left the segment.
  q1d = si.bus(N) <: (Yb(M) : mem), (Pb : @(4)) : -;
  yM1 = si.bus(N) <: (Pb : @(2)), q1d : +;
  yM2 = si.bus(N) <: (Pb : mem), (q1d : mem) : +;
  q1 = si.bus(N) <: Yb(M), (Pb : @(3)) : -;

  // Points -1 .. M + 2. The string's end rides on the bridge: y_0 is the bridge's displacement b
  // (0 in the paper, where the end is fixed), and y_-1 = 2b - y_1.
  ext = si.bus(N) <: ((bodyB : *(2)), Yb(1) : -), bodyB, par(i, M, Yb(i + 1)), yM1, yM2;
  free(i) = si.bus(N) <: (ext : stencil(i)), (Ypb(i) : *(aCoef)) : -;

  // The bridge: a curved surface that the string leaves at its end, in the displacement unit of the
  // pluck amplitude. It moves with the body.
  bridge(i) = 0 - (threadH + slope * x + curvature * x * x) with { x = i * spacing / OS; };
  newY(i) = si.bus(N) <: free(i), (bodyB : surfaceLag(OS)) : clamp with { clamp(x, b) = select2(bridgeOn, x, max(x, bridge(i) + b)); };

  loop = si.bus(N) <: par(i, M, newY(i + 1)), par(i, M, newYp(i + 1)), q1, yM1;
};

//-------------------------------------------------------------------------------------------------
// Body. Not from the paper. Every string's force drives one body, a handful of damped resonances,
// and the body's displacement moves the bridge that every string ends on, so the strings drive each
// other through it. The mode frequencies and weights are not measured from an instrument.

bodyHz(k) = ba.take(k + 1, (98, 185, 272, 405, 610, 880)) / bodySize;
bodyWeight(k) = ba.take(k + 1, (0.34, 0.24, 0.16, 0.12, 0.09, 0.05));
// Displacement of the bridge for a force on it: each mode is a mass on a spring (a resonant low-pass).
// The body also gives way steadily under a push, as a damper does (a leaky sum of the force). That
// takes energy out of the strings in step with the coupling, which keeps the loop through the body
// stable for lightly damped strings: without it the loop's one-sample delay lets them grow.
BODY_DRAG = 0.005;
bodyMove = _ <: (par(k, 6, fi.resonlp(bodyHz(k), bodyQ, bodyWeight(k))) :> _), (fi.pole(pow(0.995, 1 / OS)) : *(BODY_DRAG / OS)) :> _;
// What the body adds to the sound: the same modes heard as band-pass resonances.
bodyRing = _ <: par(k, 6, fi.resonbp(bodyHz(k), bodyQ, bodyWeight(k))) :> _;
inForce = *(inBody * 0.05);   // an input of full scale pushes about as hard as a firmly plucked string

// (bridge displacement, input) -> (force on the body, bridge force heard, force on the nut, input,
// then each string's own bridge force as heard, for the page's per-string pictures). Each string
// also gives its points over the bridge, all zero but for the string the picture is of; summed,
// they are that string's, and are reported from here.
W = 3 + M;
strings = (_, _) <: (par(i, NS, string(i + 1)) <: (si.bus(W * NS) :> si.bus(W)), par(i, NS, (!, _, !, par(j, M, !)))), (!, _)
  : _, _, probeAttach, (si.bus(NS + 1) <: (par(i, NS, !), _), (si.bus(NS), !));
// At full coupling a steady force moves the bridge a tenth as far as it moves the string's nearest
// point. At a fifth of that a string plucked beside another at the same pitch moved it too little
// to see or hear.
bridgeOf(f, heardForce, nut, x) = (f + (x : inForce)) : bodyMove : ahead : *(coupling * COUPLING_SCALE)
with { ahead = _ <: *(2), (mem : *(-1)) :> _; };   // one sample ahead on a straight line, to make up for the loop's delay
// Two outputs. As one mix they both carry the paper's output, the force on the bridge, plus the
// body's resonances. Split, the left is the strings' force on the nut and the right is the body's
// resonances alone, at the body level; BODY_ALONE brings that near the left channel's loudness.
BODY_ALONE = 3;
heard(bodyForce, f, nut, x) = select2(split, mix, nut), select2(split, mix, ring * bodyLevel * BODY_ALONE)
with {
  ring = (f + (x : inForce)) : bodyRing;
  mix = f + bodyLevel * ring;
};

// After the two outputs that are heard, one more for each string: its own force on the bridge, kept
// to the audio band and at a set gain that the output level does not change. They are not meant to
// be listened to; the page reads each string's spectrum from them.
TAP_GAIN = 8;
process = (strings ~ bridgeOf) : (heard : par(i, 2, clean(OS) : fi.dcblockerat(38) : *(level))), par(i, NS, clean(OS) : *(TAP_GAIN));
