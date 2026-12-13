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

M = 8;        // finite-difference points over the bridge (not from the paper)
NAP = 8;      // allpass sections in the dispersion cascade (the paper says "several")
MAXDELAY = 65536;   // a 1 Hz string is 48000 samples round at 48 kHz

//-------------------------------------------------------------------------------------------------
// Controls

// Not from the paper, which gives no length, tension or density: the string's pitch is set the
// physical way, frequency = sqrt(tension / density) / (2 length). Length (metres) is what a fret
// changes and is smoothed over a few milliseconds; set it about 20 ms before a pluck, or the pluck
// is shaped for the pitch the string is leaving. Tension (newtons) is what a bend or a peg changes
// and is smoothed over about 20 ms, so a bend glides. Density is in grams per metre.
C0        = 2 * 0.88 * 146.83;          // reference wave speed, m/s: 146.83 Hz on 88 cm
T0        = 0.00055 * C0 * C0;          // reference tension for 0.55 g/m
lengthM   = hslider("string/length", 0.88, 0.005, 700, 0.0001) : si.smooth(ba.tau2pole(0.003));
tension   = hslider("string/tension", 36.73, 1, 4000, 0.01) : si.smoo;
density   = hslider("string/density", 0.55, 0.05, 10, 0.001) : si.smoo;
speed     = sqrt(tension / (density * 0.001));
freq      = max(1, min(1500, speed / (2 * lengthM)));
pluck     = button("string/pluck");
// How far the string is pulled before it is let go; the page calls it the pluck impetus. The bridge's
// heights are in the same unit, so a harder pluck wraps further round the same bridge.
amplitude = hslider("string/pluck amplitude", 0.8, 0, 4, 0.001);
// Fraction of the string's length from the bridge: the part of the shape nearest the bridge is fed in first.
position  = hslider("string/pluck position", 0.2, 0.02, 0.98, 0.001);
t60       = hslider("string/decay", 8, 0.1, 30, 0.01) : si.smoo;
damping   = hslider("string/damping", 0.05, 0, 0.5, 0.001) : si.smoo;
mute      = button("string/mute");
// Force per unit of slope, relative to the reference string.
impedance = max(0.05, min(8, sqrt(tension * density / (T0 * 0.55))));

dispersion = hslider("dispersion/allpass coefficient", 0.6, 0, 0.9, 0.001) : si.smoo;

bridgeOn  = hslider("bridge/flat bridge", 1, 0, 1, 1);
slope     = hslider("bridge/slope", 0, 0, 0.05, 0.0001) : si.smoo;
curvature = hslider("bridge/curvature", 0.0005, 0, 0.01, 0.00001) : si.smoo;
// Not from the paper: the thread (jiva) a tanpura player puts between string and bridge. It lifts the
// string's end off the surface by its height, and the surface's crown lies its position along the
// bridge, so the surface first rises toward the string and then falls away.
threadH   = hslider("bridge/thread height", 0, 0, 0.1, 0.0001) : si.smoo;
threadPos = hslider("bridge/thread position", 0, 0, 8, 0.01) : si.smoo;
// Distance between the segment's points, as a multiple of the spacing the bridge dials are given in
// (wave speed over sample rate, at the reference wave speed). A tighter or lighter string has a
// higher wave speed, so its points lie further apart over the same bridge.
spacing   = max(0.2, min(3.2, speed / C0));
stiffQ    = hslider("bridge/stiffness Q", 0, 0, 0.05, 0.0001) : si.smoo;
lossD     = hslider("bridge/loss d", 0.00005, 0, 0.002, 0.00001);
lossB     = hslider("bridge/loss b", 0.97, 0, 1, 0.001);

termination = hslider("output/termination only", 0, 0, 1, 1);
level       = hslider("output/level", 1, 0, 8, 0.001) : si.smoo;

//-------------------------------------------------------------------------------------------------
// Finite-difference coefficients (Eq. 13 to 15)

// Eq. 14 prints a = 2bd - 1, which is close to -1 and would add the previous displacement instead of
// subtracting it as Eq. 9 and 11 do; 1 - 2bd is used, which reduces to Eq. 11 when d = 0.
aCoef = 1 - 2 * lossB * lossD;
gCoef = 1 - lossD;
// Not from the paper: with dx = c dt, as the paper sets it, Eq. 11 is unstable for any Q > 0 (at the
// highest spatial frequency its roots leave the unit circle). The segment's Courant number is lowered
// to lambda^2 = 1 - 4Q, the stability bound of this scheme; at Q = 0 this is the paper's equation.
lam2 = 1 - 4 * stiffQ;
lam = sqrt(lam2);

//-------------------------------------------------------------------------------------------------
// Waveguide loop: loss, dispersion, tuning delay (and the reflection at the far end, in the sign)

w0 = 2 * ma.PI * freq / ma.SR;
// Not from the paper: the cascade's delay must fit inside one period, so the coefficient is held to
// what the note has room for (above about 870 Hz at 48 kHz with the default of 0.6; at 1500 Hz there is room for almost none).
room = (ma.SR / freq - (2 * M + 3) / lam - 4 - damping) / NAP;
apCoef = 0 - min(dispersion, max(0, (room - 1) / (room + 1)));   // negative: low frequencies are delayed more, so high ones arrive first
// Phase delay of one allpass section at the fundamental, so the note stays in tune as dispersion changes.
apDelay = 1 - 2 * atan2(apCoef * sin(w0), 1 + apCoef * cos(w0)) / w0;
allpass = fi.tf1(apCoef, 1, apCoef);

rho = pow(10, -3 / (t60 * freq)) * (1 - 0.7 * mute);
lossFilter(x) = rho * ((1 - damping) * x + damping * x');   // not from the paper: a two-point low-pass

// A round trip is: the segment and back (2M + 3 samples at lambda = 1), one sample of feedback, the
// filters, and this delay line.
lossDelay = atan2(damping * sin(w0), 1 - damping + damping * cos(w0)) / w0;
lineDelay = max(2, ma.SR / freq - (2 * M + 3) / lam - 1 - NAP * apDelay - lossDelay);
waveguide = lossFilter : seq(i, NAP, allpass) : de.fdelay4(MAXDELAY, lineDelay);

//-------------------------------------------------------------------------------------------------
// Pluck. Not from the paper, which sets the string's initial shape: one period of the travelling wave
// of a string pulled into a triangle at the pluck position and released at rest is fed into the loop,
// which leaves the loop holding that shape.

trig = pluck > pluck';
held = ba.sAndH(trig, amplitude);
phase = (step ~ _) with { step(x) = select2(trig, min(1, x + freq / ma.SR), 0); };
triangle(u) = select2(u < position, (1 - u) / (1 - position), u / position);
shape(ph) = select2(ph * 2 < 1, 0 - triangle(2 - ph * 2), triangle(ph * 2));
excitation = 0.5 * held * shape(phase);

//-------------------------------------------------------------------------------------------------
// The string. State fed back: y(1..M), the "previous" displacement of each point, and the wave
// leaving the segment. Point 0 is the string's fixed end on the bridge; point M + 1 joins the waveguide.

N = 2 * M + 2;
Yb(i) = ba.selector(i - 1, N);         // y_i(t - 1)
Ypb(i) = ba.selector(M + i - 1, N);    // y_i(t - 2), or the bridge height after a collision
qB = ba.selector(2 * M, N);            // wave leaving the segment, one sample ago
excB = ba.selector(2 * M + 1, N);

// Wave travelling toward the bridge at point M + 2.
Pb = si.bus(N) <: excB, (qB : waveguide) : -;
// Junction after Karjalainen (2002), which the paper cites: the points just outside the segment are
// the sum of the incoming wave and the wave that left the segment.
q1d = si.bus(N) <: (Yb(M) : mem), (Pb : @(4)) : -;
yM1 = si.bus(N) <: (Pb : @(2)), q1d : +;
yM2 = si.bus(N) <: (Pb : mem), (q1d : mem) : +;
q1 = si.bus(N) <: Yb(M), (Pb : @(3)) : -;

// Points -1 .. M + 2. The fixed end is pinned: y_0 = 0, y_-1 = -y_1.
ext = si.bus(N) <: (Yb(1) : *(-1)), (Yb(1) : *(0)), par(i, M, Yb(i + 1)), yM1, yM2;
E(j) = ba.selector(j + 1, M + 4);
d4(i) = si.bus(M + 4) <: E(i + 2), (E(i + 1) : *(-4)), (E(i) : *(6)), (E(i - 1) : *(-4)), E(i - 2) :> _;
stencil(i) = si.bus(M + 4) <: ((E(i + 1), E(i - 1)) :> *(gCoef * lam2)), (E(i) : *(2 * gCoef * (1 - lam2))), (d4(i) : *(0 - stiffQ)) :> _;
free(i) = si.bus(N) <: (ext : stencil(i)), (Ypb(i) : *(aCoef)) : -;

// The bridge: a curved surface that the string leaves at its fixed end, in the displacement unit of the pluck amplitude.
bridge(i) = 0 - (threadH + (slope - 2 * curvature * threadPos) * x + curvature * x * x) with { x = i * spacing; };
newY(i) = free(i) : clamp with { clamp(x) = select2(bridgeOn, x, max(x, bridge(i))); };
newYp(i) = Yb(i);

loop = si.bus(N) <: par(i, M, newY(i + 1)), par(i, M, newYp(i + 1)), q1, yM1;
string = loop ~ si.bus(2 * M + 1);

//-------------------------------------------------------------------------------------------------
// Output: the transverse force of the string on the bridge, in displacement units per sample. It is
// the pull of the string where it leaves the segment less what accelerates the segment's own points,
// which is the force at the fixed end plus every contact force.

R = 2 * M + 2;
y(i) = ba.selector(i - 1, R);
probe(i) = y(i) : hbargraph("probe/y%2i", -1, 1);
total = si.bus(R) <: ba.selector(2 * M + 1, R), (y(M) : mem : *(-1)), par(i, M, y(i + 1) <: _, (mem : *(-2)), @(2) :> *(-1)) :> _;
pick(f, t) = select2(termination, f, t);
out = si.bus(R) <: ((total, (y(1) : mem)) : pick), par(i, M, probe(i + 1)) : seq(i, M, (attach, si.bus(M - 1 - i)));

process = excitation : string : out : fi.dcblocker : *(level * impedance);
