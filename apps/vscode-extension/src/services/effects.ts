import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  EFFECTS_LEDGER_FILE,
  EFFECTS_RELOAD_FILE,
  LoadedEffect,
  buildEffectsModule,
  readUserCss,
  readUserEffects,
  sha256,
  syncUserEffects,
  woodfishEffectsDir,
} from '@woodfish/effects';
import { EffectManifest, EffectValues } from '@woodfish/theme-core';
import { CONFIG_SECTION } from '../constants/config';
import { getOutputChannel } from '../ui/output';

export const VSCODE_EFFECT_SECTIONS: Readonly<Record<string, string>> = Object.freeze({
  'caret-trail': 'caretTrail',
  'typing-particles': 'typingParticles',
});

const MODULE_FILE = 'effects.mjs';
const VERSION_FILE = 'effects.json';

export const effectsPayloadDir = (globalStoragePath: string): string =>
  path.join(globalStoragePath, 'effects');

export function vscodeEffectValues(
  effect: { id: string; manifest: EffectManifest; values: EffectValues | null },
  get: (key: string) => unknown
): unknown {
  const section = VSCODE_EFFECT_SECTIONS[effect.id];
  if (!section) return effect.values ?? {};
  const values: Record<string, unknown> = { enabled: get(`${section}.enabled`) };
  for (const key of Object.keys(effect.manifest.params)) values[key] = get(`${section}.${key}`);
  return values;
}

export function writeEffectsPayload(dir: string, module: string, reloads: number): boolean {
  const version = `${JSON.stringify({ hash: sha256(module).slice(0, 16), reload: reloads })}\n`;
  const versionFile = path.join(dir, VERSION_FILE);
  try {
    if (fs.readFileSync(versionFile, 'utf8') === version) return false;
  } catch {
    // First write.
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, content] of [
    [path.join(dir, MODULE_FILE), module],
    [versionFile, version],
  ]) {
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, content);
    fs.renameSync(temp, file);
  }
  return true;
}

export interface EffectsReport {
  dir: string;
  loaded: number;
  failed: Array<{ id: string; error: string }>;
}

export class EffectsService implements vscode.Disposable {
  public readonly effectsDir = woodfishEffectsDir();
  private readonly payloadDir: string;
  private reloads = 0;
  private watcher: fs.FSWatcher | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingReload = false;

  public constructor(context: vscode.ExtensionContext) {
    this.payloadDir = effectsPayloadDir(context.globalStorageUri.fsPath);
  }

  public start(context: vscode.ExtensionContext): void {
    this.sync();
    this.write();
    this.watch();
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(CONFIG_SECTION)) this.schedule(false);
      }),
      this
    );
  }

  public reload(): EffectsReport {
    this.sync();
    this.reloads += 1;
    return this.write();
  }

  private sync(): void {
    try {
      const r = syncUserEffects(this.effectsDir);
      const out = getOutputChannel();
      if (r.created.length + r.updated.length) {
        out.appendLine(
          `Effects folder ${this.effectsDir}: ${r.created.length} created, ${r.updated.length} updated`
        );
      }
      if (r.kept.length) out.appendLine(`Effects kept (edited by the user): ${r.kept.join(', ')}`);
      if (r.removed.length) {
        out.appendLine(`这些效果已不再随包提供，你没改过，已删除：${r.removed.join('、')}`);
      }
      if (r.retiredKept.length) {
        out.appendLine(`这些效果已不再随包提供，你改过所以留着：${r.retiredKept.join('、')}`);
      }
    } catch (error) {
      getOutputChannel().appendLine(`Effects sync failed: ${(error as Error).message}`);
    }
  }

  private write(): EffectsReport {
    let effects: LoadedEffect[] = [];
    try {
      effects = readUserEffects(this.effectsDir).filter(
        (e) => !e.manifest || e.manifest.hosts.includes('vscode')
      );
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      const module = buildEffectsModule(
        effects,
        'vscode',
        (e) => vscodeEffectValues(e, (k) => config.get(k)),
        readUserCss(this.effectsDir)
      );
      writeEffectsPayload(this.payloadDir, module, this.reloads);
    } catch (error) {
      getOutputChannel().appendLine(`Effects payload failed: ${(error as Error).message}`);
    }
    const failed = effects.filter((e) => e.error).map((e) => ({ id: e.id, error: e.error ?? '' }));
    for (const { id, error } of failed) {
      getOutputChannel().appendLine(`Effect ${id} cannot load: ${error}`);
    }
    return { dir: this.effectsDir, loaded: effects.length - failed.length, failed };
  }

  private watch(): void {
    try {
      fs.mkdirSync(this.effectsDir, { recursive: true });
      this.watcher = fs.watch(this.effectsDir, { recursive: true }, (_e, file) => {
        const name = file ? path.basename(String(file)) : '';
        if (name === EFFECTS_LEDGER_FILE || name.endsWith('.tmp')) return;
        this.schedule(name === EFFECTS_RELOAD_FILE);
      });
      this.watcher.on('error', () => undefined);
    } catch (error) {
      getOutputChannel().appendLine(`Effects folder watch failed: ${(error as Error).message}`);
    }
  }

  private schedule(reload: boolean): void {
    this.pendingReload ||= reload;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.pendingReload) {
        this.reloads += 1;
        this.pendingReload = false;
      }
      this.write();
    }, 250);
  }

  public dispose(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.timer) clearTimeout(this.timer);
  }
}
