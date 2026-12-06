import * as vscode from 'vscode';
import { FeatureKey, readCurrentColorTheme, readRuntimeSettings } from '../config/featureFlags';
import { COMMANDS } from '../constants/commands';
import { CONFIG_SECTION, GLASS_SETTING_KEYS } from '../constants/config';
import { buildDiagnosticsReport } from '../services/runtime/diagnostics';
import { hostName } from '../ui/hostApp';
import { showInfoMessage } from '../ui/notifications';
import { getRecentLogLines } from '../ui/output';
import { registerAutoConfigureRainbowCursorCommand } from './autoConfigureRainbowCursor';
import { registerCodexCommands } from './codex';
import { registerCompleteUninstallCommand } from './completeUninstall';
import { registerDisableThemeCommand } from './disableTheme';
import { registerEnableThemeCommand } from './enableTheme';
import { registerPresetCommands } from './presets';
import { runSafely } from './runSafely';
import { registerSetBackgroundImageCommand } from './setBackgroundImage';
import { registerShowFeatureMenuCommand } from './showFeatureMenu';
import { CommandDeps } from './types';

function toggleCommand(
  commandId: string,
  label: string,
  feature: FeatureKey,
  deps: CommandDeps
): vscode.Disposable {
  return vscode.commands.registerCommand(commandId, () =>
    runSafely(label, async () => {
      await deps.featureState.toggle(feature);
      await deps.runtimeService.syncWithCurrentSettings({ showPrompt: true });
      deps.featureState.refreshFromConfig();
    })
  );
}

export function registerCommands(context: vscode.ExtensionContext, deps: CommandDeps): void {
  const toggles: Array<[string, string, FeatureKey]> = [
    [COMMANDS.toggleSyntaxGradient, '切换彩色字体', 'syntaxGradient'],
    [COMMANDS.toggleGlow, '切换发光效果', 'glow'],
    [COMMANDS.toggleRainbowCursor, '切换彩色光标', 'cursor'],
    [COMMANDS.toggleGlass, '切换毛玻璃', 'glass'],
  ];

  context.subscriptions.push(
    registerEnableThemeCommand(deps),
    registerDisableThemeCommand(deps),
    ...toggles.map(([id, label, key]) => toggleCommand(id, label, key, deps)),
    registerAutoConfigureRainbowCursorCommand(deps),
    registerShowFeatureMenuCommand(deps),
    vscode.commands.registerCommand(COMMANDS.repairWorkbench, () =>
      runSafely('修复注入', async () => {
        await deps.runtimeService.repairWorkbench();
        deps.featureState.refreshFromConfig();
      })
    ),
    registerCompleteUninstallCommand(deps),
    vscode.commands.registerCommand(COMMANDS.toggleNativeWindow, () =>
      runSafely('切换系统级透明窗口', async () => {
        if (process.platform !== 'darwin' && process.platform !== 'win32') {
          showInfoMessage('系统级透明窗口目前只支持 macOS 与 Windows 11。');
          return;
        }
        const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
        const enabled = config.get<boolean>(GLASS_SETTING_KEYS.nativeWindowEnabled, false);
        if (!enabled) {
          const confirm = '我了解，开启';
          const host = hostName();
          const choice = await vscode.window.showWarningMessage(
            `系统级透明窗口（实验）会在 ${host} 的 out/main.js 开头加入一行受保护的加载语句，每次 ${host} 更新后需要重新开启，生效需要完全退出 ${host}。关闭、彻底停用或卸载 Woodfish 时会自动还原。`,
            { modal: true },
            confirm
          );
          if (choice !== confirm) return;
          await deps.featureState.set('glass', true);
        }
        await config.update(
          GLASS_SETTING_KEYS.nativeWindowEnabled,
          !enabled,
          vscode.ConfigurationTarget.Global
        );
        await deps.runtimeService.syncWithCurrentSettings({ showPrompt: true });
        deps.featureState.refreshFromConfig();
      })
    ),
    registerSetBackgroundImageCommand(deps),
    ...registerPresetCommands(deps),
    vscode.commands.registerCommand(COMMANDS.showDiagnostics, () =>
      runSafely('生成诊断信息', async () => {
        const pkg = deps.extensionContext.extension?.packageJSON as
          { version?: string } | undefined;
        const report = buildDiagnosticsReport({
          extensionVersion: pkg?.version ?? 'unknown',
          vscodeVersion: vscode.version,
          appName: vscode.env.appName,
          appRoot: vscode.env.appRoot,
          remoteName: vscode.env.remoteName,
          uiKind: vscode.env.uiKind === vscode.UIKind.Web ? 'Web' : 'Desktop',
          platform: process.platform,
          arch: process.arch,
          activeTheme: readCurrentColorTheme(),
          location: deps.runtimeService.getLocation(),
          settings: readRuntimeSettings(),
          recentLog: getRecentLogLines(),
        });
        await vscode.env.clipboard.writeText(report);
        const doc = await vscode.workspace.openTextDocument({
          language: 'markdown',
          content: report,
        });
        await vscode.window.showTextDocument(doc, { preview: true });
        showInfoMessage('诊断信息已复制到剪贴板，提交 GitHub issue 时直接粘贴即可。');
      })
    ),
    vscode.commands.registerCommand(COMMANDS.openSettings, () =>
      vscode.commands.executeCommand(COMMANDS.vscodeOpenSettings, '@ext:zhongjun.woodfish-theme')
    ),
    vscode.commands.registerCommand(COMMANDS.reloadEffects, () =>
      runSafely('刷新效果', () => {
        const r = deps.effects.reload();
        const failed = r.failed.length
          ? `；${r.failed.length} 个加载失败：${r.failed.map((i) => i.id).join('、')}（原因见输出面板 Woodfish）`
          : '';
        showInfoMessage(`已刷新效果（${r.loaded} 个）${failed}`);
        return Promise.resolve();
      })
    ),
    vscode.commands.registerCommand(COMMANDS.openEffectsFolder, () =>
      runSafely('打开效果文件夹', async () => {
        await vscode.env.openExternal(vscode.Uri.file(deps.effects.effectsDir));
      })
    ),
    ...registerCodexCommands(deps)
  );
}
