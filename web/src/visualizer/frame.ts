// The contract between whatever produces data and the spiral visualizer.
//
// A source hands the visualizer a frame: levels on a log-frequency grid. The
// visualizer knows nothing about audio, MIDI, or how the levels were made.

/** A log-spaced frequency grid: bin k is at minFrequency * 2^(k / binsPerOctave). */
export type FrameGrid = {
  minFrequency: number;
  binsPerOctave: number;
  binCount: number;
};

export type SourceFrame = FrameGrid & {
  /** One value per bin. */
  level: Float32Array;
  /**
   * What `level` holds. 'amplitude' is linear, with a full-scale sinusoid reading 1;
   * the visualizer applies its sensitivity, range, contrast, and weighting.
   * 'thickness' is already 0 to 1 and is drawn as it is, for sources that know
   * exactly what they want shown (MIDI notes, a synthesizer's own partials).
   */
  scale: 'amplitude' | 'thickness';
  /**
   * Optional, 0 to 1 per bin: how much of the level is a steady tone at that bin's
   * frequency. Absent when the source has no focus stage; everything then counts as 1.
   */
  focus?: Float32Array;
};

/**
 * Read once per animation frame. Return undefined while there is nothing to show.
 * The frame and its arrays may be reused between calls. Sources layered in one
 * visualizer must share minFrequency and binsPerOctave; a mismatched one is skipped.
 */
export type VisualizerSource = {
  read(): SourceFrame | undefined;
};

/** An optional stage that adds `focus` to a spectrum. See ../visualizer-focus. */
export type FocusConfig = {
  sampleRate: number;
  /** Samples between successive frames. */
  hop: number;
  /** Grid frequency of each bin, in Hz. */
  frequencies: Float32Array;
  toleranceHz: number;
};

export type FocusProcessor = {
  readonly focus: Float32Array;
  setTolerance(hz: number): void;
  /**
   * Called once per analysis frame with the complex spectrum on the grid. Phases are
   * referenced to the centre of the analysis window.
   */
  process(re: Float32Array, im: Float32Array): void;
};

export type FocusPlugin = {
  name: string;
  create(config: FocusConfig): FocusProcessor;
};

export type Theme = 'dark' | 'light';

/** A guide around the circumference: `turn` is the fraction of an octave above the reference. */
export type Landmark = {label: string; turn: number};

export type LandmarkSet = {
  landmarks: Landmark[];
  /** Spoke opacity, 0 to 1. */
  opacity: number;
  /** Distances beyond the outer turn, in CSS pixels: where the label sits and how far the spoke runs. */
  labelOffset: number;
  tick: number;
  fontSize: number;
  /**
   * Turn with the fundamental of what is sounding instead of staying on the reference, so a set of
   * harmonics lines up with the partials of the note being played. See followFundamental in display.ts.
   */
  follows?: boolean;
};

export type FrequencyRange = {
  /** Frequency of the 1:1 reference, at twelve o'clock. */
  referenceFrequency: number;
  octavesBelow: number;
  octaves: number;
};

export type LevelConfig = {
  /** Focused tones only, focused tones with the rest in grey, or plain level. */
  show: 'focused' | 'both' | 'magnitude';
  gainDb: number;
  rangeDb: number;
  contrast: number;
  /** Mark thickness, relative to the spacing between turns. */
  thickness: number;
  aWeighting: boolean;
};

export type TrailConfig = {
  seconds: number;
  /** Length of the whole trail along z, in units of the spiral's outer radius. Defaults to 2.4. */
  depth?: number;
  /** Width of one trail column, in cents. */
  pitchStepCents: number;
  timeSteps: number;
  particleSize: number;
  particleOpacity: number;
  /** Older sound moves toward the viewer instead of away. */
  towardViewer?: boolean;
};

export type Mouse3dConfig = {
  /** Whether a 3D mouse moves the spiral, as if held in the hand, or the camera. */
  mode: 'spiral' | 'camera';
  /** Seconds motion takes to build up and coast down; 0 is off. */
  inertia: number;
  moveSpeed: number;
  rotateSpeed: number;
  invertX: boolean;
  invertY: boolean;
  invertZ: boolean;
  invertTilt: boolean;
  invertRoll: boolean;
  invertYaw: boolean;
};

/** Color of a frequency, by its distance in octaves above the reference. Keep the function's identity stable between renders. */
export type ColorFunction = (octavesFromReference: number, theme: Theme) => [number, number, number];

export type VisualizerMode = 'flat' | 'trail' | 'particles';

export type VisualizerConfig = {
  mode: VisualizerMode;
  range: FrequencyRange;
  /** Pitch rises counterclockwise instead of clockwise. */
  counterclockwise?: boolean;
  landmarks: LandmarkSet[];
  level: LevelConfig;
  trail: TrailConfig;
  /**
   * Vertical field of view of the 3D views' camera, in degrees. Defaults to 45. The camera dollies with
   * it, so the spiral keeps its size and only the perspective changes. A stereo view sets its own
   * projection and ignores this.
   */
  fov?: number;
  mouse3d: Mouse3dConfig;
  color: ColorFunction;
  /** Text for the readout, given the frequency of the strongest focused tone. Defaults to the frequency in Hz. */
  describe?: (frequency: number) => string;
};

export type SpiralVisualizerProps = VisualizerConfig & {
  /** Drawn together; where they overlap, the stronger wins. */
  sources: VisualizerSource[];
  frozen: boolean;
  theme: Theme;
  /** Draw the 3D views side by side, one half per eye, for a stereo panel (see ./stereo.tsx). */
  stereo?: boolean;
};
