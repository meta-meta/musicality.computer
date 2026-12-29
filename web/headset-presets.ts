import {execFile} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {IncomingMessage, ServerResponse} from 'node:http';
import type {Plugin} from 'vite';

// The theremin's presets live on the headset, one JSON file each in the development theremin's
// ThereminPresets folder (MusicalityVR's ThereminPresetLibrary), and the default spaces likewise in
// AcousticsPresets (?folder=space). This development-only API lets the voice and space editors in a
// desktop browser list, read, save, rename and delete those same files over adb,
// with the library's rules: the file name is the preset's name, names differ in more than case,
// and a save never leaves half a file. It answers requests from this computer only, since the dev
// server listens on every interface.
//
//   GET    /api/headset-presets               {presets: [{name, modifiedUtc}]}
//   GET    /api/headset-presets/<name>        the preset's JSON, as stored
//   PUT    /api/headset-presets/<name>        body: the preset; ?overwrite=1 to replace   → list
//   POST   /api/headset-presets/<name>/rename body: {to}                                 → list
//   POST   /api/headset-presets/<name>/production body: {on}                             → list
//   DELETE /api/headset-presets/<name>                                                   → list
//
// The names marked for the production build are in the folder's .production, one to a line, as the library keeps them.
//
// Errors are {error} with 4xx, or 503 when no headset answers.

const PACKAGE = 'city.cyberfunk.theremin.devtheremin';
const FOLDERS: Record<string, string> = {voice: 'ThereminPresets', space: 'AcousticsPresets'};
const directory = (folder: string) => `/sdcard/Android/data/${PACKAGE}/files/${FOLDERS[folder]}`;
const PREFIX = '/api/headset-presets';
const MAX_NAME_LENGTH = 48;
const PRODUCTION = '.production';
// Between the files and the production list in one shell answer; not a line either can hold.
const MARKED = '|production|';

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Null if usable, else why not. ThereminPresetLibrary.CheckName. */
function checkName(name: string): string | null {
  if (!name.trim()) return 'A preset needs a name.';
  if (name !== name.trim()) return 'A name cannot start or end with a space.';
  if (name.length > MAX_NAME_LENGTH) return `A name can be at most ${MAX_NAME_LENGTH} characters.`;
  if (!name.replace(/\./g, '')) return 'A name needs a letter or digit.';
  const bad = [...name].find(c => !/[A-Za-z0-9 \-_.()]/.test(c));
  return bad ? `"${bad}" cannot be used in a name.` : null;
}

function requireName(name: string) {
  const problem = checkName(name);
  if (problem) throw new HttpError(400, problem);
}

// Names hold only letters, digits, space and - _ . ( ), so single quotes are enough on the device.
const remote = (dir: string, name: string) => `'${dir}/${name}.json'`;

function adb(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile('adb', args, {maxBuffer: 16 * 1024 * 1024, timeout: 15000, windowsHide: true}, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const message = `${stderr || error.message}`.trim();
      if (/no devices|device offline|device unauthorized|not found|ENOENT/i.test(message) && !/No such file/.test(message))
        return reject(new HttpError(503, /ENOENT/.test(message)
          ? 'adb is not installed or not on the PATH.'
          : `No headset answered over adb (${message.split('\n').pop()}).`));
      if (/more than one device/i.test(message))
        return reject(new HttpError(503, 'More than one device is connected over adb; set ANDROID_SERIAL before starting the dev server.'));
      reject(new HttpError(500, message));
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

const shell = (command: string) => adb(['shell', command]);

type PresetInfo = {name: string; modifiedUtc: string; production: boolean};

async function list(dir: string): Promise<PresetInfo[]> {
  // A missing folder (the theremin has saved nothing yet) is an empty list.
  const out = await shell(`cd '${dir}' 2>/dev/null || exit 0; for f in *.json; do [ -f "$f" ] && stat -c '%Y|%n' "$f"; done; echo '${MARKED}'; cat ${PRODUCTION} 2>/dev/null; true`);
  const lines = out.split(/\r?\n/);
  const end = lines.indexOf(MARKED);
  const marked = new Set((end < 0 ? [] : lines.slice(end + 1)).map(name => name.toLowerCase()));
  return (end < 0 ? lines : lines.slice(0, end)).flatMap(line => {
    const bar = line.indexOf('|');
    if (bar < 0) return [];
    const name = line.slice(bar + 1).replace(/\.json$/, '');
    if (checkName(name)) return []; // Not one of the library's, as in ThereminPresetLibrary.List.
    return [{name, modifiedUtc: new Date(Number(line.slice(0, bar)) * 1000).toISOString(), production: marked.has(name.toLowerCase())}];
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, {sensitivity: 'base'}));
}

async function writeProduction(dir: string, names: string[]) {
  names.forEach(requireName); // So quoting them is enough.
  await shell(`printf '%s\\n' ${names.length ? names.map(name => `'${name}'`).join(' ') : "''"} > '${dir}/${PRODUCTION}'`);
}

async function setProduction(dir: string, name: string, on: boolean) {
  requireName(name);
  const presets = await list(dir);
  if (!presets.some(preset => preset.name === name)) throw new HttpError(404, `There is no preset "${name}".`);
  await writeProduction(dir, presets.filter(preset => preset.name === name ? on : preset.production).map(preset => preset.name));
}

async function findIgnoringCase(dir: string, name: string) {
  return (await list(dir)).find(preset => preset.name.toLowerCase() === name.toLowerCase())?.name;
}

async function read(dir: string, name: string) {
  requireName(name);
  if (!(await list(dir)).some(preset => preset.name === name)) throw new HttpError(404, `There is no preset "${name}".`);
  return adb(['exec-out', `cat ${remote(dir, name)}`]);
}

async function write(dir: string, name: string, json: string, overwrite: boolean) {
  requireName(name);
  try {
    JSON.parse(json);
  } catch {
    throw new HttpError(400, 'The preset is not valid JSON.');
  }
  const existing = await findIgnoringCase(dir, name);
  if (existing && !overwrite) throw new HttpError(409, `A preset named "${existing}" already exists.`);
  const folder = mkdtempSync(path.join(tmpdir(), 'headset-preset-'));
  try {
    const local = path.join(folder, 'preset.json');
    writeFileSync(local, json, 'utf8');
    await shell(`mkdir -p '${dir}'`);
    // Through a temporary file, as the library writes, so a failed push never leaves half a preset.
    await adb(['push', local, `${dir}/${name}.json.tmp`]);
    const removeOther = existing && existing !== name ? `rm -f ${remote(dir, existing)} && ` : '';
    await shell(`${removeOther}mv -f '${dir}/${name}.json.tmp' ${remote(dir, name)}`);
  } finally {
    rmSync(folder, {recursive: true, force: true});
  }
}

async function rename(dir: string, from: string, to: string) {
  requireName(from);
  requireName(to);
  const presets = await list(dir);
  if (!presets.some(preset => preset.name === from)) throw new HttpError(404, `There is no preset "${from}".`);
  if (from === to) return;
  const existing = presets.find(preset => preset.name.toLowerCase() === to.toLowerCase())?.name;
  if (existing && existing.toLowerCase() !== from.toLowerCase()) throw new HttpError(409, `A preset named "${existing}" already exists.`);
  await shell(`mv ${remote(dir, from)} '${dir}/${from}.json.renaming' && mv '${dir}/${from}.json.renaming' ${remote(dir, to)}`);
  if (presets.some(preset => preset.name === from && preset.production))
    await writeProduction(dir, presets.filter(preset => preset.production).map(preset => preset.name === from ? to : preset.name));
}

async function remove(dir: string, name: string) {
  requireName(name);
  const presets = await list(dir);
  const found = presets.find(preset => preset.name === name);
  if (!found) throw new HttpError(404, `There is no preset "${name}".`);
  await shell(`rm ${remote(dir, name)}`);
  if (found.production) await writeProduction(dir, presets.filter(preset => preset.production && preset !== found).map(preset => preset.name));
}

function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      text += chunk;
      if (text.length > 1024 * 1024) reject(new HttpError(413, 'The preset is too large.'));
    });
    req.on('end', () => resolve(text));
    req.on('error', reject);
  });
}

const isLoopback = (address = '') => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';

function send(res: ServerResponse, status: number, value: unknown, raw = false) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(raw ? String(value) : JSON.stringify(value));
}

// One adb conversation at a time, so a rename never overlaps the list it checked.
let queue: Promise<unknown> = Promise.resolve();
const serially = <T>(work: () => Promise<T>) => {
  const result = queue.then(work, work);
  queue = result.catch(() => undefined);
  return result;
};

export function headsetPresets(): Plugin {
  return {
    name: 'headset-presets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname !== PREFIX && !url.pathname.startsWith(PREFIX + '/')) return next();
        if (!isLoopback(req.socket.remoteAddress)) return send(res, 403, {error: 'Headset presets are served to this computer only.'});
        try {
          const parts = url.pathname.slice(PREFIX.length).split('/').filter(Boolean).map(decodeURIComponent);
          const [name, action] = parts;
          const folder = url.searchParams.get('folder') ?? 'voice';
          if (!FOLDERS[folder]) throw new HttpError(400, `No preset folder "${folder}".`);
          const dir = directory(folder);
          if (!name && req.method === 'GET') return send(res, 200, {presets: await serially(() => list(dir))});
          if (name && !action && req.method === 'GET') return send(res, 200, await serially(() => read(dir, name)), true);
          if (name && !action && req.method === 'PUT') {
            const json = await body(req);
            await serially(() => write(dir, name, json, url.searchParams.get('overwrite') === '1'));
          } else if (name && action === 'rename' && req.method === 'POST') {
            const {to} = JSON.parse(await body(req) || '{}') as {to?: unknown};
            if (typeof to !== 'string') throw new HttpError(400, 'A rename needs {to}.');
            await serially(() => rename(dir, name, to));
          } else if (name && action === 'production' && req.method === 'POST') {
            const {on} = JSON.parse(await body(req) || '{}') as {on?: unknown};
            if (typeof on !== 'boolean') throw new HttpError(400, 'A mark needs {on}.');
            await serially(() => setProduction(dir, name, on));
          } else if (name && !action && req.method === 'DELETE') {
            await serially(() => remove(dir, name));
          } else {
            throw new HttpError(404, 'No such headset preset request.');
          }
          send(res, 200, {presets: await serially(() => list(dir))});
        } catch (error) {
          send(res, error instanceof HttpError ? error.status : 500, {error: error instanceof Error ? error.message : String(error)});
        }
      });
    },
  };
}
