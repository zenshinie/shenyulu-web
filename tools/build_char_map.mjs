#!/usr/bin/env node
/**
 * 生成 tools/char_map.json —— 字形映射表
 *
 * 数据里的繁体列早年按台湾 / 香港字形录入了不少异体写法（裡、麪、牀、羣、衆……），
 * 与大陆标准（《通用规范汉字表》字形）不一致。本脚本用 OpenCC 的「大陆标准繁体」
 * 词典把它们规范一遍，产出两张字符级映射：
 *
 *   t2g  任意字形 -> 大陆标准字形（如 裡→裏、麪→麵、牀→床、羣→群）
 *   t2s  繁体 -> 简体（如 裏→里、錶→表）
 *
 * 映射表是纯 JSON，随仓库提交，构建网页时由 build_data.py 直接读取，
 * 所以日常改字表只需要 Python，不必装 Node。只有字表里出现新字、且新字也需要
 * 规范化时，才需要重跑本脚本。
 *
 * 准备：
 *   npm install opencc-wasm@0.8.1
 *   # 把上游「大陆标准繁体」词典放进 opencc-wasm 的 data 目录
 *   #   TGCharacters.ocd2 / TGPhrases.ocd2 / t2gov.json
 *   #   来源：https://github.com/xebec33/Mainland_Traditional_Chinese_Converter
 *   #        （上游又来自 TerryTian-tech 与 amorphobia/opencc-tonggui）
 *
 * 运行：
 *   node tools/build_char_map.mjs --data-dir "D:/BaiduSyncdisk/语言学习/深圳方言"
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

const POINT_FILES = [
  '南头粤语.csv',
  '沙井粤语字表.csv',
  '深圳西乡粤语字表.csv',
  '沙头角客家.csv',
  '横岗客家话(1).csv',
  '坪山占米话同音字表.20200210144739250.csv',
];

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function collectChars(dataDir) {
  const tableDir = fs.existsSync(path.join(dataDir, '字表'))
    ? path.join(dataDir, '字表')
    : dataDir;
  const chars = new Set();
  for (const file of POINT_FILES) {
    const p = path.join(tableDir, file);
    if (!fs.existsSync(p)) {
      console.warn('[warn] 缺少', file);
      continue;
    }
    const text = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
    for (const ch of text) {
      // 只收集汉字，跳过标点、换行、音标、拉丁字母
      if (/[\u3400-\u9fff\uf900-\ufaff\u3007]/.test(ch)) chars.add(ch);
    }
  }
  return [...chars].sort();
}

async function main() {
  const dataDir = arg('--data-dir', process.env.SHENYULU_DATA_DIR);
  if (!dataDir || !fs.existsSync(dataDir)) {
    console.error('请用 --data-dir 指定「深圳方言」资料目录');
    process.exit(1);
  }

  const OpenCC = (await import('opencc-wasm')).default;
  const t2gConv = OpenCC.Converter({ config: 't2gov' }); // 任意繁体 -> 大陆标准
  const t2sConv = OpenCC.Converter({ config: 't2s' });   // 繁体 -> 简体
  const s2gConv = OpenCC.Converter({ config: 's2tg' });  // 简体 -> 大陆标准繁体

  const chars = collectChars(dataDir);
  console.log('收集到汉字', chars.length, '个');

  // t2g 只针对字表里出现的字；t2s 覆盖 CJK 基本区，
  // 这样用户输入被规范化掉的旧写法（裡、麪、衆）也能归一到简体
  const t2g = {};
  for (const ch of chars) {
    const g = await t2gConv(ch);
    if (g === ch) continue;
    // 校验：结果应当是「简体再转陆标繁体」得到的那个正字，
    // 否则说明词典把繁体降成了简体（豬→猪），不采纳
    const ys = await t2sConv(g);
    const back = await s2gConv(ys);
    if (back === g) t2g[ch] = g;
  }

  const t2s = {};
  for (let cp = 0x4e00; cp <= 0x9fff; cp++) {
    const ch = String.fromCodePoint(cp);
    const s = await t2sConv(ch);
    if (s !== ch) t2s[ch] = s;
  }
  for (const ch of chars) {
    if (t2s[ch] === undefined) {
      const s = await t2sConv(ch);
      if (s !== ch) t2s[ch] = s;
    }
  }

  const out = {
    meta: {
      desc:
        '字形映射表。t2g 把台标、港标及异体字形规范为大陆标准字形' +
        '（依《通用规范汉字表》字形标准）；t2s 为繁体到简体的对照。' +
        '由 tools/build_char_map.mjs 生成，勿手改。',
      source:
        'OpenCC 大陆标准繁体词典（opencc-tonggui / opencc-t2gov，上游 ' +
        'TerryTian-tech、amorphobia）；简体取自 OpenCC t2s。',
      generated: new Date().toISOString().slice(0, 10),
    },
    t2g,
    t2s,
  };

  const dest = path.join(HERE, 'char_map.json');
  fs.writeFileSync(dest, JSON.stringify(out), 'utf8');
  console.log(
    `已写出 ${path.relative(ROOT, dest)}：t2g ${Object.keys(t2g).length} 条，` +
      `t2s ${Object.keys(t2s).length} 条，${(fs.statSync(dest).size / 1024).toFixed(0)} KB`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
