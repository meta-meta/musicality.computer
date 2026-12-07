import type {FocusPlugin} from '../visualizer/frame.ts';

// Loads the optional focus plugin from ../visualizer-focus, if this build has it.
//
// The plugin is left out when the folder is absent (the glob then matches nothing) or
// when the build sets VITE_SPIRAL_FOCUS=off (the branch below is removed at build
// time, and no chunk is emitted for the plugin). Either way the page runs on the plain
// spectrum.
const modules: Record<string, () => Promise<{default: FocusPlugin}>> = import.meta.env.VITE_SPIRAL_FOCUS === 'off'
  ? {}
  : import.meta.glob<{default: FocusPlugin}>('../visualizer-focus/index.ts');

export const focusPluginAvailable = Object.keys(modules).length > 0;

export async function loadFocusPlugin(): Promise<FocusPlugin | undefined> {
  const load = Object.values(modules)[0];
  return load ? (await load()).default : undefined;
}
