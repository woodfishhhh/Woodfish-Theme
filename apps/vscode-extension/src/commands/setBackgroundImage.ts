import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { BACKGROUND_IMAGE_LIMITS } from '@woodfish/theme-core';
import { BACKGROUND_SETTING_KEYS, CONFIG_SECTION } from '../constants/config';
import { COMMANDS } from '../constants/commands';
import {
  BackgroundCompressor,
  BackgroundImportError,
  importBackgroundImage,
} from '../services/runtime/background';
import { BACKGROUND_GRADIENT_IMAGE } from '../types/features';
import { showErrorMessage, showInfoMessage } from '../ui/notifications';
import { runSafely } from './runSafely';
import { CommandDeps } from './types';

const compressInWebview: BackgroundCompressor = (data, info) => {
  const scale = Math.min(1, BACKGROUND_IMAGE_LIMITS.maxEdge / Math.max(info.width, info.height));
  const width = Math.max(1, Math.round(info.width * scale));
  const height = Math.max(1, Math.round(info.height * scale));
  const nonce = randomBytes(16).toString('base64');
  const panel = vscode.window.createWebviewPanel(
    'woodfishBackground',
    'Woodfish：正在处理背景图片',
    { viewColumn: vscode.ViewColumn.Active, preserveFocus: true },
    { enableScripts: true }
  );
  panel.webview.html = [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '  <meta charset="utf-8">',
    `  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}';">`,
    '</head>',
    '<body>',
    '  <p>正在缩小并压缩背景图片……</p>',
    `  <script nonce="${nonce}">`,
    '    const vscode = acquireVsCodeApi();',
    "    window.addEventListener('message', async (e) => {",
    '      try {',
    '        const { data, type, width, height } = e.data;',
    '        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));',
    '        const bm = await createImageBitmap(new Blob([bytes], { type }), {',
    "          resizeWidth: width, resizeHeight: height, resizeQuality: 'high',",
    '        });',
    '        const cv = new OffscreenCanvas(width, height);',
    "        cv.getContext('2d').drawImage(bm, 0, 0);",
    '        bm.close();',
    "        const blob = await cv.convertToBlob({ type: 'image/webp', quality: 0.85 });",
    '        const out = new Uint8Array(await blob.arrayBuffer());',
    "        let t = '';",
    '        for (let i = 0; i < out.length; i += 0x8000) {',
    '          t += String.fromCharCode(...out.subarray(i, i + 0x8000));',
    '        }',
    '        vscode.postMessage({ ok: true, data: btoa(t) });',
    '      } catch (err) {',
    '        vscode.postMessage({ ok: false, error: String(err) });',
    '      }',
    '    });',
    '    vscode.postMessage({ ready: true });',
    '  </script>',
    '</body>',
    '</html>',
  ].join('\n');
  return new Promise<Buffer>((resolve, reject) => {
    const finish = (): void => {
      clearTimeout(timer);
      sub.dispose();
      panel.dispose();
    };
    const timer = setTimeout(() => {
      finish();
      reject(new BackgroundImportError('处理图片超时'));
    }, 60000);
    const sub = panel.webview.onDidReceiveMessage((msg: unknown) => {
      const r = (msg ?? {}) as { ready?: boolean; ok?: boolean; data?: unknown };
      if (r.ready) {
        void panel.webview.postMessage({
          data: data.toString('base64'),
          type: info.type,
          width,
          height,
        });
        return;
      }
      finish();
      if (r.ok === true && typeof r.data === 'string') resolve(Buffer.from(r.data, 'base64'));
      else reject(new BackgroundImportError('无法处理这张图片'));
    });
  });
};

type Choice = vscode.QuickPickItem & { image?: string; pick?: true; off?: true };

export function registerSetBackgroundImageCommand(deps: CommandDeps): vscode.Disposable {
  return vscode.commands.registerCommand(COMMANDS.setBackgroundImage, () =>
    runSafely('设置背景图片', async () => {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      const choice = await vscode.window.showQuickPick<Choice>(
        [
          { label: '$(file-media) 选择图片文件…', description: 'JPG、PNG 或 WebP', pick: true },
          { label: '$(cloud) 默认背景《彩云》', description: 'Woodfish 自带', image: '' },
          {
            label: '$(symbol-color) 彩云渐变',
            description: '蓝、金、粉',
            image: BACKGROUND_GRADIENT_IMAGE,
          },
          ...(config.get<boolean>(BACKGROUND_SETTING_KEYS.enabled, false)
            ? [{ label: '$(circle-slash) 关闭背景', off: true as const }]
            : []),
        ],
        { placeHolder: '图片铺在窗口底下，侧栏和面板用毛玻璃叠在上面' }
      );
      if (!choice) return;
      if (choice.off) {
        await config.update(
          BACKGROUND_SETTING_KEYS.enabled,
          false,
          vscode.ConfigurationTarget.Global
        );
        return;
      }
      let image = choice.image ?? '';
      if (choice.pick) {
        const [file] =
          (await vscode.window.showOpenDialog({
            canSelectMany: false,
            openLabel: '设为背景',
            filters: { 图片: ['jpg', 'jpeg', 'png', 'webp'] },
          })) ?? [];
        if (!file) return;
        try {
          image = await importBackgroundImage(
            file.fsPath,
            deps.extensionContext.globalStorageUri.fsPath,
            compressInWebview
          );
        } catch (error) {
          if (error instanceof BackgroundImportError) {
            showErrorMessage(error.message);
            return;
          }
          throw error;
        }
        showInfoMessage('已复制图片到 Woodfish 的存储目录，原图之后可以删除或移动。');
      }
      await config.update(BACKGROUND_SETTING_KEYS.image, image, vscode.ConfigurationTarget.Global);
      await config.update(BACKGROUND_SETTING_KEYS.enabled, true, vscode.ConfigurationTarget.Global);
      await deps.runtimeService.syncWithCurrentSettings({ showPrompt: true });
    })
  );
}
