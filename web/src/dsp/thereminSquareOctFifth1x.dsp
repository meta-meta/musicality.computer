// The development theremin voice without 2x oversampling: the same controls, with rectify and
// waveshape run once per output sample on the "now" partials, so the half-sample oscillator bank
// and the half-band filter are not computed at all. Everything else comes from the oversampled
// voice, so the two cannot drift apart. Built beside it (web: scripts/build-theremin-dsp.mjs;
// Unity: a second plugin) so switching oversampling off saves CPU instead of muting a branch.
v = library("thereminSquareOctFifth.dsp");

process =
    v.voice(v.fundamental)
    : (_, !)
    : v.nonlinear
    : v.spectralTilt
    : v.finalFilter;
