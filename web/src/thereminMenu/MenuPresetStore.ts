import {MenuClient, MenuError, listenToMenu} from './headset.ts';
import type {ListKind, MenuReply} from './headset.ts';
import {PresetError, checkName} from '../thereminVoice/presets.ts';
import type {PresetInfo, PresetStore} from '../thereminVoice/presets.ts';

// A list of the menu's space presets (ThereminMenuService) as a PresetStore, for the space editor in the
// headset's panel: the same requests the menu sends, through DevelopmentTheremin, which reads them from
// whichever page the panel shows. The menu has no rename: it is a save under the new name, then a
// delete of the old one.

export class MenuPresetStore implements PresetStore<unknown> {
  readonly where = 'headset' as const;
  private client = new MenuClient();
  private stop: () => void;

  /** Every answer carries the lists, so onList hears of changes made from the menu as well. */
  constructor(private readonly kind: ListKind, onList: (presets: PresetInfo[]) => void) {
    this.stop = listenToMenu(reply => {
      this.client.receive(reply);
      // The melody guide's answers carry empty lists (JsonUtility's placeholder), not the real ones.
      const listed = reply[this.kind];
      if (reply.op !== 'guide' && Array.isArray(listed)) onList(listed);
    });
  }

  close() {
    this.stop();
  }

  private async send(request: Parameters<MenuClient['send']>[0]): Promise<MenuReply> {
    try {
      return await this.client.send({...request, kind: this.kind});
    } catch (failure) {
      throw failure instanceof MenuError ? new PresetError(failure.message) : failure;
    }
  }

  async list() {
    return (await this.send({op: 'list'}))[this.kind];
  }

  async save(name: string, settings: unknown, overwrite: boolean) {
    const problem = checkName(name);
    if (problem) throw new PresetError(problem);
    return (await this.send({op: 'saveSpace', name, overwrite, settings: JSON.stringify(settings)}))[this.kind];
  }

  async rename(from: string, to: string) {
    const problem = checkName(to);
    if (problem) throw new PresetError(problem);
    const settings = await this.load(from);
    // Only a change of case writes over the old file.
    const sameFile = from.toLowerCase() === to.toLowerCase();
    const saved = await this.save(to, settings, sameFile);
    // The mark goes with the name, so a new name needs its own.
    if (!sameFile && saved.find(preset => preset.name === from)?.production) await this.setProduction(to, true);
    return sameFile ? this.list() : this.remove(from);
  }

  async remove(name: string) {
    return (await this.send({op: 'delete', name}))[this.kind];
  }

  async setProduction(name: string, on: boolean) {
    return (await this.send({op: 'production', name, on}))[this.kind];
  }

  async load(name: string) {
    const reply = await this.send({op: 'load', name});
    try {
      return JSON.parse(reply.text || 'null');
    } catch {
      throw new PresetError(`The preset "${name}" is not valid JSON.`);
    }
  }
}
