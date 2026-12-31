import { readFileSync } from 'node:fs';

// The private file contains paths, never credentials or arbitrary remote URLs.
export function loadSources(file) {
  let paths;
  try {
    paths = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw Error('请先配置私有来源文件 sources.json（UTF-8 JSON 数组），参考 README。');
  }
  if (!Array.isArray(paths) || !paths.length || new Set(paths).size !== paths.length) {
    throw Error('sources.json 应包含至少一个来源，且不得重复。');
  }
  return paths.map((path, i) => {
    const parts = typeof path === 'string' ? path.split('/') : [];
    if (parts.length < 4 || parts.some(s => !/^[\w.-]+$/.test(s) || s === '.' || s === '..')) {
      throw Error(`sources.json 第 ${i+1} 项应为 所有者/仓库/分支/文件路径。`);
    }
    return { name: parts.slice(0, 2).join('/'), url: `https://raw.githubusercontent.com/${path}` };
  });
}
