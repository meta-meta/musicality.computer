import("stdfaust.lib");


// ============================================================
// SOURCE / PITCH
// ============================================================

freqHz =
    hslider(
        "source/frequency [unit:Hz]",
        60,
        1,
        20000,
        0.0001
    );

pitch =
    hslider(
        "source/pitch [unit:MIDI]",
        36,
        0,
        127,
        0.0001
    );

usePitch =
    checkbox("source/use pitch slider");

pitchHz(p) =
    440.0 * pow(2.0, (p - 69.0) / 12.0);

hzToPitch(f) =
    69.0
    +
    12.0 * log(f / 440.0) / log(2.0);

fundamental =
    freqHz, pitchHz(pitch)
    : select2(usePitch);

currentPitch =
    hzToPitch(fundamental);


// ============================================================
// RCA-LIKE PULSE SOURCE
// ============================================================

duty =
    hslider(
        "source/duty cycle",
        0.25,
        0.02,
        0.98,
        0.0001
    );

// Pitch tracking, as a pulse of fixed width in time would give (a guess at the RCA's tone, not a
// measurement): below the knee the duty cycle falls in proportion to frequency, halving each octave
// down, so the first spectral notch stays near knee / duty Hz; above the knee it is the duty cycle
// set. Never below the floor, and never above the set duty cycle. At the lowest knee, 20 Hz, no
// audible note is changed. The "tracking" group sorts after "tone" in the UI JSON, so these two take
// the last parameter IDs and every earlier ID is unchanged.
dutyFloor =
    hslider(
        "tracking/duty floor",
        0.02,
        0.01,
        0.5,
        0.0001
    );

dutyKnee =
    hslider(
        "tracking/duty knee [unit:Hz]",
        20,
        20,
        4000,
        1
    );

trackedDuty(f) =
    min(
        duty,
        max(
            dutyFloor,
            duty * min(1.0, f / dutyKnee)
        )
    );

// The pulse coefficients are relative to the fundamental's, so a narrower pulse would add its upper
// partials at full strength and get louder (about +8 dB at 65 Hz with the knee at 400 Hz). This keeps
// the power of the partial bank, after the pitch rolloff and Nyquist fade, what it would be at the
// duty cycle set: exactly 1 wherever tracking leaves the duty cycle alone.
partialWeight(f, n, d) =
    pulseCoeffNormalized(n, d)
    *
    pitchRolloff(n, currentPitch)
    *
    hfFade(f * n);

partialPower(f, d) =
    sum(
        i,
        32,
        partialWeight(f, i + 1, d) ^ 2
    );

dutyLevel(f) =
    sqrt(
        partialPower(f, duty)
        /
        max(1e-9, partialPower(f, trackedDuty(f)))
    );

allGain =
    hslider(
        "source/gain",
        0.2,
        0,
        1,
        0.001
    );

pulseCoeff(n, d) =
    sin(ma.PI * n * d)
    /
    (ma.PI * n * d);

pulseCoeffNormalized(n, d) =
    pulseCoeff(n, d)
    /
    pulseCoeff(1, d);

useAbsCoeffs =
    checkbox("source/absolute partial amplitudes");

selectedPulseCoeff(n, d) =
    select2(
        useAbsCoeffs,
        pulseCoeffNormalized(n, d),
        abs(pulseCoeffNormalized(n, d))
    );


// ============================================================
// PHASE
// ============================================================

phaseDispersion =
    hslider(
        "phase/dispersion",
        0,
        0 - (8.0 * ma.PI),
        8.0 * ma.PI,
        0.001
    );

dispersionPhase(n) =
    phaseDispersion
    *
    pow(
        (n - 1.0) / 31.0,
        2.0
    );

evenPhase =
    hslider(
        "phase/even offset",
        0,
        0 - (2.0 * ma.PI),
        2.0 * ma.PI,
        0.001
    );

oddPhase =
    hslider(
        "phase/odd offset",
        0,
        0 - (2.0 * ma.PI),
        2.0 * ma.PI,
        0.001
    );

// Fundamental-cycle radians. Harmonic 1 belongs to the odd family.
familyPhase(n) =
    n * select2(n % 2, evenPhase, oddPhase);

partialPhase(n) =
    (ma.PI / 2.0)
    +
    dispersionPhase(n)
    +
    familyPhase(n);


// ============================================================
// PITCH-DEPENDENT HARMONIC ROLLOFF
// ============================================================

rolloffAmount =
    hslider(
        "tone/pitch rolloff amount",
        0.7,
        0.0,
        1.0,
        0.001
    );

rolloffStartPitch =
    hslider(
        "tone/pitch rolloff start [unit:MIDI]",
        48,
        0,
        127,
        0.01
    );

rolloffEndPitch =
    hslider(
        "tone/pitch rolloff end [unit:MIDI]",
        96,
        0,
        127,
        0.01
    );

rolloffMinHarmonics =
    hslider(
        "tone/min harmonics at high pitch",
        2.5,
        1.0,
        32.0,
        0.01
    );

rolloffSharpness =
    hslider(
        "tone/pitch rolloff sharpness",
        4.0,
        0.5,
        16.0,
        0.01
    );

clamp01(x) =
    min(
        1.0,
        max(0.0, x)
    );

pitchPosition(p) =
    clamp01(
        (p - rolloffStartPitch)
        /
        max(
            0.001,
            rolloffEndPitch - rolloffStartPitch
        )
    );

harmonicCutoff(p) =
    32.0
    +
    rolloffAmount
    *
    pitchPosition(p)
    *
    (rolloffMinHarmonics - 32.0);

pitchRolloff(n, p) =
    1.0
    /
    (
        1.0
        +
        pow(
            n
            /
            max(
                1.0,
                harmonicCutoff(p)
            ),
            rolloffSharpness
        )
    );


// ============================================================
// NYQUIST PROTECTION
// ============================================================

nyquist =
    ma.SR * 0.5;

nyquistFadeStart =
    hslider(
        "antialias/fade start",
        0.75,
        0.4,
        0.95,
        0.001
    );

nyquistFadeEnd =
    hslider(
        "antialias/fade end",
        0.98,
        0.5,
        0.999,
        0.001
    );

fadeStartHz =
    nyquist
    *
    min(
        nyquistFadeStart,
        nyquistFadeEnd - 0.001
    );

fadeEndHz =
    nyquist
    *
    max(
        nyquistFadeEnd,
        nyquistFadeStart + 0.001
    );

hfFade(freq) =
    1.0
    -
    clamp01(
        (freq - fadeStartHz)
        /
        max(
            1.0,
            fadeEndHz - fadeStartHz
        )
    );


// ============================================================
// ADDITIVE PARTIAL
// ============================================================

// Every partial reads the one phase of the fundamental, n times over, so the partials keep the phases
// set above for as long as the voice runs. Until 2026-12-28 each had its own smoothed frequency and
// phase (os.oscp); rounded to 32 bits those differ slightly, and the partials slid apart, by tens of
// degrees within 10 seconds and more than 100 after 3 minutes. The same settings then sounded different on a voice
// that had been playing for a while and on a new one, such as a ghost's, most of all on low notes.
sharedPhase(f) =
    os.lf_sawpos(f : si.smoo);

sineTableSize =
    65536;

sineAt(turns) =
    rdtable(sineTableSize, os.sinwaveform(sineTableSize), int(turns * sineTableSize));

cosineAt(turns) =
    rdtable(sineTableSize, os.coswaveform(sineTableSize), int(turns * sineTableSize));

// Two outputs: the partial at this sample and half a sample later, for the 2x oversampled
// rectifier and waveshaper below. The half-sample one is the same table oscillator with its phase
// turned by pi * frequency / SR, from the unsmoothed frequency so it is computed once per block.
partial(turns, f, n) =
    oscillator * activeGain,
    halfLater * activeGain

with {

    fq =
        f * n;

    partialTurns =
        ma.frac(turns * n);

    oscillatorAt(offset) =
        sineAt(partialTurns) * cos(offset) + cosineAt(partialTurns) * sin(offset);

    baseGain =
        allGain
        *
        selectedPulseCoeff(n, trackedDuty(f))
        *
        dutyLevel(f);

    rolledGain =
        baseGain
        *
        pitchRolloff(
            n,
            currentPitch
        );

    smoothedGain =
        rolledGain
        : si.smoo;

    activeGain =
        smoothedGain
        *
        hfFade(fq);

    oscillator =
        oscillatorAt(partialPhase(n));

    halfLater =
        oscillatorAt(partialPhase(n) + ma.PI * fq / ma.SR);
};


// ============================================================
// 32-PARTIAL VOICE
// ============================================================

// Two outputs, as partial's: the sum at this sample and half a sample later.
voice(f) =
    par(
        i,
        32,
        partial(
            sharedPhase(f),
            f,
            i + 1
        )
    )
    :> _, _;


// ============================================================
// SOFT RECTIFICATION
// ============================================================

rectAmount =
    hslider(
        "shape/rectification",
        0,
        0,
        1,
        0.001
    );

rectSoftness =
    hslider(
        "shape/rectifier softness",
        0.02,
        0.0001,
        0.2,
        0.0001
    );

smoothedRectAmount =
    rectAmount
    : si.smoo;

smoothedRectSoftness =
    rectSoftness
    : si.smoo;


// Smooth approximation of abs(x).
softAbs(x) =
    sqrt(
        x * x
        +
        smoothedRectSoftness
        *
        smoothedRectSoftness
    )
    -
    smoothedRectSoftness;


// 0 = dry
// 1 = fully soft-rectified
rectify(x) =
    (1.0 - smoothedRectAmount) * x
    +
    smoothedRectAmount * softAbs(x);


// ============================================================
// WAVESHAPER
// ============================================================

shapeDrive =
    hslider(
        "shape/drive",
        1.0,
        0.1,
        10.0,
        0.001
    );

shapeBias =
    hslider(
        "shape/bias",
        0.0,
        -1.0,
        1.0,
        0.001
    );

shapeMix =
    hslider(
        "shape/mix",
        0,
        0,
        1,
        0.001
    );

smoothedDrive =
    shapeDrive
    : si.smoo;

smoothedBias =
    shapeBias
    : si.smoo;

smoothedShapeMix =
    shapeMix
    : si.smoo;


// Asymmetric soft saturation.
shaped(x) =
    ma.tanh(
        smoothedDrive
        *
        (x + smoothedBias)
    )
    -
    ma.tanh(
        smoothedDrive
        *
        smoothedBias
    );

waveshape(x) =
    (1.0 - smoothedShapeMix) * x
    +
    smoothedShapeMix * shaped(x);


// ============================================================
// 2X OVERSAMPLING OF THE NONLINEAR STAGES
// ============================================================

// The partials are faded below Nyquist and cannot alias, but rectify and waveshape add harmonics
// above it. They run on two samples per output sample (now, and half a sample later), and a
// half-band low-pass at twice the rate takes the result back down. The filter is a 63-tap
// Blackman-windowed sinc with its cutoff at the output Nyquist; as a half-band, every other tap
// is zero but the centre (0.5), so the "now" samples need only the centre tap, 15 samples back,
// and the half-sample ones take the other 30 taps. Latency 15.5 samples. Coefficients from
// musicality.computer/web/scripts/halfband.mjs.
halfbandTaps = (
        4.117894336e-5,
        -1.843657572e-4,
        4.762262428e-4,
        -9.890393174e-4,
        1.823256800e-3,
        -3.110169595e-3,
        5.017221556e-3,
        -7.761143136e-3,
        1.163982900e-2,
        -1.710854712e-2,
        2.496968478e-2,
        -3.690092669e-2,
        5.726337293e-2,
        -1.021489604e-1,
        3.169722345e-1,
        3.169722345e-1,
        -1.021489604e-1,
        5.726337293e-2,
        -3.690092669e-2,
        2.496968478e-2,
        -1.710854712e-2,
        1.163982900e-2,
        -7.761143136e-3,
        5.017221556e-3,
        -3.110169595e-3,
        1.823256800e-3,
        -9.890393174e-4,
        4.762262428e-4,
        -1.843657572e-4,
        4.117894336e-5
    );

halfbandCentre = 5.000002944e-1;

decimate(now, half) =
    halfbandCentre * (now @ 15)
    +
    sum(
        k,
        30,
        ba.take(k + 1, halfbandTaps) * (half @ (k + 1))
    );

nonlinear =
    rectify
    : waveshape;

oversampledNonlinear =
    par(i, 2, nonlinear)
    : decimate;


// ============================================================
// SPECTRAL TILT
// ============================================================

tilt =
    hslider(
        "tone/tilt",
        0,
        -1,
        1,
        0.001
    );

tiltLow =
    hslider(
        "tone/tilt low [unit:Hz]",
        100,
        20,
        2000,
        1
    );

tiltHigh =
    hslider(
        "tone/tilt high [unit:Hz]",
        16000,
        1000,
        20000,
        1
    );

tiltBandwidth =
    max(
        1.0,
        tiltHigh - tiltLow
    );

spectralTilt =
    fi.spectral_tilt(
        4,
        tiltLow,
        tiltBandwidth,
        tilt
    );


// ============================================================
// FINAL FILTER
// ============================================================

filterCutoff =
    hslider(
        "filter/cutoff [unit:Hz]",
        12000,
        100,
        20000,
        1
    );

smoothedFilterCutoff =
    filterCutoff
    : si.smoo;

finalFilter =
    fi.lowpass(
        2,
        smoothedFilterCutoff
    );


// ============================================================
// OUTPUT
// ============================================================

process =
    voice(fundamental)
    : oversampledNonlinear
    : spectralTilt
    : finalFilter;
