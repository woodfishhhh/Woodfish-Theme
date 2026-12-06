import * as fs from 'fs';
import * as path from 'path';
import { NativeWindowSettings } from '../../types/features';
import { writeValidatedFileAtomic } from './atomicFile';

export const NATIVE_HOOK_FILE_NAME = 'woodfish-native-window.mjs';
export const NATIVE_CONFIG_FILE_NAME = 'woodfish-native-window.json';
export const NATIVE_HOOK_HEADER = '/* WOODFISH_NATIVE_WINDOW - managed file */';
export const MAIN_HOOK_MARKER = '/*WOODFISH_NATIVE_WINDOW*/';
export const MAIN_HOOK_LINE = `import("./${NATIVE_HOOK_FILE_NAME}").catch(()=>{});${MAIN_HOOK_MARKER}\n`;

const MAIN_HOOK_PATTERN =
  /^import\("\.\/woodfish-native-window\.mjs"\)\.catch\(\(\)=>\{\}\);\/\*WOODFISH_NATIVE_WINDOW\*\/\r?\n/gm;

export const hasMainHook = (mainJs: string): boolean => mainJs.includes(MAIN_HOOK_MARKER);
export const removeMainHook = (mainJs: string): string => {
  MAIN_HOOK_PATTERN.lastIndex = 0;
  return mainJs.replace(MAIN_HOOK_PATTERN, '');
};
export const injectMainHook = (mainJs: string): string =>
  `${MAIN_HOOK_LINE}${removeMainHook(mainJs)}`;

export type NativeWindowPaths = { mainPath: string; hookPath: string; configPath: string };
export type NativeWindowChange = { changed: boolean; requiresRestart: boolean };

export function getNativeWindowPaths(appRoot: string): NativeWindowPaths {
  const out = path.join(appRoot, 'out');
  return {
    mainPath: path.join(out, 'main.js'),
    hookPath: path.join(out, NATIVE_HOOK_FILE_NAME),
    configPath: path.join(out, NATIVE_CONFIG_FILE_NAME),
  };
}

function isEsmApp(appRoot: string): boolean {
  try {
    return (
      (
        JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf-8')) as {
          type?: unknown;
        }
      ).type === 'module'
    );
  } catch {
    return false;
  }
}

function readManagedFile(filePath: string, header: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath, 'utf-8');
  return content.startsWith(header) ? content : null;
}

export function installNativeWindow(
  appRoot: string,
  hookSource: string,
  settings: NativeWindowSettings
): NativeWindowChange {
  const paths = getNativeWindowPaths(appRoot);
  if (!fs.existsSync(paths.mainPath)) {
    throw new Error(`未找到编辑器主进程入口 ${paths.mainPath}，无法启用系统级窗口材质。`);
  }
  let changed = false;
  const trimmed = hookSource.trim();
  const hookContent = trimmed.startsWith(NATIVE_HOOK_HEADER)
    ? `${trimmed}\n`
    : `${NATIVE_HOOK_HEADER}\n${trimmed}\n`;
  const configContent = `${JSON.stringify(
    { enabled: true, windowsMaterial: settings.windowsMaterial, macVibrancy: settings.macVibrancy },
    null,
    2
  )}\n`;

  const existingHook = readManagedFile(paths.hookPath, NATIVE_HOOK_HEADER);
  if (fs.existsSync(paths.hookPath) && !existingHook) {
    throw new Error(`Woodfish refused to replace an unmanaged file: ${paths.hookPath}`);
  }
  if (existingHook !== hookContent) {
    writeValidatedFileAtomic(paths.hookPath, hookContent, (c) => c === hookContent);
    changed = true;
  }

  const currentConfig = fs.existsSync(paths.configPath)
    ? fs.readFileSync(paths.configPath, 'utf-8')
    : null;
  if (currentConfig !== configContent) {
    writeValidatedFileAtomic(paths.configPath, configContent, (c) => {
      try {
        return (JSON.parse(c) as { enabled?: unknown }).enabled === true;
      } catch {
        return false;
      }
    });
    changed = true;
  }

  const mainJs = fs.readFileSync(paths.mainPath, 'utf-8');
  if (!hasMainHook(mainJs)) {
    if (!isEsmApp(appRoot)) {
      throw new Error(
        '当前编辑器的主进程不是 ESM，系统级窗口材质需要基于 VS Code 1.94 或更新版本。'
      );
    }
    writeValidatedFileAtomic(
      paths.mainPath,
      injectMainHook(mainJs),
      (c) => hasMainHook(c) && removeMainHook(c) === mainJs
    );
    changed = true;
  }
  return { changed, requiresRestart: changed };
}

export function uninstallNativeWindow(appRoot: string): NativeWindowChange {
  const paths = getNativeWindowPaths(appRoot);
  let changed = false;
  if (fs.existsSync(paths.mainPath)) {
    const mainJs = fs.readFileSync(paths.mainPath, 'utf-8');
    if (hasMainHook(mainJs)) {
      writeValidatedFileAtomic(paths.mainPath, removeMainHook(mainJs), (c) => !hasMainHook(c));
      changed = true;
    }
  }
  if (readManagedFile(paths.hookPath, NATIVE_HOOK_HEADER) !== null) {
    fs.unlinkSync(paths.hookPath);
    changed = true;
  }
  if (fs.existsSync(paths.configPath)) {
    fs.unlinkSync(paths.configPath);
    changed = true;
  }
  return { changed, requiresRestart: changed };
}

export function isNativeWindowInstalled(appRoot: string): boolean {
  const { mainPath } = getNativeWindowPaths(appRoot);
  return fs.existsSync(mainPath) && hasMainHook(fs.readFileSync(mainPath, 'utf-8'));
}

export function isNativeWindowComplete(appRoot: string): boolean {
  const paths = getNativeWindowPaths(appRoot);
  return (
    isNativeWindowInstalled(appRoot) &&
    readManagedFile(paths.hookPath, NATIVE_HOOK_HEADER) !== null &&
    fs.existsSync(paths.configPath)
  );
}
