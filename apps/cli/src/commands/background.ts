import * as fs from 'fs';
import * as path from 'path';
import {
  BACKGROUND_FORMAT_HELP,
  CODEX_DEFAULT_BACKGROUND_ID,
  CODEX_GRADIENT_BACKGROUND_ID,
  isAnimatedBackgroundWebp,
  isSavedBackgroundId,
  normalizeCodexSettings,
  readBackgroundVideoFormat,
} from '@woodfish/chatgpt-app';
import { resetEffectValues, writeEffectValues } from '@woodfish/effects';
import {
  BACKGROUND_IMAGE_LIMITS,
  needsBackgroundCompression,
  readBackgroundImageInfo,
} from '@woodfish/theme-core';
import { CdpConnection, evaluate } from '../cdp/client';
import { fetchTargets, isDebugPortAlive } from '../cdp/http';
import { isMainWindowTarget, validateDebuggerUrl } from '../cdp/targets';
import {
  BackgroundError,
  StoredBackground,
  listBackgrounds,
  readBackgroundFileHead,
  removeBackground,
  saveBackground,
  saveBackgroundVideo,
} from '../codex/backgrounds';
import { installUserScript, isUserScriptInstalled } from '../codex/userScript';
import { loadUserScriptBundle, toScriptLiteral } from '../inject/payload';
import { ensureEffects, loadCodexEffects } from '../codex/effects';
import { loadSettings, loadWatcherState, migrateSettings, saveSettings } from '../store';
import { CommandContext, CommandError, EXIT } from './context';

const BACKGROUND_EFFECT = 'background';
const BUILT_IN_NAMES: Readonly<Record<string, string>> = {
  [CODEX_DEFAULT_BACKGROUND_ID]: '《彩云》（默认）',
  [CODEX_GRADIENT_BACKGROUND_ID]: '彩云渐变（蓝、金、粉）',
};

function describeBackground(entry: StoredBackground): string {
  const format = entry.video
    ? path.extname(entry.file).slice(1).toUpperCase()
    : `${entry.width}×${entry.height}`;
  return `${format}，${Math.round(entry.bytes / 1024)} KB`;
}

function updateBackground(
  context: CommandContext,
  change: { enabled?: boolean; image?: string; opacity?: number; blur?: number; mask?: number }
): void {
  migrateSettings(context.paths);
  ensureEffects(context.paths);
  const { image, ...values } = change;
  const stored = loadSettings(context.paths);
  const codex = normalizeCodexSettings({
    ...stored.codex,
    ...(image !== undefined ? { backgroundImage: image } : {}),
  });
  if (image !== undefined) saveSettings(context.paths, { ...stored, codex });
  if (Object.keys(values).length)
    writeEffectValues(context.paths.effectsDir, BACKGROUND_EFFECT, values);
  if (isUserScriptInstalled(context.paths)) {
    installUserScript(context.paths, codex, loadUserScriptBundle());
  }
}

export function forgetBackground(context: Pick<CommandContext, 'paths'>, id: string): boolean {
  const stored = loadSettings(context.paths);
  if (stored.codex.backgroundImage === id) {
    saveSettings(context.paths, {
      ...stored,
      codex: normalizeCodexSettings({
        ...stored.codex,
        backgroundImage: CODEX_DEFAULT_BACKGROUND_ID,
      }),
    });
  }
  return removeBackground(context.paths, id);
}

async function compressInCodex(context: CommandContext, data: Buffer): Promise<Buffer> {
  const port = loadWatcherState(context.paths)?.port;
  if (!port || !(await isDebugPortAlive(port, context.fetchImpl))) {
    throw new CommandError(
      '这张图片需要先缩小。请在 Woodfish 注入运行时再执行（借助 Codex 页面压缩），或在 Codex 设置 → 外观 → Woodfish 里上传'
    );
  }
  const target = (await fetchTargets(port, context.fetchImpl)).find(isMainWindowTarget);
  if (!target?.webSocketDebuggerUrl) throw new CommandError('没有找到 Codex 主窗口');
  const conn = await CdpConnection.open(validateDebuggerUrl(target.webSocketDebuggerUrl, port));
  try {
    const info = readBackgroundImageInfo(data);
    const result = await evaluate(
      conn,
      `globalThis.__woodfishCodexController?.resizeBackground?.(${toScriptLiteral(data.toString('base64'))}, ${toScriptLiteral(info?.type ?? '')})`,
      undefined,
      true
    );
    if (typeof result !== 'string' || !result.length) {
      throw new CommandError('Codex 里的 Woodfish 版本较旧，无法压缩图片；请先重新注入');
    }
    return Buffer.from(result, 'base64');
  } finally {
    conn.close();
  }
}

async function setCommand(context: CommandContext, file: string | undefined): Promise<number> {
  if (!file)
    throw new CommandError('用法：woodfish codex background set <图片或视频路径>', EXIT.usage);
  const resolved = path.resolve(file);
  let head: Buffer;
  let size: number;
  try {
    size = fs.statSync(resolved).size;
    head = readBackgroundFileHead(resolved);
  } catch (error) {
    throw new CommandError(`读取背景文件失败：${(error as Error).message}`);
  }
  try {
    const name = path.parse(resolved).name;
    let entry: StoredBackground;
    if (readBackgroundVideoFormat(head, size)) {
      entry = await saveBackgroundVideo(context.paths, resolved, name);
    } else {
      if (isAnimatedBackgroundWebp(head)) throw new CommandError('不支持动态 WebP');
      if (size > BACKGROUND_IMAGE_LIMITS.maxInputBytes) {
        throw new CommandError('图片文件太大（超过 40 MB）');
      }
      let data: Buffer = fs.readFileSync(resolved);
      const info = readBackgroundImageInfo(data);
      if (!info) throw new CommandError(BACKGROUND_FORMAT_HELP);
      if (needsBackgroundCompression(info, data.length)) {
        context.io.out(`图片较大（${info.width}×${info.height}），正在借助 Codex 页面缩小……`);
        data = await compressInCodex(context, data);
      }
      entry = saveBackground(context.paths, data, name);
    }
    updateBackground(context, { enabled: true, image: entry.id });
    context.io.out(
      `已保存并使用背景“${entry.name}”（编号 ${entry.id}，${describeBackground(entry)}）。`
    );
    context.io.out('原文件可以删除或移动，Woodfish 保留了自己的副本。');
  } catch (error) {
    if (error instanceof BackgroundError) throw new CommandError(error.message);
    throw error;
  }
  return EXIT.ok;
}

export async function backgroundCommand(
  context: CommandContext,
  action: string | undefined,
  argument: string | undefined
): Promise<number> {
  switch (action ?? 'list') {
    case 'set':
      return setCommand(context, argument);
    case 'list': {
      ensureEffects(context.paths);
      const image = loadSettings(context.paths).codex.backgroundImage;
      const values =
        loadCodexEffects(context.paths).find((e) => e.id === BACKGROUND_EFFECT)?.values ?? null;
      context.io.out(`窗口背景：${values?.enabled ? '开' : '关'}`);
      for (const [id, label] of [
        ...Object.entries(BUILT_IN_NAMES),
        ...listBackgrounds(context.paths).map((e): [string, string] => [
          e.id,
          `${e.name}（${describeBackground(e)}）`,
        ]),
      ]) {
        context.io.out(`${id === image ? '*' : ' '} ${id.padEnd(12)}  ${label}`);
      }
      context.io.out(
        `透明度 ${String(values?.opacity)}，模糊 ${String(values?.blur)}px，遮罩 ${String(values?.mask)}（其余参数在 ${path.join(context.paths.effectsDir, BACKGROUND_EFFECT, 'params.json')}）`
      );
      return EXIT.ok;
    }
    case 'use': {
      const known =
        argument !== undefined &&
        (argument in BUILT_IN_NAMES ||
          (isSavedBackgroundId(argument) &&
            listBackgrounds(context.paths).some((e) => e.id === argument)));
      if (!argument || !known) {
        throw new CommandError(
          '用法：woodfish codex background use <编号>（编号见 woodfish codex background list）',
          EXIT.usage
        );
      }
      updateBackground(context, { enabled: true, image: argument });
      context.io.out(`已切换背景：${BUILT_IN_NAMES[argument] ?? argument}`);
      return EXIT.ok;
    }
    case 'reset':
      updateBackground(context, { image: CODEX_DEFAULT_BACKGROUND_ID });
      resetEffectValues(context.paths.effectsDir, BACKGROUND_EFFECT);
      context.io.out('已恢复默认背景《彩云》和默认数值。');
      return EXIT.ok;
    case 'clear':
      updateBackground(context, { enabled: false });
      context.io.out(
        '已关闭窗口背景（woodfish codex background use <编号> 可重新打开已保存的背景）。'
      );
      return EXIT.ok;
    case 'remove':
      if (!argument || !isSavedBackgroundId(argument)) {
        throw new CommandError('用法：woodfish codex background remove <编号>', EXIT.usage);
      }
      if (!forgetBackground(context, argument)) {
        throw new CommandError(`没有编号为 ${argument} 的背景`);
      }
      context.io.out('已删除该背景。');
      return EXIT.ok;
    default:
      throw new CommandError(
        '用法：woodfish codex background set <路径> | list | use <编号> | reset | clear | remove <编号>',
        EXIT.usage
      );
  }
}
