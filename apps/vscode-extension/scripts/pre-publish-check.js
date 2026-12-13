#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { EXTENSION_ROOT, REPO_ROOT, VSCE_ENTRY, withStagedRepoFiles } = require('./paths');
const { parseJsonc } = require('./lib/jsonc');

const FORBIDDEN_PACKAGE_PATHS = [
  /^(?:.*\/)?AGENTS\.md$/i,
  /^(?:plan\.md|README\.en\.md|eslint\.config\.mjs|jest\.config\.js)$/i,
  /^(?:browser|scripts|node_modules|out\/integration|coverage|\.nyc_output|build|\.codebuddy|\.omx|\.superpowers|\.worktrees|assets\/readme)\//i,
  /^docs\/(?!walkthrough\/|TROUBLESHOOTING\.md$)/i,
  /(?:^|\/)\.woodfish-installations\.json$/i,
];
const REQUIRED_PACKAGE_PATHS = [
  'README.md',
  'LICENSE',
  'out/extension.js',
  'out/uninstall.js',
  'images/icon.jpg',
  'THIRD_PARTY_NOTICES.md',
  'themes/bearded/Woodfish Dark.json',
  'themes/bearded/theme.meta.json',
  'themes/bearded/NOTICE.md',
  'themes/bearded/LICENSE.txt',
  'themes/dracula/Woodfish Dracula.json',
  'themes/dracula/theme.meta.json',
  'themes/dracula/NOTICE.md',
  'themes/dracula/LICENSE.txt',
  'themes/shared/activity-bar.css',
  'themes/shared/tab-bar.css',
  'themes/shared/overlay-bootstrap.js',
  'themes/shared/cursor-core.css',
  'themes/shared/cursor-glow.css',
  'themes/shared/native-window-main.mjs',
  'themes/shared/backgrounds/caiyun.webp',
  'themes/black/Woodfish Black.json',
  'themes/black/theme.meta.json',
  'themes/neon/Woodfish Neon.json',
  'themes/neon/theme.meta.json',
  'themes/light/Woodfish Light.json',
  'themes/light/theme.meta.json',
  'themes/gemini-dark/Woodfish Gemini Dark.json',
  'themes/gemini-dark/theme.meta.json',
  'themes/gemini-light/Woodfish Gemini Light.json',
  'themes/gemini-light/theme.meta.json',
  'docs/walkthrough/enable.md',
];
const REPOSITORY_RAW_URL =
  /^https:\/\/github\.com\/woodfishhhh\/Woodfish-Theme\/raw\/(?:HEAD|v\d+\.\d+\.\d+)\/(.+)$/;
const REQUIRED_README_PREVIEWS = ['assets/readme/hero.png'];

const isValidExtensionVersion = (v) =>
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-.]+)?(?:\+[0-9A-Za-z-.]+)?$/.test(v);
const parsePackagePaths = (tree) =>
  tree
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
const findForbiddenPackagePaths = (tree) =>
  parsePackagePaths(tree).filter((p) =>
    FORBIDDEN_PACKAGE_PATHS.some((re) => re.test(p.replaceAll('\\', '/')))
  );
const findReadmeImages = (readme) => [
  ...[...readme.matchAll(/!\[[^\]]*]\(([^)]+)\)/g)].map((m) => m[1]),
  ...[...readme.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]),
];
const repositoryImagePath = (url) => REPOSITORY_RAW_URL.exec(url)?.[1] ?? null;
const findMissingReadmePreviewUrls = (readme) => {
  const shown = new Set(findReadmeImages(readme).map(repositoryImagePath).filter(Boolean));
  return REQUIRED_README_PREVIEWS.filter((p) => !shown.has(p));
};
const findMissingRequiredPackagePaths = (tree) => {
  const set = new Set(parsePackagePaths(tree).map((p) => p.replaceAll('\\', '/').toLowerCase()));
  return REQUIRED_PACKAGE_PATHS.filter((p) => !set.has(p.toLowerCase()));
};
const calculatePackageSourceBytes = (tree, getSize = (p) => fs.statSync(path.resolve(p)).size) =>
  parsePackagePaths(tree).reduce((sum, p) => sum + getSize(p.replaceAll('\\', '/')), 0);

function checkProjectStructure() {
  console.log('📁 检查项目结构...');
  const req = [
    [EXTENSION_ROOT, 'package.json', '扩展配置文件'],
    [REPO_ROOT, 'README.md', '项目说明文档'],
    [REPO_ROOT, 'LICENSE', '许可证文件'],
    [REPO_ROOT, 'CHANGELOG.md', '更新日志'],
    [EXTENSION_ROOT, 'THIRD_PARTY_NOTICES.md', '许可与第三方主题声明'],
    [EXTENSION_ROOT, 'out/extension.js', '扩展主文件(编译产物)'],
    [EXTENSION_ROOT, 'themes/', '主题文件夹'],
    [EXTENSION_ROOT, 'themes/shared/', '共享注入资源'],
    [EXTENSION_ROOT, 'themes/bearded/Woodfish Dark.json', 'Woodfish Dark 主题配置'],
    [EXTENSION_ROOT, 'themes/dracula/Woodfish Dracula.json', 'Woodfish Dracula 主题配置'],
    [REPO_ROOT, 'assets/readme/dracula-preview.png', 'Woodfish Dracula 效果预览'],
    [EXTENSION_ROOT, 'images/', '图片资源文件夹'],
  ];
  return req.every(([root, rel, desc]) => {
    const ok = fs.existsSync(path.join(root, rel));
    const file = path.relative(REPO_ROOT, path.join(root, rel)).split(path.sep).join('/');
    console.log(`${ok ? '✅' : '❌'} ${file} - ${desc}${ok ? '' : ' (缺失)'}`);
    return ok;
  });
}

function checkPackageJson() {
  console.log('\n📦 检查package.json配置...');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const fields = {
    name: pkg.name,
    displayName: pkg.displayName,
    description: pkg.description,
    version: pkg.version,
    publisher: pkg.publisher,
    'engines.vscode': pkg.engines?.vscode,
    categories: pkg.categories,
    keywords: pkg.keywords,
    repository: pkg.repository,
    license: pkg.license,
  };
  let ok = true;
  for (const [k, v] of Object.entries(fields)) {
    console.log(v ? `✅ ${k}: ${Array.isArray(v) ? v.join(', ') : v}` : `❌ ${k}: 未设置`);
    if (!v) ok = false;
  }
  if (!isValidExtensionVersion(pkg.version)) {
    console.log(`❌ 版本号格式不正确: ${pkg.version}`);
    ok = false;
  }
  return ok;
}

function checkThemeFiles() {
  console.log('\n🎨 检查主题文件...');
  let ok = true;
  const { contributes } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  for (const { path: themePath } of contributes.themes) {
    const file = path.posix.normalize(themePath);
    const dir = path.posix.dirname(file);
    try {
      const cfg = parseJsonc(fs.readFileSync(file, 'utf8'));
      const valid = Boolean(cfg.colors && cfg.tokenColors);
      console.log(`${valid ? '✅' : '❌'} ${file} ${valid ? '格式正确' : '格式不完整'}`);
      if (!valid) ok = false;
    } catch (e) {
      console.log(`❌ ${file} 解析失败:`, e.message);
      ok = false;
    }
    const notice = fs.existsSync(`${dir}/NOTICE.md`) ? fs.readFileSync(`${dir}/NOTICE.md`, 'utf8') : '';
    const companions = [`${dir}/theme.meta.json`, `${dir}/NOTICE.md`];
    if (/unmodified copy/i.test(notice)) companions.push(`${dir}/LICENSE.txt`);
    for (const c of companions) {
      if (!fs.existsSync(c)) {
        console.log(`❌ ${c} (缺失)`);
        ok = false;
      }
    }
  }
  for (const f of [
    'themes/shared/activity-bar.css',
    'themes/shared/tab-bar.css',
    'themes/shared/overlay-bootstrap.js',
    'themes/shared/cursor-core.css',
    'themes/shared/cursor-glow.css',
    'themes/bearded/NOTICE.md',
    'themes/bearded/LICENSE.txt',
  ]) {
    const exists = fs.existsSync(f);
    console.log(`${exists ? '✅' : '❌'} ${f}${exists ? '' : ' (缺失)'}`);
    if (!exists) ok = false;
  }
  return ok;
}

function checkDocumentation() {
  console.log('\n📚 检查文档质量...');
  let ok = true;
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  for (const sec of ['## 效果预览', '## 它提供什么', '## 三步开始', '## 配置示例', '## 本地开发']) {
    const has = readme.includes(sec);
    console.log(`${has ? '✅' : '❌'} README${has ? '包含' : '缺少'}: ${sec}`);
    if (!has) ok = false;
  }
  for (const p of findMissingReadmePreviewUrls(readme)) {
    console.log(`❌ README 缺少预览图（需用本仓库的 raw 链接）: ${p}`);
    ok = false;
  }
  for (const img of findReadmeImages(readme)) {
    const repoPath = repositoryImagePath(img);
    if (repoPath !== null) {
      const exists = fs.existsSync(path.join(REPO_ROOT, repoPath));
      console.log(`${exists ? '✅ 仓库图片' : '❌ 仓库里没有这张图'}: ${repoPath}`);
      if (!exists) ok = false;
    } else if (/^(?:https?:)?\/\//i.test(img)) {
      console.log(`✅ 远程图片引用: ${img}`);
    } else {
      console.log(`❌ 图片需用远程链接: ${img}`);
      ok = false;
    }
  }
  return ok;
}

function checkPackageHygiene() {
  console.log('\n📦 检查 VSIX 打包清单...');
  try {
    const { tree, bytes } = withStagedRepoFiles(() => {
      const listing = execFileSync(process.execPath, [VSCE_ENTRY, 'ls', '--no-dependencies'], {
        cwd: EXTENSION_ROOT,
        encoding: 'utf8',
      });
      return {
        tree: listing,
        bytes: calculatePackageSourceBytes(listing, (p) => fs.statSync(path.join(EXTENSION_ROOT, p)).size),
      };
    });
    const forbidden = findForbiddenPackagePaths(tree);
    const missing = findMissingRequiredPackagePaths(tree);
    for (const e of forbidden) console.log(`❌ 打包内容不应包含: ${e}`);
    for (const e of missing) console.log(`❌ 打包内容缺少运行所需文件: ${e}`);
    const ok = forbidden.length === 0 && missing.length === 0;
    if (ok) console.log(`✅ 打包清单完整（源文件共 ${(bytes / 1024).toFixed(1)} KB，压缩前）`);
    return ok;
  } catch (e) {
    console.log(`❌ 无法检查 VSIX 打包清单: ${e.message}`);
    return false;
  }
}

function main() {
  process.chdir(EXTENSION_ROOT);
  console.log('🔍 Woodfish Theme 发布前检查\n================================');
  const ok = [
    checkProjectStructure(),
    checkPackageJson(),
    checkThemeFiles(),
    checkDocumentation(),
    checkPackageHygiene(),
  ].every(Boolean);
  console.log('\n🎯 检查结果:\n================================');
  if (ok) {
    console.log('🎉 所有检查通过！项目已准备好发布（integrated runtime，不依赖第三方 CSS Loader）。');
  } else {
    console.log('❌ 发现问题，请修复后再次检查。');
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = {
  calculatePackageSourceBytes,
  findForbiddenPackagePaths,
  findMissingReadmePreviewUrls,
  findMissingRequiredPackagePaths,
  isValidExtensionVersion,
  main,
};
