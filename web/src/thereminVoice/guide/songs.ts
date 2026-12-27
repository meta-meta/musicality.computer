import birthday from './Happy Birthday.ustx?raw';
import grace from './Amazing Grace.ustx?raw';
import danny from './Danny Boy.ustx?raw';
import joy from './Ode to Joy.ustx?raw';
import lullaby from "./Brahms' Lullaby.ustx?raw";
import greensleeves from './Greensleeves.ustx?raw';
import largo from './Largo (New World).ustx?raw';

import nocturne from './Night Signal.ustx?raw';

import swan from './The Swan.ustx?raw';
import vocalise from './Vocalise.ustx?raw';
import clair from './Clair de lune.ustx?raw';
import air from './Air on the G String.ustx?raw';
import schubert from './Ave Maria (Schubert).ustx?raw';
import gounod from './Ave Maria (Bach–Gounod).ustx?raw';
import arabesque from './Arabesque No. 1.ustx?raw';
import gymnopedie from './Gymnopédie No. 1.ustx?raw';
import gymnopedie2 from './Gymnopédie No. 2.ustx?raw';
import gymnopedie3 from './Gymnopédie No. 3.ustx?raw';
import moonlight from './Moonlight Sonata.ustx?raw';
import chopin from './Nocturne Op. 9 No. 2.ustx?raw';
import orbit from './Orbital Drift.ustx?raw';
import transmission from './Last Transmission.ustx?raw';

import airOrnamented from './ornamented/Air on the G String.ustx?raw';
import schubertOrnamented from './ornamented/Ave Maria (Schubert).ustx?raw';
import chopinOrnamented from './ornamented/Nocturne Op. 9 No. 2.ustx?raw';
import clairOrnamented from './ornamented/Clair de lune.ustx?raw';

export const songs = {
  'The Swan': swan,
  'Vocalise': vocalise,
  'Clair de lune': clair,
  'Air on the G String': air,
  'Ave Maria (Schubert)': schubert,
  'Ave Maria (Bach–Gounod)': gounod,
  'Arabesque No. 1': arabesque,
  'Gymnopédie No. 1': gymnopedie,
  'Gymnopédie No. 2': gymnopedie2,
  'Gymnopédie No. 3': gymnopedie3,
  'Moonlight Sonata': moonlight,
  'Nocturne Op. 9 No. 2': chopin,
  'Happy Birthday': birthday, 'Amazing Grace': grace, 'Danny Boy': danny,
  'Ode to Joy': joy, "Brahms' Lullaby": lullaby, 'Greensleeves': greensleeves, 'Largo (New World)': largo,
  'Night Signal': nocturne,
  'Orbital Drift': orbit,
  'Last Transmission': transmission,
};

/** Pieces whose edition has grace notes, turns or trills: the line with them. `songs` has the simplified one. */
const ornamented: Partial<Record<string, string>> = {
  'Air on the G String': airOrnamented, 'Ave Maria (Schubert)': schubertOrnamented, 'Clair de lune': clairOrnamented,
  'Nocturne Op. 9 No. 2': chopinOrnamented,
};
export const hasOrnaments = (name: string) => name in ornamented;
/** Scores whose licence asks for credit wherever the piece is offered. Our versions of them carry the same licence. */
export const credits: Partial<Record<string, string>> = {
  'Moonlight Sonata': 'Score: Stewart Holmes, Mutopia Project, adapted. CC BY-SA 2.5 (creativecommons.org/licenses/by-sa/2.5)',
  'Nocturne Op. 9 No. 2': 'Score: Renato Biolcati Rinaldi, Mutopia Project, adapted. CC BY-SA 3.0 (creativecommons.org/licenses/by-sa/3.0)',
};
/** A piece's melody, with its ornaments where it has them and they are wanted. */
export const melody = (name: keyof typeof songs, ornaments: boolean) => (ornaments && ornamented[name]) || songs[name];

/**
 * Original test pieces written with the guide, not repertoire: Night Signal exercises every expressive
 * marking the guide reads, and the other two are studies in wide slides. The browser guide lists them
 * last, marked as dev material; the headset's guide leaves them out.
 */
export const devSongs: ReadonlySet<string> = new Set(['Night Signal', 'Orbital Drift', 'Last Transmission']);
type Song = keyof typeof songs;
/**
 * The pieces by difficulty on the theremin (range, leaps, speed, ornaments and length), alphabetical within
 * each level. An editorial judgement, not a graded syllabus.
 */
const alphabetical = (names: readonly Song[]) => [...names].sort((a, b) => a.localeCompare(b));
export const levels: readonly (readonly [string, readonly Song[]])[] = ([
  ['Beginner', ['Ode to Joy', 'Happy Birthday', 'Amazing Grace', 'Danny Boy', 'Largo (New World)', "Brahms' Lullaby", 'Greensleeves']],
  ['Intermediate', ['Gymnopédie No. 1', 'Gymnopédie No. 3', 'Gymnopédie No. 2', 'The Swan', 'Air on the G String',
    'Ave Maria (Bach–Gounod)', 'Ave Maria (Schubert)', 'Moonlight Sonata']],
  ['Advanced', ['Vocalise', 'Clair de lune', 'Arabesque No. 1', 'Nocturne Op. 9 No. 2']],
] as const).map(([level, names]) => [level, alphabetical(names)] as const);
/** The pieces offered in the headset, in level order. */
export const appSongs: readonly Song[] = levels.flatMap(([, names]) => names);
/** The browser guide's groups: the levels, then the dev material. */
export const browserLevels: readonly (readonly [string, readonly Song[]])[] = [...levels,
  ['Dev material', alphabetical(Object.keys(songs).filter(name => devSongs.has(name)) as Song[])]];
