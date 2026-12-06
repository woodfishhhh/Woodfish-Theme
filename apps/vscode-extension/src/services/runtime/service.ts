import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  readCurrentColorTheme,
  readFeatureFlags,
  readRuntimeSettings,
  setOverlayEnabled,
} from '../../config/featureFlags';
import { FeatureFlags, RuntimeStatusSnapshot, ThemeRuntimeSettings } from '../../types/features';
import { showErrorMessage, showReloadPrompt, showRestartPrompt } from '../../ui/notifications';
import { getOutputChannel } from '../../ui/output';
import { hostName } from '../../ui/hostApp';
import { withProgressNotification } from '../../ui/progress';
import { readRuntimeAssets } from './assets';
import { writeValidatedFileAtomic } from './atomicFile';
import { syncWorkbenchChecksum } from './checksums';
import {
  BACKUP_SUFFIX,
  BOOTSTRAP_FILE_HEADER,
  BOOTSTRAP_FILE_NAME,
  cleanInstallation,
  getBootstrapFilePath,
  isValidWorkbenchDocument,
  stripWoodfishPayloads,
} from './cleanup';
import { canTakeOwnership, describeWriteFailure, OwnershipError } from './errors';
import { resolveBackgroundFile, toWorkbenchFileUrl } from './background';
import { isNativeWindowActive } from './glass';
import { recordInstallation } from './installManifest';
import { locateWorkbench, WorkbenchLocation } from './locator';
import {
  installNativeWindow,
  isNativeWindowComplete,
  isNativeWindowInstalled,
  uninstallNativeWindow,
} from './nativeWindow';
import { buildRuntimePayload, RuntimePayload } from './payloadBuilder';
import { effectsPayloadDir } from '../effects';
import { deriveRuntimeStatus } from './status';
import {
  clearRuntimeInstallState,
  readLastSelectedThemeLabel,
  readRuntimeInstallState,
  RuntimeInstallState,
  writeLastSelectedThemeLabel,
  writeRuntimeInstallState,
} from './state';
import { isWoodfishTheme } from './themeRegistry';
import { hasWoodfishPayload, injectWorkbenchPayload } from './workbenchPatcher';

const PAYLOAD_SCHEMA_VERSION = 5;
const sha256 = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
const buildBootstrapContent = (bootstrap: string): string =>
  `${BOOTSTRAP_FILE_HEADER}\n${bootstrap}\n`;
const hashPayload = (p: RuntimePayload): string =>
  sha256(`schema:${PAYLOAD_SCHEMA_VERSION}\0${p.css}\0${p.bootstrap}`);

function buildPayloadDocument(payload: RuntimePayload, payloadHash: string): string {
  const parts = [
    `<style data-woodfish-theme="runtime" data-woodfish-hash="${payloadHash}">`,
    payload.css,
    '</style>',
  ];
  if (payload.bootstrap.length > 0) {
    parts.push(
      `<script defer src="./${BOOTSTRAP_FILE_NAME}?v=${payloadHash}" data-woodfish-theme="bootstrap" data-woodfish-schema="${PAYLOAD_SCHEMA_VERSION}"></script>`
    );
  }
  return parts.join('\n');
}

function resolveBackupPath(workbenchPath: string, state: RuntimeInstallState): string {
  const fallback = `${workbenchPath}${BACKUP_SUFFIX}`;
  if (
    !state.backupPath ||
    (state.workbenchPath && state.workbenchPath !== workbenchPath) ||
    path.dirname(path.normalize(state.backupPath)) !== path.dirname(path.normalize(fallback))
  ) {
    return fallback;
  }
  return state.backupPath;
}

type SyncOptions = { showPrompt?: boolean; restoreBackup?: boolean };

export function shouldInstallRuntime(s: ThemeRuntimeSettings): boolean {
  return (
    s.overlay.enabled &&
    (s.syntaxGradient.enabled ||
      s.glow.enabled ||
      s.cursor.enabled ||
      s.glass.enabled ||
      s.squircleCorners.enabled ||
      s.background.enabled ||
      s.effects.enabled)
  );
}

const mergeSyncOptions = (cur: SyncOptions | null, inc: SyncOptions): SyncOptions =>
  cur
    ? {
        showPrompt: cur.showPrompt !== false || inc.showPrompt !== false,
        restoreBackup: cur.restoreBackup === true || inc.restoreBackup === true,
      }
    : { ...inc };

export class IntegratedThemeService {
  private activeSync: Promise<void> | null = null;
  private queuedSyncOptions: SyncOptions | null = null;
  private fileLock: Promise<void> = Promise.resolve();
  private runningTasks = 0;
  private waitingTasks = 0;
  private checksumUpdated = false;

  constructor(private readonly context: vscode.ExtensionContext) {}

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const start = (): Promise<T> => {
      this.runningTasks += 1;
      return task().finally(() => {
        this.runningTasks -= 1;
      });
    };
    const run =
      this.runningTasks === 0 && this.waitingTasks === 0
        ? start()
        : ((this.waitingTasks += 1),
          this.fileLock.then(() => {
            this.waitingTasks -= 1;
            return start();
          }));
    this.fileLock = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  public registerLifecycle(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          e.affectsConfiguration('woodfishTheme') ||
          e.affectsConfiguration('workbench.colorTheme') ||
          e.affectsConfiguration('workbench.colorCustomizations')
        ) {
          void this.syncWithCurrentSettings({ showPrompt: true }).catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            getOutputChannel().appendLine(`Background runtime sync failed: ${msg}`);
            showErrorMessage(`自动同步失败: ${msg}`, err);
          });
        }
      })
    );
  }

  public getLocation(): WorkbenchLocation | null {
    return locateWorkbench(vscode.env?.appRoot);
  }

  public getRuntimeStatus(
    features: FeatureFlags = readFeatureFlags(),
    currentHtml: string | null = this.readWorkbenchHtml()
  ): RuntimeStatusSnapshot {
    return deriveRuntimeStatus({
      activeTheme: readCurrentColorTheme(),
      hasPayload: currentHtml ? hasWoodfishPayload(currentHtml) : false,
      features,
      overlayEnabled: readRuntimeSettings().overlay.enabled,
    });
  }

  public async initializeOnStartup(): Promise<void> {
    const location = this.getLocation();
    const currentHtml = this.readWorkbenchHtml(location);
    const settings = readRuntimeSettings();
    if (!shouldInstallRuntime(settings)) {
      if (
        (currentHtml !== null && hasWoodfishPayload(currentHtml)) ||
        (location !== null &&
          (this.hasManagedBootstrapFile(location.workbenchPath) ||
            isNativeWindowInstalled(location.appRoot)))
      ) {
        await this.exclusive(() => this.removePayload({ showPrompt: false }));
      }
      return;
    }
    if (!this.hasExpectedPayload(currentHtml, location, settings)) {
      await this.syncWithCurrentSettings({ showPrompt: true });
    }
  }

  public async enableTheme(): Promise<void> {
    await withProgressNotification('正在启用 Woodfish 通用叠层...', async () => {
      await setOverlayEnabled(true);
      await this.syncWithCurrentSettings({ showPrompt: true });
    });
  }

  public async disableTheme(): Promise<void> {
    await withProgressNotification('正在关闭 Woodfish 通用叠层...', async () => {
      await setOverlayEnabled(false);
      await this.exclusive(() => this.removePayload({ showPrompt: true }));
    });
  }

  public async repairWorkbench(): Promise<void> {
    await withProgressNotification('正在修复 Woodfish workbench 注入...', async () => {
      await this.syncWithCurrentSettings({ showPrompt: true, restoreBackup: true });
    });
  }

  public async completeUninstall(): Promise<void> {
    let nativeRemoved = false;
    await withProgressNotification('正在彻底移除 Woodfish 通用叠层...', async () => {
      await setOverlayEnabled(false);
      await this.exclusive(async () => {
        await this.removePayload({ showPrompt: false, restoreBackup: true });
        const location = this.getLocation();
        if (location) {
          const report = cleanInstallation(location.appRoot);
          nativeRemoved = report.nativeWindowRemoved;
          for (const err of report.errors) getOutputChannel().appendLine(`Cleanup warning: ${err}`);
        }
        await clearRuntimeInstallState(this.context);
      });
    });
    if (nativeRemoved) {
      await showRestartPrompt(
        `Woodfish 已彻底清理，系统级窗口材质需要完全退出 ${hostName()} 后生效。`
      );
    } else {
      await showReloadPrompt(`Woodfish 运行时注入已清理，请重新加载 ${hostName()}。`, {
        checksumUpdated: this.checksumUpdated,
      });
    }
  }

  public syncWithCurrentSettings(options: SyncOptions = {}): Promise<void> {
    this.queuedSyncOptions = mergeSyncOptions(this.queuedSyncOptions, options);
    if (!this.activeSync) {
      this.activeSync = this.exclusive(async () => {
        while (this.queuedSyncOptions) {
          const next = this.queuedSyncOptions;
          this.queuedSyncOptions = null;
          await this.performSync(next);
        }
      }).finally(() => {
        this.activeSync = this.queuedSyncOptions = null;
      });
    }
    return this.activeSync;
  }

  private async performSync(options: SyncOptions): Promise<void> {
    try {
      const settings = readRuntimeSettings();
      if (!shouldInstallRuntime(settings)) {
        await this.removePayload({ ...options, showPrompt: false });
        return;
      }
      const activeTheme = readCurrentColorTheme();
      if (
        isWoodfishTheme(activeTheme) &&
        readLastSelectedThemeLabel(this.context) !== activeTheme
      ) {
        await writeLastSelectedThemeLabel(this.context, activeTheme);
      }
      await this.applyPayload(options);
    } catch (error) {
      this.queuedSyncOptions = null;
      throw error;
    }
  }

  private buildPayload(settings: ThemeRuntimeSettings): RuntimePayload {
    const bgFile = settings.background.enabled
      ? resolveBackgroundFile(settings.background, {
          extensionPath: this.context.extensionPath,
          storagePath: this.context.globalStorageUri.fsPath,
        })
      : null;
    const storage = (this.context as Partial<vscode.ExtensionContext>).globalStorageUri;
    return buildRuntimePayload(settings, {
      ...readRuntimeAssets(this.context, readCurrentColorTheme()),
      backgroundImage: bgFile ? toWorkbenchFileUrl(bgFile) : null,
      effectsUrl: storage ? `${toWorkbenchFileUrl(effectsPayloadDir(storage.fsPath))}/` : null,
    });
  }

  private hasExpectedPayload(
    currentHtml: string | null,
    location: WorkbenchLocation | null,
    settings: ThemeRuntimeSettings
  ): boolean {
    if (!currentHtml || !location || !hasWoodfishPayload(currentHtml)) return false;
    const nativeWanted = isNativeWindowActive(settings.glass);
    const nativeOnDisk = nativeWanted
      ? isNativeWindowComplete(location.appRoot)
      : isNativeWindowInstalled(location.appRoot);
    if (nativeWanted !== nativeOnDisk) return false;
    const payload = this.buildPayload(settings);
    return (
      currentHtml.includes(buildPayloadDocument(payload, hashPayload(payload))) &&
      this.hasExpectedBootstrapFile(location.workbenchPath, payload.bootstrap)
    );
  }

  private readWorkbenchHtml(
    location: WorkbenchLocation | null = this.getLocation()
  ): string | null {
    return location && fs.existsSync(location.workbenchPath)
      ? fs.readFileSync(location.workbenchPath, 'utf-8')
      : null;
  }

  private wrapWriteFailure(error: unknown, targetPath: string): Error {
    const ctx = { platform: process.platform, targetPath, appName: vscode.env?.appName };
    const msg = describeWriteFailure(error, ctx);
    const appRoot = this.getLocation()?.appRoot;
    return appRoot && canTakeOwnership(error, ctx)
      ? new OwnershipError(msg, appRoot)
      : new Error(msg);
  }

  private syncChecksum(location: WorkbenchLocation, settings: ThemeRuntimeSettings): void {
    if (!settings.runtime.fixChecksums) return;
    try {
      if (
        syncWorkbenchChecksum(location.appRoot, location.relativePath, location.workbenchPath) ===
        'updated'
      ) {
        this.checksumUpdated = true;
        getOutputChannel().appendLine('Updated product.json checksum for the patched workbench');
      }
    } catch (error) {
      getOutputChannel().appendLine(
        `Checksum sync skipped: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  private syncNativeWindow(location: WorkbenchLocation, settings: ThemeRuntimeSettings): boolean {
    try {
      return isNativeWindowActive(settings.glass)
        ? installNativeWindow(
            location.appRoot,
            readRuntimeAssets(this.context, readCurrentColorTheme()).nativeWindowHook,
            settings.glass.nativeWindow
          ).requiresRestart
        : uninstallNativeWindow(location.appRoot).requiresRestart;
    } catch (error) {
      throw this.wrapWriteFailure(error, path.join(location.appRoot, 'out', 'main.js'));
    }
  }

  private async applyPayload(options: SyncOptions): Promise<void> {
    const location = this.getLocation();
    if (!location || !fs.existsSync(location.workbenchPath)) {
      throw new Error(
        `未找到 ${hostName()} 的 workbench.html。请确认使用的是桌面版（网页版和 Remote 服务器端不支持注入），然后运行“修复 Woodfish 注入”。`
      );
    }
    const settings = readRuntimeSettings();
    if (!shouldInstallRuntime(settings)) return this.removePayload(options);
    let summary: { workbench: boolean; restart: boolean };
    try {
      summary = await this.writeWorkbenchPayload(location, settings, options);
    } catch (error) {
      throw this.wrapWriteFailure(error, location.workbenchPath);
    }
    summary.restart = this.syncNativeWindow(location, settings) || summary.restart;
    this.syncChecksum(location, settings);
    recordInstallation(this.context.extensionPath, location.appRoot);
    if (options.showPrompt === false) return;
    if (summary.restart) {
      await showRestartPrompt(
        `Woodfish 系统级窗口材质已更新，需要完全退出 ${hostName()} 再重新打开才会生效。`
      );
    } else if (summary.workbench) {
      await showReloadPrompt(`Woodfish 通用叠层已更新，请重新加载 ${hostName()}。`, {
        checksumUpdated: this.checksumUpdated,
      });
    }
  }

  private async writeWorkbenchPayload(
    location: WorkbenchLocation,
    settings: ThemeRuntimeSettings,
    options: SyncOptions
  ): Promise<{ workbench: boolean; restart: boolean }> {
    const { workbenchPath } = location;
    const currentHtml = fs.readFileSync(workbenchPath, 'utf-8');
    const payload = this.buildPayload(settings);
    const payloadHash = hashPayload(payload);
    const payloadDoc = buildPayloadDocument(payload, payloadHash);
    let bootstrapChanged = payload.bootstrap.length
      ? this.writeBootstrapFile(workbenchPath, payload.bootstrap)
      : false;
    const state = readRuntimeInstallState(this.context);
    const backupPath = resolveBackupPath(workbenchPath, state);
    const currentBaseline = stripWoodfishPayloads(currentHtml);
    let backup = this.readValidBackup(workbenchPath, state);
    if (!backup) {
      writeValidatedFileAtomic(backupPath, currentBaseline, isValidWorkbenchDocument);
      backup = { html: currentBaseline, path: backupPath };
    }
    const nextHtml = injectWorkbenchPayload(
      options.restoreBackup === true ? backup.html : currentBaseline,
      payloadDoc
    );
    const changed = nextHtml !== currentHtml;
    const backupHash = sha256(backup.html);
    if (changed) {
      writeValidatedFileAtomic(
        workbenchPath,
        nextHtml,
        (c) => isValidWorkbenchDocument(c) && hasWoodfishPayload(c) && c.includes(payloadDoc)
      );
      getOutputChannel().appendLine(`Applied integrated runtime to ${workbenchPath}`);
    }
    if (!payload.bootstrap.length) {
      bootstrapChanged = this.removeBootstrapFile(workbenchPath) || bootstrapChanged;
    }
    await writeRuntimeInstallState(this.context, {
      ...state,
      stateVersion: 2,
      workbenchPath,
      backupPath: backup.path,
      backupHash,
      backupWorkbenchPath: workbenchPath,
      backupVscodeVersion: vscode.version,
      backupCreatedAt:
        state.backupHash === backupHash && state.backupCreatedAt
          ? state.backupCreatedAt
          : new Date().toISOString(),
      payloadHash,
      bootstrapPath: payload.bootstrap.length ? getBootstrapFilePath(workbenchPath) : undefined,
      bootstrapHash: payload.bootstrap.length
        ? sha256(buildBootstrapContent(payload.bootstrap))
        : undefined,
      vscodeVersion: vscode.version,
      legacyPayloads: undefined,
    });
    return { workbench: changed || bootstrapChanged, restart: false };
  }

  private async removePayload(options: SyncOptions): Promise<void> {
    const location = this.getLocation();
    if (!location || !fs.existsSync(location.workbenchPath)) return;
    const { workbenchPath } = location;
    const settings = readRuntimeSettings();
    let htmlChanged = false;
    let bootstrapChanged = false;
    try {
      const currentHtml = fs.readFileSync(workbenchPath, 'utf-8');
      const state = readRuntimeInstallState(this.context);
      const backup =
        options.restoreBackup === true ? this.readValidBackup(workbenchPath, state) : null;
      const nextHtml = stripWoodfishPayloads(backup?.html ?? currentHtml);
      htmlChanged = nextHtml !== currentHtml;
      if (htmlChanged) {
        writeValidatedFileAtomic(workbenchPath, nextHtml, isValidWorkbenchDocument);
        getOutputChannel().appendLine(`Removed integrated runtime from ${workbenchPath}`);
      }
      bootstrapChanged = this.removeBootstrapFile(workbenchPath);
      if (htmlChanged || bootstrapChanged) {
        await writeRuntimeInstallState(this.context, {
          ...state,
          payloadHash: undefined,
          bootstrapPath: undefined,
          bootstrapHash: undefined,
        });
      }
    } catch (error) {
      throw this.wrapWriteFailure(error, workbenchPath);
    }
    let restart = false;
    try {
      restart = uninstallNativeWindow(location.appRoot).requiresRestart;
    } catch (error) {
      throw this.wrapWriteFailure(error, path.join(location.appRoot, 'out', 'main.js'));
    }
    if (htmlChanged || restart) this.syncChecksum(location, settings);
    if (options.showPrompt === false) return;
    if (restart) {
      await showRestartPrompt(
        `Woodfish 已移除系统级窗口材质，需要完全退出 ${hostName()} 再重新打开。`
      );
    } else if (htmlChanged || bootstrapChanged) {
      await showReloadPrompt(`Woodfish 通用叠层已移除，请重新加载 ${hostName()}。`, {
        checksumUpdated: this.checksumUpdated,
      });
    }
  }

  private hasExpectedBootstrapFile(workbenchPath: string, bootstrap: string): boolean {
    const p = getBootstrapFilePath(workbenchPath);
    if (!fs.existsSync(p)) return bootstrap.length === 0;
    const cur = fs.readFileSync(p, 'utf-8');
    return bootstrap.length === 0
      ? !cur.startsWith(BOOTSTRAP_FILE_HEADER)
      : cur === buildBootstrapContent(bootstrap);
  }

  private hasManagedBootstrapFile(workbenchPath: string): boolean {
    const p = getBootstrapFilePath(workbenchPath);
    return fs.existsSync(p) && fs.readFileSync(p, 'utf-8').startsWith(BOOTSTRAP_FILE_HEADER);
  }

  private writeBootstrapFile(workbenchPath: string, bootstrap: string): boolean {
    const p = getBootstrapFilePath(workbenchPath);
    const next = buildBootstrapContent(bootstrap);
    if (fs.existsSync(p)) {
      const cur = fs.readFileSync(p, 'utf-8');
      if (cur === next) return false;
      if (!cur.startsWith(BOOTSTRAP_FILE_HEADER)) {
        throw new Error(`Woodfish refused to replace an unmanaged file: ${p}`);
      }
    }
    writeValidatedFileAtomic(p, next, (c) => c === next && c.startsWith(BOOTSTRAP_FILE_HEADER));
    getOutputChannel().appendLine(`Applied overlay bootstrap to ${p}`);
    return true;
  }

  private removeBootstrapFile(workbenchPath: string): boolean {
    if (!this.hasManagedBootstrapFile(workbenchPath)) return false;
    const p = getBootstrapFilePath(workbenchPath);
    fs.unlinkSync(p);
    getOutputChannel().appendLine(`Removed overlay bootstrap from ${p}`);
    return true;
  }

  private readValidBackup(
    workbenchPath: string,
    state: RuntimeInstallState
  ): { html: string; path: string } | null {
    const backupPath = resolveBackupPath(workbenchPath, state);
    if (
      state.stateVersion !== 2 ||
      state.backupPath !== backupPath ||
      state.backupWorkbenchPath !== workbenchPath ||
      state.backupVscodeVersion !== vscode.version ||
      !state.backupHash ||
      !fs.existsSync(backupPath)
    ) {
      return null;
    }
    try {
      const html = fs.readFileSync(backupPath, 'utf-8');
      return isValidWorkbenchDocument(html) && sha256(html) === state.backupHash
        ? { html, path: backupPath }
        : null;
    } catch {
      return null;
    }
  }
}
