import * as fs from 'fs';
import {
  CODEX_PALETTE_SLUGS,
  CODEX_SELECTORS,
  ChromeThemeMode,
  CodexPaletteSlug,
  TESTED_CODEX_VERSIONS,
  findCodexPalette,
  normalizeCodexSettings,
  paletteMode,
} from '@woodfish/chatgpt-app';
import { mergeSettings, parseSetting } from '../cli/args';
import { RISK_TEXT_SHA256 } from '../cli/consent';
import { isDebugPortAlive } from '../cdp/http';
import {
  CODEX_APPEARANCES,
  CodexAppearance,
  MANAGED_CHANGE_IDS,
  ManagedChangeId,
  applyAppearance,
  applyNativeTheme,
  listNativeThemeManifests,
  restoreNativeTheme,
} from '../codex/nativeTheme';
import { parseToml, readTomlValue } from '../codex/tomlEdit';
import {
  installUserScript,
  isCodexPlusInstalled,
  isUserScriptInstalled,
  uninstallUserScript,
} from '../codex/userScript';
import {
  applyEffectsPatch,
  ensureEffects,
  loadCodexEffects,
  splitSettingsPatch,
} from '../codex/effects';
import { loadUserScriptBundle } from '../inject/payload';
import { loadSettings, loadWatcherState, migrateSettings, saveSettings } from '../store';
import { CommandContext, CommandError, EXIT, installPrivateCopy } from './context';
import { removeAutostart } from './autostart';
import {
  isWatcherAlive,
  readOverlayStates,
  restartForNativeTheme,
  stopInjectCommand,
} from './inject';

const MODE_LABELS: Readonly<Record<ManagedChangeId, string>> = {
  dark: '深色主题',
  light: '浅色主题',
  appearance: '外观模式',
};
const APPEARANCE_LABELS: Readonly<Record<CodexAppearance, string>> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
};
const SHORTCUT_NAME = 'Woodfish Codex';

function parsePalette(value: string | undefined, flag: string): CodexPaletteSlug | undefined {
  if (value === undefined) return undefined;
  if (!CODEX_PALETTE_SLUGS.includes(value)) {
    throw new CommandError(`${flag} 只能是：${CODEX_PALETTE_SLUGS.join(' / ')}`, EXIT.usage);
  }
  return value;
}

function parseAppearance(value: string | undefined): CodexAppearance | undefined {
  if (value === undefined) return undefined;
  if (!(CODEX_APPEARANCES as readonly string[]).includes(value)) {
    throw new CommandError(`--appearance 只能是：${CODEX_APPEARANCES.join(' / ')}`, EXIT.usage);
  }
  return value as CodexAppearance;
}

export interface ThemeApplyOptions {
  palette?: string;
  dark?: string;
  light?: string;
  appearance?: string;
  restart: boolean;
  assumeYes: boolean;
}

export async function themeApplyCommand(
  context: CommandContext,
  options: ThemeApplyOptions
): Promise<number> {
  const slugs = [
    ...new Set(
      [
        parsePalette(options.palette, '--palette'),
        parsePalette(options.dark, '--dark'),
        parsePalette(options.light, '--light'),
      ].filter((s): s is CodexPaletteSlug => Boolean(s))
    ),
  ];
  const appearance = parseAppearance(options.appearance);
  if (!slugs.length && !appearance) {
    throw new CommandError(
      `请指定配色或外观：--palette / --dark / --light <${CODEX_PALETTE_SLUGS.join('|')}>，--appearance <${CODEX_APPEARANCES.join('|')}>`,
      EXIT.usage
    );
  }
  for (const [value, mode] of [
    [options.dark, 'dark'],
    [options.light, 'light'],
  ] as Array<[string | undefined, ChromeThemeMode]>) {
    if (value && paletteMode(findCodexPalette(value)) !== mode) {
      throw new CommandError(
        `${value} 是${mode === 'dark' ? '浅色' : '深色'}配色，不能用于${MODE_LABELS[mode]}`,
        EXIT.usage
      );
    }
  }
  const modes = slugs.map((s) => paletteMode(findCodexPalette(s)));
  if (new Set(modes).size !== modes.length) {
    throw new CommandError('同一种外观模式只能指定一套配色', EXIT.usage);
  }

  for (const slug of slugs) {
    const res = applyNativeTheme(context.paths, slug);
    context.io.out(
      res.changed
        ? `已把 Woodfish ${slug} 写入 Codex 的${MODE_LABELS[res.id]}（已备份原配置）。`
        : `Codex 的${MODE_LABELS[res.id]}已经是 Woodfish ${slug}。`
    );
  }
  if (appearance) {
    applyAppearance(context.paths, appearance);
    context.io.out(`已把 Codex 外观设为${APPEARANCE_LABELS[appearance]}。`);
  } else if (slugs.length) {
    const cur = readTomlValue(
      parseToml(fs.readFileSync(context.paths.codexConfig, 'utf8')),
      ['desktop'],
      'appearanceTheme'
    );
    const shown = cur === 'light' || cur === 'dark' ? cur : 'system';
    const inactive = modes.filter((m) => shown !== 'system' && shown !== m);
    if (inactive.length) {
      context.io.out(
        `提示：Codex 当前固定为${APPEARANCE_LABELS[shown]}外观，${inactive.map((m) => MODE_LABELS[m]).join('、')}暂时看不到；可加 --appearance ${inactive[0]} 或 --appearance system。`
      );
    }
  }
  context.io.out('撤销：woodfish codex theme restore');
  if (options.restart || options.assumeYes) await restartForNativeTheme(context, options.assumeYes);
  else context.io.out('Codex 重启后生效；加上 --restart 可立即重启。');
  return EXIT.ok;
}

export async function themeRestoreCommand(
  context: CommandContext,
  options: { mode?: string; restart: boolean; assumeYes: boolean }
): Promise<number> {
  if (options.mode && !(MANAGED_CHANGE_IDS as readonly string[]).includes(options.mode)) {
    throw new CommandError(`--mode 只能是：${MANAGED_CHANGE_IDS.join(' / ')}`, EXIT.usage);
  }
  const { restored } = restoreNativeTheme(
    context.paths,
    options.mode ? [options.mode as ManagedChangeId] : MANAGED_CHANGE_IDS
  );
  if (!restored.length) {
    context.io.out('没有需要恢复的配色。');
    return EXIT.ok;
  }
  for (const { id, outcome } of restored) {
    context.io.out(
      outcome === 'restored-exact'
        ? `已恢复${MODE_LABELS[id]}（config.toml 回到修改前的原样）。`
        : `已恢复${MODE_LABELS[id]}：config.toml 期间被 Codex 改动过，只还原了 Woodfish 修改的键，其余改动保留。`
    );
  }
  if (options.restart || options.assumeYes) await restartForNativeTheme(context, options.assumeYes);
  return EXIT.ok;
}

export function settingsCommand(
  context: CommandContext,
  sets: readonly string[],
  options: { reset: boolean }
): number {
  migrateSettings(context.paths);
  ensureEffects(context.paths);
  const stored = loadSettings(context.paths);
  const effectIds = loadCodexEffects(context.paths)
    .filter((e) => e.manifest)
    .map((e) => e.id);
  let file: unknown = options.reset ? {} : stored.codex;
  const effects: Record<string, Record<string, unknown>> = {};
  for (const assignment of sets) {
    let split;
    try {
      split = splitSettingsPatch(parseSetting(assignment), effectIds);
    } catch (error) {
      throw new CommandError((error as Error).message, EXIT.usage);
    }
    file = mergeSettings(file, split.file);
    for (const [id, values] of Object.entries(split.effects)) {
      effects[id] = { ...effects[id], ...values };
    }
  }
  const normalized = normalizeCodexSettings(file);
  if (sets.length || options.reset) {
    saveSettings(context.paths, { ...stored, codex: normalized });
    applyEffectsPatch(context.paths, { effects, reset: options.reset ? effectIds : [] });
    context.io.out('设置已保存；正在运行的注入会在一秒内更新。');
    if (isUserScriptInstalled(context.paths)) {
      installUserScript(context.paths, normalized, loadUserScriptBundle());
      context.io.out('已同步更新 Codex++ 用户脚本，在 Codex++ 中重新加载脚本后生效。');
    }
  }
  context.io.out(JSON.stringify(normalized, null, 2));
  for (const e of loadCodexEffects(context.paths)) {
    context.io.out(
      e.values
        ? `${e.id}: ${JSON.stringify(e.values)}`
        : `${e.id}: 无法加载（${e.error ?? '未知原因'}）`
    );
  }
  return EXIT.ok;
}

export function installUserScriptCommand(context: CommandContext, force: boolean): number {
  if (!isCodexPlusInstalled(context.paths) && !force) {
    throw new CommandError('没有找到 Codex++（%APPDATA%\\Codex++）。已安装的话可加 --force');
  }
  migrateSettings(context.paths);
  ensureEffects(context.paths);
  const file = installUserScript(
    context.paths,
    loadSettings(context.paths).codex,
    loadUserScriptBundle()
  );
  context.io.out(`已安装 Codex++ 用户脚本：${file}`);
  context.io.out('在 Codex++ 中重新加载用户脚本（或重启 Codex++）后生效。');
  return EXIT.ok;
}

export function uninstallUserScriptCommand(context: CommandContext): number {
  context.io.out(
    uninstallUserScript(context.paths)
      ? '已移除 Woodfish 用户脚本，其他脚本未改动。'
      : '没有安装 Woodfish 用户脚本。'
  );
  return EXIT.ok;
}

export async function uninstallCommand(
  context: CommandContext,
  options: { keepSettings: boolean }
): Promise<number> {
  removeAutostart(context);
  if (context.platform().removeShortcut(SHORTCUT_NAME)) {
    context.io.out(`已删除开始菜单快捷方式“${SHORTCUT_NAME}”。`);
  }
  await stopInjectCommand(context);
  uninstallUserScriptCommand(context);
  await themeRestoreCommand(context, { restart: false, assumeYes: false });
  if (!options.keepSettings) fs.rmSync(context.paths.dataDir, { recursive: true, force: true });
  fs.rmSync(context.paths.runtimeDir, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 200,
  });
  context.io.out('Woodfish 对 Codex 的修改已全部撤销。重启 Codex 即可关闭调试端口。');
  return EXIT.ok;
}

export function shortcutCommand(context: CommandContext): number {
  if (loadSettings(context.paths).consent?.riskTextSha256 !== RISK_TEXT_SHA256) {
    throw new CommandError(
      '请先运行一次 `woodfish codex launch` 并同意风险说明',
      EXIT.consentRequired
    );
  }
  const copy = installPrivateCopy(context);
  const link = context
    .platform()
    .createShortcut(SHORTCUT_NAME, copy.command, [...copy.args, 'codex', 'launch', '--yes']);
  context.io.out(`已创建开始菜单快捷方式：${link}`);
  context.io.out(
    '它直接以带效果的方式启动 Codex（不经过一次重启）。你原来的 Codex 快捷方式没有改动，照常可用。'
  );
  return EXIT.ok;
}

interface StatusReport {
  installation: { name: string; version: string; tested: boolean } | null;
  installationProblem?: string;
  running: boolean;
  debugPort: number | null;
  debugPortAlive: boolean;
  watcher: { pid: number; port: number; alive: boolean } | null;
  nativeTheme: Array<{ id: ManagedChangeId; value: string; appliedAt: string }>;
  userScript: boolean;
  consent: boolean;
  autostart: string | null;
}

async function collectStatus(context: CommandContext): Promise<StatusReport> {
  const platform = context.platform();
  const { installation, problem } = platform.discover();
  const state = installation ? platform.inspect(installation) : null;
  const watcher = loadWatcherState(context.paths);
  const port = state?.debugPort ?? null;
  return {
    installation: installation
      ? {
          name: installation.name,
          version: installation.version,
          tested: TESTED_CODEX_VERSIONS.includes(installation.version),
        }
      : null,
    installationProblem: problem,
    running: Boolean(state?.main),
    debugPort: port,
    debugPortAlive: port ? await isDebugPortAlive(port, context.fetchImpl) : false,
    watcher: watcher ? { ...watcher, alive: isWatcherAlive(context) } : null,
    nativeTheme: listNativeThemeManifests(context.paths).map(({ id, value, appliedAt }) => ({
      id,
      value,
      appliedAt,
    })),
    userScript: isUserScriptInstalled(context.paths),
    consent: loadSettings(context.paths).consent?.riskTextSha256 === RISK_TEXT_SHA256,
    autostart: platform.readAutostart(),
  };
}

function printStatus(context: CommandContext, s: StatusReport): void {
  const { io } = context;
  io.out(
    s.installation
      ? `Codex：${s.installation.name} ${s.installation.version}${s.installation.tested ? '' : '（未经 Woodfish 测试的版本）'}`
      : `Codex：${s.installationProblem}`
  );
  io.out(`运行中：${s.running ? '是' : '否'}`);
  io.out(
    `调试端口：${s.debugPort ? `${s.debugPort}${s.debugPortAlive ? '（已开启）' : '（无响应）'}` : '未开启'}`
  );
  io.out(`注入：${s.watcher?.alive ? `监视进程 ${s.watcher.pid} 运行中` : '未运行'}`);
  io.out(
    `原生配色：${
      s.nativeTheme.length
        ? s.nativeTheme.map((e) => `${MODE_LABELS[e.id]} ${e.value}`).join('，')
        : '未应用'
    }`
  );
  io.out(`Codex++ 用户脚本：${s.userScript ? '已安装' : '未安装'}`);
  io.out(`自动恢复：${s.autostart ? '已开启' : '未开启'}`);
}

export async function statusCommand(context: CommandContext, json: boolean): Promise<number> {
  const status = await collectStatus(context);
  if (json) context.io.out(JSON.stringify(status, null, 2));
  else printStatus(context, status);
  return EXIT.ok;
}

export async function doctorCommand(context: CommandContext, json: boolean): Promise<number> {
  const status = await collectStatus(context);
  const pages =
    status.debugPort && status.debugPortAlive
      ? await readOverlayStates(context, status.debugPort)
      : [];
  const problems: string[] = [];
  if (!status.installation) problems.push('没有找到 Codex 桌面端');
  else if (!status.installation.tested) {
    problems.push(`Codex ${status.installation.version} 未经测试，部分效果可能失效`);
  }
  if (status.watcher && !status.watcher.alive) {
    problems.push('记录中的监视进程已退出，请重新运行 woodfish codex launch');
  }
  for (const page of pages) {
    if (!page.controller) problems.push('主窗口中没有 Woodfish 效果');
    for (const group of page.degraded) {
      const desc = (CODEX_SELECTORS as Record<string, { description: string }>)[group]?.description;
      problems.push(`未找到界面元素：${desc ?? group}（Codex 界面可能已改版）`);
    }
  }
  if (json) {
    context.io.out(JSON.stringify({ status, pages, problems }, null, 2));
  } else {
    printStatus(context, status);
    for (const p of pages) {
      context.io.out(
        `窗口：效果${p.controller ? `已启用（${p.controller.source}）` : '未启用'}，主题 ${p.theme}，代码 token ${p.painted} 个`
      );
      if (p.probe) {
        context.io.out(
          `  元素命中：${Object.entries(p.probe)
            .map(([g, n]) => `${g}=${n}`)
            .join(' ')}`
        );
      }
    }
    context.io.out(problems.length ? problems.map((p) => `· ${p}`).join('\n') : '未发现问题。');
  }
  return problems.length ? EXIT.failure : EXIT.ok;
}
