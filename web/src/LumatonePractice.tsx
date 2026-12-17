import {Dropdown} from './components/Dropdown.tsx';
import {Box, Button, Flex, Heading, Link, Stack, Text} from '@chakra-ui/react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Link as RouterLink} from 'react-router-dom';
import type {LabelMode} from './lumatone/leadSheet/labels.ts';
import {judgeEntrance, recordPracticeAttempt} from './lumatone/practice/exercise.ts';
import type {Attempt} from './lumatone/practice/exercise.ts';
import {NoteTrailControls} from './lumatone/practice/NoteTrailControls.tsx';
import {useNoteTrailSettings} from './lumatone/practice/useNoteTrailSettings.ts';
import {PracticeHexMap} from './lumatone/practice/PracticeHexMap.tsx';
import {PracticeTuner, WindPracticeTuner} from './lumatone/practice/PracticeTuner.tsx';
import {PracticeJudgement} from './lumatone/practice/PracticeJudgement.tsx';
import {latestSavedCalibration} from './lumatone/practice/timingCalibration.ts';
import {TimingCalibration} from './lumatone/practice/TimingCalibration.tsx';
import {useMonophoneInput} from './lumatone/practice/useMonophoneInput.ts';
import {usePolyphonicInput} from './lumatone/practice/usePolyphonicInput.ts';
import {useMelodyPlayback} from './lumatone/practice/useMelodyPlayback.ts';
import {PracticeLyrics} from './lumatone/practice/PracticeLyrics.tsx';
import {PracticeTempoInput} from './lumatone/practice/PracticeTempoInput.tsx';
import {COUNT_IN_BEATS} from './lumatone/practice/transport.ts';
import {usePracticeSettings} from './lumatone/practice/usePracticeSettings.ts';
import {booleanRecord, isBoolean, numberBetween, oneOf, useSavedState} from './lumatone/practice/useSavedState.ts';
import {adjacentSection, nextSectionName, readScoreSections, sectionNotes, writeScoreSections} from './lumatone/practice/practiceSections.ts';
import {PracticeSections} from './lumatone/practice/PracticeSections.tsx';
import {PracticePanel} from './lumatone/practice/PracticePanel.tsx';
import {PracticeTimeline} from './lumatone/practice/PracticeTimeline.tsx';
import {PracticeAnalysisControls} from './lumatone/practice/PracticeAnalysisControls.tsx';
import {defaultAnalysis, defaultPhraseStarts} from './lumatone/practice/analysis.ts';
import {PRACTICE_SHORTCUTS, usePracticeShortcuts} from './lumatone/practice/usePracticeShortcuts.ts';
import {adjacentLoopPoint} from './lumatone/practice/navigation.ts';
import {upcomingAttacks} from './lumatone/practice/lookahead.ts';
import {groupAt, hasWrittenBeams, melodyGroups} from './lumatone/practice/noteGroups.ts';
import type {NoteGroupMode} from './lumatone/practice/noteGroups.ts';
import {usePracticeHistory} from './lumatone/practice/usePracticeHistory.ts';
import {PracticeSuggestions} from './lumatone/practice/PracticeSuggestions.tsx';
import {InstrumentIcon} from './lumatone/practice/InstrumentIcon.tsx';
import {PracticeHistoryPanel} from './lumatone/practice/PracticeHistoryPanel.tsx';
import MidiConfig from './MidiConfig.tsx';
import {AccordionItem, AccordionItemContent, AccordionItemTrigger, AccordionRoot} from './components/chakra-ui/accordion.tsx';
import {usePracticeMidi} from './lumatone/practice/usePracticeMidi.ts';
import {useEwiInput} from './lumatone/practice/useEwiInput.ts';
import {DEFAULT_EWI_BEND_RANGE, EWI_BEND_RANGES, looksLikeWindController} from './lumatone/practice/ewi.ts';
import type {Entrance} from './lumatone/practice/pitch.ts';
import {useAppDispatch, useAppSelector} from './redux/hooks.ts';
import {ewiInSet} from './redux/midiReducer.ts';
import {useColorModeValue} from './components/chakra-ui/color-mode.tsx';
import {instrumentRangeFit, melodyPitchBounds, practiceKeyTranspose, instrumentPitchLabel, practiceInstrument, transposingInstruments, writtenPracticeScore} from './lumatone/practice/instruments.ts';
import {transposeChord} from './lumatone/practice/transposition.ts';
import {PracticeScoreContext, usePracticeScore} from './lumatone/practice/PracticeScoreContext.tsx';
import {practiceScores, stellaScore, loadPracticeScore} from './lumatone/practice/scores.ts';
import importReport from './lumatone/practice/openbook/catalog.report.json';
import effendiReport from './lumatone/practice/effendi/catalog.report.json';
import wikifoniaReport from './lumatone/practice/wikifonia/catalog.report.json';
import {noteName, pitchLabel} from './lumatone/leadSheet/labels.ts';
const registerOptions = [{value: -12, label: 'Octave below'}, {value: 0, label: 'Original'}, {value: 12, label: 'Octave above'}, {value: 24, label: 'Two octaves above'}];
function PracticePiece({settings, maximized, onMaximize}: {settings:ReturnType<typeof usePracticeSettings>; maximized: boolean; onMaximize: (value: boolean) => void}) {
  const {score, START, END, exercise, harmonies} = usePracticeScore();
  const midiNotes = usePracticeMidi();
  const noteTrails = useNoteTrailSettings();
  const {bpm,setBpm,loop,setLoop,instrumentId,setInstrumentId,concertKey,setConcertKey,register,setRegister,settingsError} = settings;
  const instrument = practiceInstrument(instrumentId);
  const writtenOffset = -instrument.soundingOffset;
  const writtenScore = useMemo(() => writtenPracticeScore(score, instrument.soundingOffset), [score, instrument]);
  const key = concertKey ?? score.tonic;
  const keyTranspose = practiceKeyTranspose(key, score.tonic);
  const bounds = useMemo(() => melodyPitchBounds(exercise), [exercise]);
  const keyRanges = useMemo(() => Array.from({length: 12}, (_, tonic) => instrumentRangeFit(bounds, instrument,
    register + practiceKeyTranspose(tonic, score.tonic))), [bounds, instrument, register, score.tonic]);
  const registerRanges = useMemo(() => registerOptions.map(option => instrumentRangeFit(bounds, instrument,
    option.value + keyTranspose)), [bounds, instrument, keyTranspose]);
  const range = keyRanges[key];
  const fitsColor = useColorModeValue('#15803d', '#86efac');
  const outsideColor = useColorModeValue('#92400e', '#fbbf24');
  const rangeColor = (fit: typeof range) => fit ? fit.fits ? fitsColor : outsideColor : undefined;
  const rangeLabel = (fit: typeof range) => !fit ? '— no melody' : fit.fits ? '✓ fits' : fit.tooLow && fit.tooHigh ? '⚠ too low & high' : fit.tooLow ? '⚠ too low' : '⚠ too high';
  const transpose = register + keyTranspose;
  const pieceHarmonies = useMemo(() => harmonies.map(chord => transposeChord(chord, keyTranspose)), [keyTranspose, harmonies]);
  // Saved preferences. Chord options stay saved while a tune without chords is open.
  const hasChords = score.chords.length > 0;
  const [guide, setGuide] = useSavedState('guide', true, isBoolean);
  const [metronome, setMetronome] = useSavedState('metronome', false, isBoolean);
  const [followMonophone, setFollowMonophone] = useSavedState('freeTime', false, isBoolean);
  const [allowLowOctaveUp, setAllowLowOctaveUp] = useSavedState('allowLowOctaveUp', true, isBoolean);
  const [showLyrics, setShowLyrics] = useSavedState('showLyrics', true, isBoolean);
  const [showMelody, setShowMelody] = useSavedState('showMelody', true, isBoolean);
  const [wantHarmony, setShowHarmony] = useSavedState('showHarmony', true, isBoolean);
  const showHarmony = wantHarmony && hasChords;
  const [wantMelodyRoles, setShowMelodyRoles] = useSavedState('showMelodyRoles', true, isBoolean);
  const showMelodyRoles = wantMelodyRoles && hasChords;
  const [showChordTransitions, setShowChordTransitions] = useSavedState('showChordTransitions', true, isBoolean);
  const [lookahead, setLookahead] = useSavedState('lookahead', 3, numberBetween(0, 8, true));
  const [noteGroupMode, setNoteGroupMode] = useSavedState<NoteGroupMode>('noteGroups', 'off', oneOf('off', 'beams', 'contour'));
  const noteGroups = useMemo(() => melodyGroups(exercise, noteGroupMode, score.bars), [exercise, noteGroupMode, score.bars]);
  const [analysis, setAnalysis] = useSavedState('analysis', defaultAnalysis, booleanRecord(Object.keys(defaultAnalysis)));
  const [phraseStarts, setPhraseStarts] = useState(defaultPhraseStarts);
  const [wantHarmonySound, setHarmonySound] = useSavedState('harmonySound', true, isBoolean);
  const harmonySound = wantHarmonySound && hasChords;
  const [harmonyVolume, setHarmonyVolume] = useSavedState('harmonyVolume', 35, numberBetween(0, 100));
  // Loop points and saved sections belong to the tune. Moving a loop point by
  // hand leaves the selected section, which keeps its own saved range.
  const [saved, setSaved] = useState(() => {
    try {return readScoreSections(window.localStorage, score.id, {start: START, end: END});}
    catch {return readScoreSections({getItem: () => null}, score.id, {start: START, end: END});}
  });
  useEffect(() => {
    try {writeScoreSections(window.localStorage, score.id, saved);} catch { /* Sections still work for this visit. */ }
  }, [saved, score.id]);
  const {loopStart, loopEnd} = saved;
  const changeLoopStart = (value: number | null) => setSaved(current => {
    const point = value === null ? null : Math.max(START, Math.min(END - 1 / 6, value));
    return {...current, selected: null, loopStart: point, loopEnd: point !== null && current.loopEnd !== null && point >= current.loopEnd ? null : current.loopEnd};
  });
  const changeLoopEnd = (value: number | null) => setSaved(current => {
    const point = value === null ? null : Math.max(START + 1 / 6, Math.min(END, value));
    return {...current, selected: null, loopEnd: point, loopStart: point !== null && current.loopStart !== null && point <= current.loopStart ? null : current.loopStart};
  });
  const setLoopRange = useCallback((start: number, end: number) => setSaved(current => ({...current, selected: null, loopStart: start, loopEnd: end})), []);
  const [mode, setMode] = useSavedState<LabelMode>('labels', 'dozenal', oneOf('dozenal', 'jazz'));
  const calibrated = useMemo(() => {
    try {return latestSavedCalibration(window.localStorage)?.correction ?? 0;} catch {return 0;}
  }, []);
  const [latency, setLatency] = useSavedState('latency', calibrated, numberBetween(-300, 500));
  const [calibrating,setCalibrating] = useState(false);
  // A brief confirmation for changes made from the keyboard, where the control
  // itself may be off screen or, with the board maximized, not rendered.
  const [notice, setNotice] = useState<{text: string; id: number} | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Rebuilding the full page on the way out takes a moment, so the message is
  // shown first and the exit starts once it has been painted.
  const leavingFocus = useRef(0);
  const setFocusMode = useCallback((next: boolean) => {
    window.clearTimeout(leavingFocus.current);
    if (next) {onMaximize(true); return;}
    setNotice(current => ({text: 'Leaving focus mode…', id: (current?.id ?? 0) + 1}));
    leavingFocus.current = window.setTimeout(() => onMaximize(false), 60);
  }, [onMaximize]);
  useEffect(() => () => window.clearTimeout(leavingFocus.current), []);
  // Say so whenever focus mode starts or ends, whichever control did it.
  const wasMaximized = useRef(maximized);
  useEffect(() => {
    if (wasMaximized.current === maximized) return;
    wasMaximized.current = maximized;
    setNotice(current => ({text: maximized ? 'Focus mode · F or Esc to exit' : 'Focus mode off', id: (current?.id ?? 0) + 1}));
  }, [maximized]);
  const announce = useCallback((text: string) => setNotice(current => ({text, id: (current?.id ?? 0) + 1})), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 1400);
    return () => window.clearTimeout(timer);
  }, [notice]);
  // The EWI is an instrument: choosing it switches input to the MIDI wind controller.
  const [detection, setDetection] = useSavedState<'monophonic' | 'polyphonic'>('detection', 'monophonic', oneOf('monophonic', 'polyphonic'));
  const inputMode: 'monophonic' | 'polyphonic' | 'ewi' = instrumentId === 'ewi' ? 'ewi' : detection;
  const dispatch = useAppDispatch();
  const ewiIn = useAppSelector(s => s.midi.ewiIn);
  const midiInputs = useAppSelector(s => s.midi.inputs);
  const ewiSelected = Boolean(ewiIn);
  useEffect(() => {
    if (instrumentId !== 'ewi' || (ewiIn && midiInputs.some(input => input.value === ewiIn))) return;
    const found = midiInputs.find(input => looksLikeWindController(input.label));
    if (found) dispatch(ewiInSet(found.value));
  }, [instrumentId, ewiIn, midiInputs, dispatch]);
  const [ewiBendRange, setEwiBendRange] = useState(() => {
    try {const saved = Number(window.localStorage.getItem('musicality.ewi-bend-range.v1')); return EWI_BEND_RANGES.includes(saved) ? saved : DEFAULT_EWI_BEND_RANGE;} catch {return DEFAULT_EWI_BEND_RANGE;}
  });
  useEffect(() => {try {window.localStorage.setItem('musicality.ewi-bend-range.v1', String(ewiBendRange));} catch { /* The range still applies for this visit. */ }}, [ewiBendRange]);
  const [attempts, setAttempts] = useState<Record<string, Attempt>>({});
  const [lastAttempt, setLastAttempt] = useState<Attempt | null>(null);
  const [betweenTargets, setBetweenTargets] = useState(false);
  // With looping off and a section selected, the sections play in card order.
  const sectionChain = useMemo(() => {
    const index = saved.sections.findIndex(section => section.id === saved.selected);
    return loop || index < 0 ? null : {index, ranges: saved.sections.map(section => ({start: section.start, end: section.end}))};
  }, [loop, saved.sections, saved.selected]);
  const playback = useMelodyPlayback({chain: sectionChain, bpm, transpose, harmonyTranspose: keyTranspose, guide, metronome, loop, loopStart, loopEnd, harmonySound, harmonyVolume, followMonophone, allowLowOctaveUp});
  const historySection = saved.sections.find(section => section.id === saved.selected);
  const history = usePracticeHistory({bpm, transpose, keyTranspose, instrumentId, freeTime: followMonophone, allowLowOctaveUp, loop, loopStart, loopEnd, latencyMs: latency,
    ...(historySection ? {sectionId: historySection.id, sectionName: historySection.name} : {})});
  useEffect(() => {setAttempts({}); setLastAttempt(null); setBetweenTargets(false);}, [transpose, loopStart, loopEnd, followMonophone, allowLowOctaveUp]);
  // Shared by the microphone and the EWI; MIDI needs no latency correction.
  const judgeMonophone = (entrance: Entrance, latencyMs: number) => {
    if (followMonophone || calibrating) return;
    const position = playback.positionAt(entrance.time - latencyMs);
    if (!position || position.beat < position.entryBeat - 0.5) return;
    const attempt = judgeEntrance(position.beat, entrance.pitch.note, entrance.pitch.cents, bpm, transpose,
      {melody: exercise, pass: position.pass, entryBeat: position.entryBeat, loop, loopStart: loopStart ?? START, loopEnd: position.endBeat, next: position.next, allowLowOctaveUp});
    setLastAttempt(attempt);
    setBetweenTargets(!attempt);
    if (attempt) {
      setAttempts(current => recordPracticeAttempt(current, attempt));
      history.record(attempt);
    }
  };
  const followReading = (reading: Entrance | null, articulation: number) => {
    if (!followMonophone || !reading || calibrating) return;
    const attempt = playback.followPitch(reading.pitch.note, reading.pitch.cents, reading.time, articulation);
    if (!attempt) return;
    setLastAttempt(attempt);
    setBetweenTargets(false);
    setAttempts(current => recordPracticeAttempt(current, attempt));
    history.record(attempt, articulation);
  };
  const monophone = useMonophoneInput(entrance => judgeMonophone(entrance, latency), followReading);
  const ewi = useEwiInput(entrance => judgeMonophone(entrance, 0), followReading, ewiBendRange, inputMode === 'ewi');
  const polyphone = usePolyphonicInput(reading => {
    if (calibrating) return;
    if (followMonophone) {
      const expected = exercise.find(note => playback.beat >= note.start - 1e-7 && playback.beat < note.start + note.duration - 1e-7);
      const candidate = reading.notes.find(note => expected && (note.note === expected.note + transpose
        || (allowLowOctaveUp && expected.note + transpose < 60 && note.note === expected.note + transpose + 12)));
      if (!candidate) return;
      const attempt = playback.followPitch(candidate.note, 0, reading.time, candidate.articulation);
      if (!attempt) return;
      setLastAttempt(attempt); setBetweenTargets(false);
      setAttempts(current => recordPracticeAttempt(current, attempt)); history.record(attempt, candidate.articulation);
      return;
    }
    const position = playback.positionAt(reading.time - latency);
    if (!position || position.beat < position.entryBeat - 0.5) return;
    const attempts = [...reading.started].sort((a, b) => b.confidence - a.confidence).map(note =>
      judgeEntrance(position.beat, note.note, 0, bpm, transpose,
        {melody: exercise, pass: position.pass, entryBeat: position.entryBeat, loop, loopStart: loopStart ?? START, loopEnd: position.endBeat, next: position.next, allowLowOctaveUp}));
    // Other chord tones must not mask a simultaneously detected correct melody note.
    const attempt = attempts.find(attempt => attempt?.correctPitch) ?? attempts.find(attempt => attempt !== null);
    if (!attempt) return;
    setLastAttempt(attempt); setBetweenTargets(false);
    setAttempts(current => recordPracticeAttempt(current, attempt)); history.record(attempt);
  });
  const microphone = inputMode === 'polyphonic' ? polyphone : inputMode === 'ewi' ? ewi : monophone;
  const {running, stop} = playback;
  // Esc steps out one level: first the full-window board, then the selected section.
  const escapeAction = useRef(() => {});
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A menu, text field or open popover uses Esc itself.
      if (event.target instanceof Element && event.target.closest('input, [role="combobox"], textarea, [role="dialog"]:not([data-shortcut-panel]), [role="listbox"]:not([aria-label="Saved sections"])')) return;
      escapeAction.current();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const {finish: finishHistory} = history;
  // An input that is no longer the chosen one must not keep the microphone open.
  const stopMicrophones = useRef(() => {});
  stopMicrophones.current = () => {monophone.stop(); polyphone.stop();};
  useEffect(() => stopMicrophones.current(), [inputMode]);
  const selectedSection = saved.sections.find(section => section.id === saved.selected) ?? null;
  const sectionRange = selectedSection ? sectionNotes(exercise, selectedSection.start, selectedSection.end) : null;
  const canSaveSection = (loopStart !== null || loopEnd !== null) && sectionNotes(exercise, loopStart ?? START, loopEnd ?? END).notes.length > 0;
  // While practice is playing, choosing a section cues it: playback moves there
  // on the next beat instead of stopping. Its judgements start a new history
  // session, because a session records the loop it was played with.
  const restartHistory = useRef(false);
  useEffect(() => {
    if (!restartHistory.current) return;
    restartHistory.current = false;
    history.finish(); history.begin();
  // The loop points are the trigger; the history handle is stable enough to call.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loopStart, loopEnd]);
  // Follow the transport as it moves on to the next chained section.
  const playingEntry = playback.entryBeat, playingEnd = playback.endBeat;
  useEffect(() => {
    if (!sectionChain || !running) return;
    const matches = saved.sections.map((section, index) => ({section, index})).filter(({section}) => Math.abs(section.end - playingEnd) < 1e-6 && section.start <= playingEntry + 1e-6);
    const playing = (matches.find(match => match.index >= sectionChain.index) ?? matches[0])?.section;
    if (!playing || playing.id === saved.selected) return;
    playback.expectLoop(playing.start, playing.end);
    restartHistory.current = playing.start !== loopStart || playing.end !== loopEnd;
    setSaved(current => ({...current, selected: playing.id, loopStart: playing.start, loopEnd: playing.end}));
    announce(playing.name);
  // Position changes are the trigger; the rest is read as of that moment.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingEntry, playingEnd, running, sectionChain]);
  // A history session records its tempo and looping, so changing either while
  // playing closes the session and opens another with the new settings.
  const historySettings = useRef(`${bpm}:${loop}`);
  useEffect(() => {
    if (historySettings.current === `${bpm}:${loop}`) return;
    historySettings.current = `${bpm}:${loop}`;
    if (running) {history.finish(); history.begin();}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bpm, loop]);
  const selectSection = (id: string | null) => {
    const section = saved.sections.find(item => item.id === id);
    const change = (current: typeof saved) => section ? {...current, selected: section.id, loopStart: section.start, loopEnd: section.end} : {...current, selected: null};
    if (!section && playback.running) {setSaved(change); return;}
    if (section && playback.running && playback.cue(section.start, section.end)) {
      restartHistory.current = section.start !== loopStart || section.end !== loopEnd;
      setSaved(change);
      return;
    }
    stop(); finishHistory();
    setSaved(change);
    // Looping stays as the player set it: on repeats the section, off plays through the sections.
    if (section) playback.seek(section.start);
  };
  escapeAction.current = () => {
    if (shortcutsOpen) setShortcutsOpen(false);
    else if (maximized) setFocusMode(false);
    else if (saved.selected) {announce('Left section'); selectSection(null);}
  };
  const saveSection = () => {
    if (!canSaveSection) return;
    const section = {id: `s${Date.now().toString(36)}`, name: nextSectionName(saved.sections), start: loopStart ?? START, end: loopEnd ?? END};
    stop(); finishHistory();
    setSaved(current => ({...current, sections: [...current.sections, section], selected: section.id, loopStart: section.start, loopEnd: section.end}));
    playback.seek(section.start);
  };
  const renameSection = (id: string, name: string) => setSaved(current => ({...current, sections: current.sections.map(section => section.id === id ? {...section, name} : section)}));
  const deleteSection = (id: string) => setSaved(current => ({...current, sections: current.sections.filter(section => section.id !== id), selected: current.selected === id ? null : current.selected}));
  // A paused run must not acquire judgements from a different instrument.
  useEffect(() => {stop(); finishHistory();}, [instrumentId, stop, finishHistory]);
  const suggestionSeek = useRef(playback.seek); suggestionSeek.current = playback.seek;
  const applySuggestedLoop = useCallback((start: number,end: number) => {
    stop(); finishHistory();
    setLoopRange(start, end); setLoop(true);
    suggestionSeek.current(start);
  },[stop,finishHistory,setLoop,setLoopRange]);
  useEffect(() => {
    if (followMonophone && running && microphone.status === 'off') stop();
  }, [followMonophone, running, microphone.status, stop]);
  useEffect(() => {setLastAttempt(null); setBetweenTargets(false);}, [playback.pass]);
  useEffect(() => {if (!playback.running && !playback.paused) finishHistory();}, [playback.running, playback.paused, finishHistory]);
  const beat = playback.beat;
  const countIn = playback.running && beat < playback.entryBeat;
  const harmony = !countIn ? pieceHarmonies.find(chord => beat >= chord.start && beat < chord.start + chord.duration)
    ?? (!playback.running && beat < 0 ? pieceHarmonies[0] : undefined) : undefined;
  const target = !countIn ? exercise.find(note => beat >= note.start - 1e-7 && beat < note.start + note.duration - 1e-7) : undefined;
  const targetIndex = target ? exercise.indexOf(target) : -1;
  const targetGroup = groupAt(noteGroups, targetIndex);
  const targetAttempt = attempts[`${playback.pass}-${targetIndex}`];
  const targetHit = playback.running && Boolean(targetAttempt?.correctPitch);
  const futureAttacks = playback.running || playback.paused ? upcomingAttacks(beat, playback.entryBeat, playback.endBeat, lookahead,
    loop ? {start: loopStart ?? START, end: loopEnd ?? END} : null, playback.pass, exercise) : [];
  const noteStart = target ? Math.max(target.start, playback.entryBeat) : beat;
  const noteEnd = target ? Math.min(target.start + target.duration, playback.endBeat) : beat;
  const progress = target && noteEnd > noteStart ? (beat - noteStart) / (noteEnd - noteStart) : 0;
  const pitch = microphone.pitch;
  const writtenHarmonies = useMemo(() => pieceHarmonies.map(chord => transposeChord(chord, writtenOffset)), [pieceHarmonies, writtenOffset]);
  const writtenHarmony = harmony ? writtenHarmonies[pieceHarmonies.indexOf(harmony)] : undefined;
  const writtenTarget = targetIndex >= 0 ? writtenScore.melody[targetIndex] : undefined;
  const writtenAttempts = useMemo(() => Object.fromEntries(Object.entries(attempts).map(([id, attempt]) => [id, {...attempt, note: attempt.note + writtenOffset}])), [attempts, writtenOffset]);
  // A selected section is drawn like a note group, whether or not practice is running.
  const sectionGroup = sectionRange && sectionRange.notes.length ? {notes: writtenScore.melody.slice(sectionRange.first, sectionRange.first + sectionRange.notes.length),
    current: playback.running || playback.paused ? Math.max(0, targetIndex - sectionRange.first) : 0} : undefined;
  // With Note groups on, the group around the target is drawn the same way,
  // including a group of one note.
  // At a rest (or a count-in) there is no current group and the whole board dims.
  const noteGroup = !showMelody || !noteGroups.length ? undefined
    : targetGroup ? {notes: writtenScore.melody.slice(targetGroup.start, targetGroup.end + 1), current: targetIndex - targetGroup.start} : {notes: [], current: 0};
  const togglePlayback = async () => {
    if (microphone.status === 'starting' || calibrating) return;
    if (playback.running) {playback.pause(); return;}
    if (followMonophone && microphone.status !== 'listening' && !await microphone.start()) return;
    if (playback.paused) {await playback.resume(); return;}
    setAttempts({}); setLastAttempt(null); setBetweenTargets(false);
    history.begin();
    await playback.start();
  };
  const toggleListening = () => {
    if(microphone.status==='starting'||calibrating)return;
    if(microphone.status==='listening')microphone.stop();
    else void microphone.start();
  };
  const navigationBeat = playback.pendingBeat ?? Math.max(beat, playback.entryBeat);
  const goBack = () => playback.seek(adjacentLoopPoint(navigationBeat, -1, loopStart, loopEnd, score));
  usePracticeShortcuts({beat: navigationBeat, loopStart, loopEnd, noteGroups, onToggle: () => void togglePlayback(), onSeek: playback.seek,
    onToggleHelp: () => setShortcutsOpen(open => !open),
    onToggleFocus: () => setFocusMode(!maximized),
    onToggleMetronome: () => {
      if (followMonophone) {announce('No metronome in free time'); return;}
      announce(`Metronome ${metronome ? 'off' : 'on'}`); setMetronome(!metronome);
    },
    onToggleLoop: () => {
      if (calibrating) return;
      announce(`Loop ${loop ? 'off' : 'on'}`); setLoop(!loop);
    },
    onTempoStep: step => {
      if (calibrating) return;
      const next = Math.max(10, Math.min(420, Math.round(bpm) + step));
      announce(`${next} BPM`); setBpm(next);
    },
    // With a section selected, left/right move along the cards; while playing, the next one is cued.
    onStep: direction => {
      if (!saved.selected || calibrating) return false;
      const next = adjacentSection(saved.sections, saved.selected, direction);
      if (next) {announce(playback.running ? `Next: ${next.name}` : next.name); selectSection(next.id);}
      return true;
    },
    onPlayChord: () => {if (!calibrating && harmony) void playback.playChord(harmony.notes.map(note => note.note));}});
  const toast = notice && <Box key={notice.id} role="status" aria-live="polite" data-practice-toast="true" position="fixed" left="50%" bottom="28px" transform="translateX(-50%)" zIndex={1500}
    px={4} py={2} borderRadius="full" borderWidth="1px" bg="bg" color="fg" fontSize="sm" fontWeight="semibold" boxShadow="lg" pointerEvents="none" whiteSpace="nowrap" fontFamily="'JetBrains Mono', monospace">{notice.text}</Box>;
  const shortcutPanel = shortcutsOpen && <Box role="dialog" aria-label="Keyboard shortcuts" data-shortcut-panel="true" position="fixed" top="50%" left="50%" transform="translate(-50%, -50%)" zIndex={1450}
    width="min(560px, calc(100vw - 24px))" maxHeight="calc(100vh - 24px)" overflowY="auto" p={4} borderWidth="1px" borderRadius="lg" bg="bg" color="fg" boxShadow="xl" fontSize="sm" fontFamily="'JetBrains Mono', monospace">
    <Flex justify="space-between" align="center" mb={3}>
      <Text fontWeight="semibold">Keyboard shortcuts</Text>
      <Button size="xs" variant="ghost" aria-label="Close keyboard shortcuts" onClick={() => setShortcutsOpen(false)}>Close</Button>
    </Flex>
    <Box as="dl" display="grid" gridTemplateColumns="max-content 1fr" columnGap={4} rowGap={2} m={0}>
      {PRACTICE_SHORTCUTS.map(([keys, action]) => <Box key={keys} display="contents">
        <Box as="dt" fontWeight="semibold" whiteSpace="nowrap">{keys}</Box><Box as="dd" m={0} color="fg.muted">{action}</Box>
      </Box>)}
    </Box>
    <Text fontSize="xs" color="fg.muted" mt={3}>Keys that type a character are left alone in text fields. Arrow keys keep their usual meaning in menus and sliders.</Text>
  </Box>;
  // The board is the same element in the page and in the distraction-free view.
  const board = <PracticeHexMap fill={maximized} fitNotes={sectionGroup ? sectionGroup.notes : writtenScore.melody} targetSpan={target && noteEnd > noteStart ? {id: `${playback.pass}:${targetIndex}`, start: noteStart, end: noteEnd} : undefined} cueBeat={beat} cueClock={followMonophone ? undefined : () => {
          const now = playback.positionAt(performance.now());
          return now ? {beat: now.beat, msPerBeat: 60000 / bpm} : null;
        }} dimOutsideGroup={Boolean(sectionGroup ?? noteGroup)} group={sectionGroup ?? noteGroup} noteTrail={noteTrails.settings} extendedLowRange={instrumentId === 'guitar'} midiNotes={midiNotes.map(note => note + writtenOffset)} detectedTunings={inputMode === 'polyphonic' ? polyphone.tunings.map(reading => ({...reading, note: reading.note + writtenOffset})) : []} detectedNotes={inputMode === 'polyphonic' ? polyphone.notes.map(note => note + writtenOffset) : []} target={showMelody ? writtenTarget : undefined} targetHit={targetHit} futureAttacks={showMelody ? futureAttacks.map(cue => ({...cue, note: writtenScore.melody[exercise.indexOf(cue.note)]})) : []} progress={progress} heard={pitch ? pitch.note + writtenOffset : null} heardCents={pitch?.cents ?? null} wind={inputMode === 'ewi' ? ewi.source : undefined} windOffset={writtenOffset}
        transpose={transpose} mode={mode} harmony={showHarmony ? writtenHarmony : undefined} previewNote={playback.previewNote === null ? null : playback.previewNote + writtenOffset} practicing={playback.running} onPlayNote={note => {if(!calibrating) void playback.playNote(note - writtenOffset);}} showGuideTones={analysis.guideTones}/>;
  const boardToggle = <button type="button" data-board-maximize={maximized ? 'exit' : 'enter'} aria-pressed={maximized}
    aria-label={maximized ? 'Exit focus mode' : 'Focus mode: maximize the board'} title={maximized ? 'Exit focus mode (F or Esc)' : 'Focus mode (F): the board fills the window and everything else is hidden'}
    onClick={event => {event.currentTarget.blur(); setFocusMode(!maximized);}}
    style={{position: 'absolute', top: 8, right: 8, width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 6, cursor: 'pointer',
      border: '1px solid var(--chakra-colors-border)', background: 'var(--chakra-colors-bg)', color: 'var(--chakra-colors-fg)', opacity: 0.75}}>
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {maximized ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"/> : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/>}
    </svg>
  </button>;
  // Distraction-free: only the board, filling the window. Playback, input and
  // the keyboard shortcuts keep working; nothing else on the page is rendered.
  if (maximized) return <Box data-board-maximized="true" position="fixed" inset={0} zIndex={1400} bg="bg" fontFamily="'JetBrains Mono', monospace">
    <PracticeScoreContext.Provider value={writtenScore}>{board}</PracticeScoreContext.Provider>
    {boardToggle}
    {toast}
    {shortcutPanel}
  </Box>;
  return (
    <Stack p={3} gap={4} maxWidth="1200px" mx="auto" fontFamily="'JetBrains Mono', monospace">
      <Link asChild textDecoration="underline" alignSelf="start"><RouterLink to="/lumatone">Back to Lumatone</RouterLink></Link>
      <Heading as="h1">Monophone practice</Heading>
      <Text>{score.title} · {score.composer} · {score.bars.length} bars. Follow the target and watch your tuning indicator.</Text>
      <AccordionRoot collapsible lazyMount={false} unmountOnExit={false}>
        <AccordionItem value="midi">
          <AccordionItemTrigger>MIDI configuration</AccordionItemTrigger>
          <AccordionItemContent>
            <MidiConfig/>
            <Text fontSize="xs" color="fg.muted" mt={2}>Select Lumatone In to highlight held notes on the hex layout. MIDI input displays notes independently of monophone feedback.</Text>
          </AccordionItemContent>
        </AccordionItem>
      </AccordionRoot>
      <Flex gap={3} align="center" wrap="wrap">
        <Button disabled={microphone.status === 'starting' || calibrating} onClick={() => void togglePlayback()}>{playback.running ? 'Pause practice' : playback.paused ? 'Resume practice' : 'Start practice'}</Button>
        <Button variant="outline" disabled={microphone.status === 'starting' || calibrating} onClick={toggleListening}>{microphone.status === 'starting' ? 'Opening microphone…' : microphone.status === 'listening' ? inputMode === 'ewi' ? 'Stop EWI input' : 'Stop microphone' : inputMode === 'polyphonic' ? 'Listen to guitar' : inputMode === 'ewi' ? 'Listen to EWI' : 'Listen to monophone'}</Button>
      </Flex>
      {settingsError && <Text role="status" color="orange.500" fontSize="xs">{settingsError}</Text>}
      <Flex gap={3} wrap="wrap" align="stretch">
      <PracticePanel id="playback" title="Playback" flex="1 1 260px">
        <Flex gap={3} wrap="wrap" align="center" fontSize="sm">
        <Flex as="label" gap={2} align="center">Tempo
          <PracticeTempoInput bpm={bpm} onChange={setBpm} disabled={calibrating}/> BPM
        </Flex>
        <Flex as="label" gap={2} align="center" wrap="wrap" width="100%">Concert key
          {range && !range.fits && <Text as="span" color={outsideColor} aria-label="Melody outside instrument range">⚠</Text>}
          <Dropdown aria-label="Key" aria-invalid={range ? !range.fits : undefined} aria-describedby="practice-instrument-range" style={{maxWidth: '100%', color: rangeColor(range)}} value={key} disabled={playback.running} onValueChange={choiceValue => setConcertKey(Number(choiceValue))}>
            {Array.from({length: 12}, (_, tonic) => <option key={tonic} value={tonic} style={{color: rangeColor(keyRanges[tonic])}}>{pitchLabel(tonic, mode)} {score.quality} · {rangeLabel(keyRanges[tonic])}</option>)}
          </Dropdown>
        </Flex>
        <Flex as="label" gap={2} align="center" wrap="wrap" width="100%">Register
          <Dropdown aria-label="Register" aria-invalid={range ? !range.fits : undefined} aria-describedby="practice-instrument-range" style={{maxWidth: '100%', color: rangeColor(range)}} value={register} disabled={playback.running} onValueChange={choiceValue => setRegister(Number(choiceValue))}>
            {registerOptions.map((option, index) => <option key={option.value} value={option.value} style={{color: rangeColor(registerRanges[index])}}>{option.label} · {rangeLabel(registerRanges[index])}</option>)}
          </Dropdown>
        </Flex>
        <Flex as="label" gap={2}><input type="checkbox" checked={loop} onChange={event => setLoop(event.target.checked)}/>Loop playback (R)</Flex>
        </Flex>
        <Text id="practice-instrument-range" role="status" fontSize="xs" mt={2} color={rangeColor(range)} data-testid="instrument-range-warning">
          {range ? `${rangeLabel(range)}: written melody ${noteName(range.low, mode)}–${noteName(range.high, mode)}; ${instrument.label} range ${noteName(instrument.writtenLow, mode)}–${noteName(instrument.writtenHigh, mode)}.` : 'No melody to check.'}
        </Text>
        <Text fontSize="xs" color="fg.muted" mt={1}>Keys use the current register; registers use the current key. Checks the full melody. Typical ranges; model and player limits vary. Saxophone altissimo excluded.</Text>
      </PracticePanel>
      <PracticePanel id="input" title="Instrument input" flex="1 1 260px">
        <Flex gap={3} wrap="wrap" align="center" fontSize="sm">
        <Flex as="label" gap={1} direction="column" width="100%" minWidth={0}>Audio detection
          <Dropdown aria-label="Audio detection" value={inputMode} onValueChange={choiceValue => {
            monophone.stop(); polyphone.stop(); playback.stop(); history.finish();
            setDetection(choiceValue === 'polyphonic' ? 'polyphonic' : 'monophonic');
          }} disabled={playback.running || calibrating || microphone.status === 'starting' || instrumentId === 'ewi'}>
            <option value="monophonic">Single note / precise tuner</option>
            <option value="polyphonic">Guitar / polyphonic (experimental)</option>
            {instrumentId === 'ewi' && <option value="ewi">MIDI wind controller (set by the EWI instrument)</option>}
          </Dropdown>
        </Flex>
        {inputMode === 'ewi' && <Flex gap={2} wrap="wrap" align="center" width="100%">
          <Flex as="label" gap={2} align="center">Bend range
            <Dropdown aria-label="EWI bend range" value={ewiBendRange} onValueChange={choiceValue => setEwiBendRange(Number(choiceValue))}>
              {EWI_BEND_RANGES.map(range => <option key={range} value={range}>±{range} semitone{range === 1 ? '' : 's'}</option>)}
            </Dropdown>
          </Flex>
          <Text fontSize="xs" color={ewi.status === 'listening' ? 'fg.muted' : 'orange.500'} data-testid="ewi-status">{ewi.status === 'listening' ? 'EWI In connected. Notes, breath and bend come from MIDI; no microphone is used.' : ewiSelected ? 'EWI In is selected but not connected or paused.' : 'Select your controller as EWI In under MIDI configuration.'}</Text>
        </Flex>}
        <Flex as="label" gap={1} direction="column" width="100%" minWidth={0}><Box as="span">Instrument <InstrumentIcon instrumentId={instrumentId}/></Box>
          <Dropdown aria-label="Transposing instrument" style={{width: '100%', minWidth: 0}} value={instrumentId} disabled={playback.running || calibrating}
            onValueChange={choiceValue => setInstrumentId(practiceInstrument(choiceValue).id)}>
            {transposingInstruments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </Dropdown>
        </Flex>
        <Text fontSize="sm" data-testid="instrument-pitch-label">{instrumentPitchLabel(instrument, mode)}</Text>
        <Flex as="label" gap={2}><input type="checkbox" checked={followMonophone} disabled={playback.running || calibrating} onChange={event => setFollowMonophone(event.target.checked)}/>Follow monophone (free time)</Flex>
        <Flex as="label" gap={2}><input type="checkbox" checked={allowLowOctaveUp} disabled={playback.running} onChange={event => setAllowLowOctaveUp(event.target.checked)}/>Accept octave up below C4</Flex>
        <Flex as="label" gap={2} align="center">Input timing correction
          <input aria-label="Input timing correction" type="number" min={-300} max={500} step={10} value={latency} disabled={followMonophone || calibrating} style={{width: 75}} onChange={event => setLatency(Math.max(-300, Math.min(500, Number(event.target.value) || 0)))}/> ms
        </Flex>
        </Flex>
        <Text fontSize="xs" color="fg.muted" mt={2}>Notes and chords use written instrument pitch. Playback, the concert key, and saved judgements stay in concert pitch. Positive timing correction compensates for delayed input.</Text>
        {inputMode === 'monophonic' && <TimingCalibration disabled={playback.running || followMonophone || microphone.status==='starting'} setup={microphone.status==='listening'?microphone.setup:null}
          onPrepare={()=>{stop();playback.stopPreview();finishHistory();microphone.stop();}} onBusy={setCalibrating} onCorrection={setLatency}/>}
        {followMonophone && <Text fontSize="xs" color="fg.muted" mt={2}>Play at your own pace. A held matching pitch within ±35 cents advances the playhead; repeated notes need a new articulation. Tempo sets motion between notes and sound lengths. No early/late grading.</Text>}
      </PracticePanel>
      <PracticePanel id="sound" title="Sound" flex="1 1 260px">
        <Flex gap={3} wrap="wrap" align="center" fontSize="sm">
        <Flex as="label" gap={2}><input type="checkbox" checked={guide} onChange={event => setGuide(event.target.checked)}/>Guide sound</Flex>
        <Flex as="label" gap={2}><input type="checkbox" checked={metronome} disabled={followMonophone} onChange={event => setMetronome(event.target.checked)}/>Metronome (M)</Flex>
        <Flex as="label" gap={2}><input type="checkbox" checked={harmonySound} disabled={!hasChords} onChange={event => setHarmonySound(event.target.checked)}/>Chord sound</Flex>
        <Flex as="label" gap={2} align="center" fontSize="sm">Chord volume
          <input aria-label="Chord volume" type="range" min={0} max={100} value={harmonyVolume} style={{width: 90}} onChange={event => setHarmonyVolume(Number(event.target.value))}/>
        </Flex>
        </Flex>
      </PracticePanel>
      <PracticePanel id="display" title="Display" flex="1 1 260px">
        <Flex gap={3} wrap="wrap" align="center" fontSize="sm">
        <Button size="sm" variant="outline" onClick={() => setMode(value => value === 'dozenal' ? 'jazz' : 'dozenal')}>Labels: {mode === 'dozenal' ? 'Dozenal' : 'Jazz'}</Button>
        <Flex as="label" gap={2}><input type="checkbox" checked={showHarmony} disabled={!score.chords.length} onChange={event => setShowHarmony(event.target.checked)}/>Show chords</Flex>
        <Flex as="label" gap={2}><input type="checkbox" checked={showMelody} onChange={event => setShowMelody(event.target.checked)}/>Show melody</Flex>
          {Boolean(score.lyrics?.length) && <Flex as="label" gap={2}><input type="checkbox" checked={showLyrics} onChange={event => setShowLyrics(event.target.checked)}/>Show lyrics</Flex>}
        <Flex as="label" gap={2}><input type="checkbox" disabled={!showMelody || !score.chords.length} checked={showMelodyRoles} onChange={event => setShowMelodyRoles(event.target.checked)}/>Melody roles</Flex>
        <Flex as="label" gap={2}><input type="checkbox" checked={showChordTransitions} disabled={!showHarmony} onChange={event => setShowChordTransitions(event.target.checked)}/>Previous voicing &amp; root arrows</Flex>
        <Flex as="label" gap={2} align="center">Upcoming attacks
          <Dropdown aria-label="Upcoming attacks" disabled={!showMelody && !(showLyrics && score.lyrics?.length)} value={lookahead} onValueChange={choiceValue => setLookahead(Number(choiceValue))}>
            {Array.from({length: 9}, (_, count) => <option key={count} value={count}>{count}</option>)}
          </Dropdown>
        </Flex>
        <Flex as="label" gap={2} align="center">Note groups
          <Dropdown aria-label="Note groups" disabled={!showMelody} value={noteGroupMode} onValueChange={choiceValue => setNoteGroupMode(choiceValue as NoteGroupMode)}>
            <option value="off">Off</option><option value="beams">{hasWrittenBeams(exercise) ? 'Beams (as written)' : 'Beats (no beam data)'}</option><option value="contour">Contour (direction)</option>
          </Dropdown>
        </Flex>
        </Flex>
        <NoteTrailControls {...noteTrails}/>
        <Text fontSize="xs" color="fg.muted" mt={2}>The brightest outline marks the actual next attack; later outlines are fainter. Repeated notes and loop passes remain separate attacks. Set 0 to hide.</Text>
      </PracticePanel>
      </Flex>
      {!score.source && <PracticePanel id="analysis" title="Analysis" bare><PracticeAnalysisControls options={analysis} setOptions={setAnalysis} phraseStarts={phraseStarts} setPhraseStarts={setPhraseStarts}/></PracticePanel>}
      {(microphone.error || playback.error) && <Text role="alert" color="red.500">{microphone.error || playback.error}</Text>}
      {history.error && <Text role="alert" color="orange.500">{history.error}</Text>}
      <PracticeScoreContext.Provider value={writtenScore}>
      <PracticePanel id="tuner" title="Tuner and judgement" bare>
      <Flex gap={3} wrap="wrap">
        {inputMode === 'polyphonic' ? <Box borderWidth="1px" borderRadius="md" p={3} flex="1" minWidth={0} role="status" aria-live="polite">
          <Text fontWeight="semibold">Polyphonic input · experimental</Text>
          <Text data-testid="polyphonic-note-readout" fontSize="lg" height="2.75rem" lineHeight="1.5" whiteSpace="nowrap" overflowX="auto" overflowY="hidden" tabIndex={0} aria-label="Detected notes in written pitch">{polyphone.notes.length ? polyphone.notes.map(note => {const cents = polyphone.tunings.find(reading => reading.note === note)?.cents; return `${pitchLabel(note + writtenOffset, mode)}${Math.floor((note + writtenOffset) / 12) - 1}${cents === null || cents === undefined ? ' (—)' : ` (${cents >= 0 ? '+' : ''}${Math.round(cents)}¢)`}`;}).join(' · ') : microphone.status === 'listening' ? 'Listening for notes…' : 'Start listening to detect guitar notes'}</Text>
          <Text fontSize="xs" color="fg.muted">{polyphone.delayMs === null ? '' : `Detector delay: ${polyphone.delayMs} ms · `}Experimental per-note tuning: dot above center = sharp, below = flat. A dash means insufficient isolated harmonics. Tuning estimates are visual feedback; melody judgements check the detected note set; full chord voicings are not graded. Use headphones to keep guide/chord audio out of the microphone.</Text>
        </Box> : inputMode === 'ewi' ? <WindPracticeTuner source={ewi.source} target={playback.running && writtenTarget ? writtenTarget.note + transpose : undefined} mode={mode} notationOffset={writtenOffset} allowLowOctaveUp={allowLowOctaveUp}
          listening={microphone.status === 'listening'} countIn={countIn ? Math.min(COUNT_IN_BEATS, Math.ceil(playback.entryBeat - beat)) : null}
          location={!playback.running ? 'Free tuning' : followMonophone && !countIn ? playback.waiting ? 'Waiting for your instrument' : 'Following your pace' : target?.location ?? 'Three-beat count-in from the playhead'}/>
          : <PracticeTuner target={playback.running && writtenTarget ? writtenTarget.note + transpose : undefined} pitch={pitch} mode={mode} notationOffset={writtenOffset} allowLowOctaveUp={allowLowOctaveUp}
          listening={microphone.status === 'listening'} countIn={countIn ? Math.min(COUNT_IN_BEATS, Math.ceil(playback.entryBeat - beat)) : null}
          location={!playback.running ? 'Free tuning' : followMonophone && !countIn ? playback.waiting ? 'Waiting for your instrument' : 'Following your pace' : target?.location ?? 'Three-beat count-in from the playhead'}/>}
        {playback.running && <PracticeJudgement attempt={lastAttempt ? {...lastAttempt, note: lastAttempt.note + writtenOffset} : null} freeTime={followMonophone} running={playback.running} listening={microphone.status === 'listening'}
          betweenTargets={betweenTargets} mode={mode} transpose={transpose}/>}
      </Flex>
      </PracticePanel>
      <PracticePanel id="board" title="Board" bare><Box position="relative">{board}{boardToggle}</Box></PracticePanel>
      {toast}
      {shortcutPanel}
      {showLyrics && Boolean(score.lyrics?.length) && <PracticePanel id="lyrics" title="Lyrics" bare><PracticeLyrics lyrics={score.lyrics!} beat={beat} countIn={countIn}
        entryBeat={playback.entryBeat} endBeat={playback.endBeat} pass={playback.pass} cueCount={lookahead}
        cueing={playback.running || playback.paused} loop={loop ? {start: loopStart ?? START, end: loopEnd ?? END} : null}/></PracticePanel>}
      <PracticePanel id="sections" title="Sections" bare>
      <PracticeSections sections={saved.sections} selected={saved.selected} melody={writtenScore.melody} transpose={transpose} mode={mode} disabled={calibrating} editingDisabled={playback.running || calibrating}
        canSave={canSaveSection} onSave={saveSection} onSelect={selectSection} onRename={renameSection} onDelete={deleteSection}/>
      </PracticePanel>
      <PracticePanel id="timeline" title="Transport and timeline" bare>
      <PracticeTimeline beat={beat} entryBeat={playback.entryBeat} endBeat={playback.endBeat} pass={playback.pass} running={playback.running}
        onTogglePlayback={() => void togglePlayback()} onToggleListening={toggleListening} microphoneStarting={microphone.status==='starting'} onBpmChange={setBpm} onBack={goBack} transportDisabled={microphone.status === 'starting' || calibrating}
        pendingBeat={playback.pendingBeat} target={writtenTarget} harmony={writtenHarmony} mode={mode} transpose={transpose} keyTranspose={keyTranspose} notationOffset={writtenOffset} pieceHarmonies={writtenHarmonies} showHarmony={showHarmony} showMelody={showMelody} showMelodyRoles={showMelody && showMelodyRoles} showChordTransitions={showChordTransitions} bpm={bpm}
        loop={loop} loopStart={loopStart} loopEnd={loopEnd} onLoopChange={setLoop} onLoopStart={changeLoopStart} onLoopEnd={changeLoopEnd} onLoopRange={setLoopRange} onSeek={playback.seek}
        onMelody={note => {if(calibrating)return;playback.seek(note.start); void playback.playNote(note.note + transpose - writtenOffset);}}
        onHarmony={chord => {if(calibrating)return;playback.seek(chord.start); void playback.playChord(chord.notes.map(note => note.note - writtenOffset));}}
        attempts={writtenAttempts} listening={microphone.status === 'listening'} freeTime={followMonophone} analysis={analysis} phraseStarts={phraseStarts} noteGroups={showMelody ? noteGroups : []}/>
      </PracticePanel>
      </PracticeScoreContext.Provider>
      <PracticePanel id="suggestions" title="Suggested loops" bare>
      <PracticeSuggestions data={history.data} running={playback.running} bpm={bpm} transpose={transpose}
        keyTranspose={keyTranspose} freeTime={followMonophone} allowLowOctaveUp={allowLowOctaveUp} onApply={applySuggestedLoop}/>
      </PracticePanel>
      <PracticePanel id="history" title="Practice history" bare>
      <PracticeHistoryPanel data={history.data} error={history.error} recovery={history.recovery} activeId={history.activeId} running={playback.running} mode={mode} onExport={history.exportJSON} onImport={history.importJSON} sections={saved.sections} selectedSection={saved.selected}/>
      </PracticePanel>
      {score.source && <PracticePanel id="source" title="Source and credits" bare defaultOpen={false}><Box fontSize="xs" color="fg.muted"><Link href={score.source} target="_blank" rel="noreferrer" textDecoration="underline">{score.collection ?? 'OpenBook'} source</Link> · {score.credit}. {score.chords.length ? 'Chord voicings are generated from the source harmony. ' : 'No chord symbols are supplied in this arrangement. '}Melody uses the upper voice of written chords.{score.copyright && <Text>{score.copyright} {score.copyrightExtra}</Text>}{score.warnings?.map(warning => <Text key={warning} color="orange.500">{warning}</Text>)}</Box></PracticePanel>}
      <PracticePanel id="help" title="Help" bare defaultOpen={false}><Stack gap={2}>
      <Text fontSize="sm" color="fg.muted">Click a hex to hear its guide tone. When stopped, click a harmony or melody strip cell to hear it. {followMonophone ? 'In free time, strip clicks move the playhead immediately.' : 'While playing, a strip click queues a jump on the next beat.'} Set optional loop points while stopped. Dark outline in light mode, white in dark mode: play now. Green outline: correct pitch; timing is judged separately. Dashed hexagon: coming next. The small bar at the bottom of the active hex shortens over the note’s duration. Small monochrome indicator at the top: your detected note. Dot above center = sharp; below = flat; centered = in tune.{showHarmony ? ' Gold borders: chord tones; a double border marks the root. Harmony and melody share the same beat scale below the map.' : ''} Moving right adds 2 semitones; up-right adds 7.</Text>
      <Text fontSize="sm" color="fg.muted">Listening keeps your sound settings; headphones help keep playback out of the microphone. Audio is analyzed on this device and is not recorded or uploaded.</Text>
      <Text fontSize="sm" color="fg.muted">This first version detects entrances after a pitch change or a brief break in sound. Repeated tongued notes need that break to register; a held note never earns a second entrance automatically.</Text>
      </Stack></PracticePanel>
    </Stack>
  );
}
export default function LumatonePractice() {
  if (!practiceScores.length) return <Text p={6}>No local arrangements are installed.</Text>;
  return <PracticeLibrary/>;
}

function PracticeLibrary() {
  const settings = usePracticeSettings();
  const [selected, setSelected] = useSavedState('tune', practiceScores[0].id, value => practiceScores.some(piece => piece.id === value));
  const [score, setScore] = useState(stellaScore);
  const [loadError, setLoadError] = useState('');
  const [maximized, setMaximized] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const entry = practiceScores.find(piece => piece.id === selected)!;
    setLoadError('');
    loadPracticeScore(entry, controller.signal).then(loaded => {
      if (!controller.signal.aborted) setScore(loaded);
    }).catch(error => {if (!controller.signal.aborted) setLoadError(String(error.message));});
    return () => controller.abort();
  }, [selected, retry]);
  const [search, setSearch] = useState('');
  const [collection, setCollection] = useSavedState('collection', 'all', oneOf('all', 'custom', 'OpenBook', 'Effendi', 'Wikifonia'));
  const failures = [...(importReport.failures as {file: string; reason: string}[]).map(item => ({...item, collection: 'OpenBook'})), ...(effendiReport.failures as {file: string; reason: string}[]).map(item => ({...item, collection: 'Effendi'})), ...(wikifoniaReport.failures as {file: string; reason: string}[]).map(item => ({...item, collection: 'Wikifonia'}))];
  const matches = practiceScores.filter(piece => piece.id === selected || ((collection === 'all' || piece.collection === collection || (collection === 'custom' && !piece.collection)) && `${piece.title} ${piece.composer} ${piece.edition ?? ''}`.toLowerCase().includes(search.toLowerCase())));
  return <>
    {!maximized && <Box p={3} pb={0} maxWidth="1200px" mx="auto"><PracticePanel id="tune" title="Tune" bare><Flex gap={3} wrap="wrap" align="center">
      <Flex gap={2} align="center" wrap="wrap" fontSize="sm" width="100%" minWidth={0}>
        <Text color="fg.muted">Collections:</Text>
        <Link href="https://github.com/veltzer/book-openbook" target="_blank" rel="noopener noreferrer" textDecoration="underline">OpenBook</Link>
        <Text color="fg.muted">·</Text>
        <Link href="https://effendi.me/jazz/repo/" target="_blank" rel="noopener noreferrer" textDecoration="underline">Effendi / Modern Jazz Fake Book</Link>
        <Text color="fg.muted">·</Text>
        <Link href="https://github.com/smashub/choco/tree/main/partitions/wikifonia/raw" target="_blank" rel="noopener noreferrer" textDecoration="underline">Wikifonia / ChoCo</Link>
      </Flex>
      <Flex as="label" gap={2} align="center" minWidth={0} maxWidth="100%">Collection <Dropdown style={{minWidth: 0, maxWidth: '100%'}} aria-label="Collection" value={collection} onValueChange={choiceValue => setCollection(choiceValue)}>
        <option value="all">All collections</option><option value="custom">Your arrangements</option><option value="OpenBook">OpenBook</option><option value="Effendi">Effendi / Modern Jazz Fake Book</option><option value="Wikifonia">Wikifonia / ChoCo</option>
      </Dropdown></Flex>
      <Flex as="label" gap={2} align="center" minWidth={0} maxWidth="100%">Find a tune <input aria-label="Find a tune" value={search} onChange={event => setSearch(event.target.value)} placeholder="Title or composer" style={{minWidth: 0, maxWidth: '100%'}}/></Flex>
      <Flex as="label" gap={2} align="center" width="100%" minWidth={0}>Tune <Dropdown aria-label="Tune" value={selected} onValueChange={choiceValue => setSelected(choiceValue)} style={{width: 480, maxWidth: '100%', minWidth: 0}}>
        {[practiceScores.find(piece => piece.id === selected)!, ...matches.filter(piece => piece.id !== selected).slice(0, 199)].map(piece => <option key={piece.id} value={piece.id}>{piece.title}{piece.collection ? ` · ${piece.collection}` : ''}{piece.edition ? ` · ${piece.edition}` : ''}{piece.melodyOnly ? ' · melody only' : ''}{piece.hasLyrics ? ' · lyrics' : ''}</option>)}
        {failures.filter(item => (collection === 'all' || item.collection === collection) && item.file.toLowerCase().includes(search.toLowerCase())).slice(0, 50).map(item => <option key={`${item.collection}-${item.file}`} disabled>{item.file.replace('.ly.tera', '').replace(/_/g, ' ')} · {item.collection} · needs review</option>)}
      </Dropdown></Flex>
      <Text fontSize="xs" color="fg.muted">{matches.length > 200 ? `Showing first 200 of ${matches.length} matches; narrow your search. · ` : ""}{importReport.imported} OpenBook tunes · {effendiReport.imported} Effendi arrangements ({effendiReport.melodyOnly} melody-only) · {wikifoniaReport.imported} Wikifonia tunes · {failures.length} need review</Text>
      <Box as="details" fontSize="xs" color="fg.muted" maxWidth="100%" overflowWrap="anywhere"><summary>Import notes</summary>
        <Text>Voicings are generated. Melody chords use their upper note. Marked D.S./D.C. jumps follow written order. Roman-numeral analysis is available for your Stella arrangement. Up to 50 source issues are shown here; complete reports are available in the collection files.</Text>
        {failures.slice(0, 50).map(item => <Text key={`${item.collection}-${item.file}`}>{item.collection} · {item.file.replace('.ly.tera', '').replace(/_/g, ' ')}: {item.reason}</Text>)}
      </Box>
    </Flex></PracticePanel></Box>}
    {score.id === selected ? <PracticeScoreContext.Provider value={score}><PracticePiece key={score.id} settings={settings} maximized={maximized} onMaximize={setMaximized}/></PracticeScoreContext.Provider>
      : <Stack p={4} role="status"><Text>{loadError || 'Loading tune…'}</Text>{loadError && <Button onClick={() => setRetry(value => value + 1)}>Try again</Button>}</Stack>}
  </>;
}
