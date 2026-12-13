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

partial(f, n) =
    oscillator
    *
    activeGain

with {

    fq =
        f * n;

    smoothedFq =
        fq : si.smoo;

    baseGain =
        allGain
        *
        selectedPulseCoeff(n, duty);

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
        os.oscp(
            smoothedFq,
            partialPhase(n)
        );
};


// ============================================================
// 32-PARTIAL VOICE
// ============================================================

voice(f) =
    par(
        i,
        32,
        partial(
            f,
            i + 1
        )
    )
    :> _;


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
    : rectify
    : waveshape
    : spectralTilt
    : finalFilter;
