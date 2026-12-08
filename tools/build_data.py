#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
深语录 · 字表数据构建脚本

把「深圳方言」目录里的 CSV / XLSX 字表整理成网页前端可直接加载的 JSON：

  data/dialects.json   六个方言点的字音条目（紧凑数组，按方言点分组）
  data/variants.json   字形对照（繁体 -> 简体），供前端做繁简互查
  data/pinyin.json     声母 / 韵母 / 声调对照表

字音条目字段顺序与原始 CSV 一致：
  [fanti, jianti, pinyin2, pinyin, ipa, beizhu]
    fanti   繁体字（检索主键，已按大陆标准字形规范化）
    jianti  简体字
    pinyin2 不带调类的拼音
    pinyin  带调类的拼音（数字，1h 表示下阴平）
    ipa     国际音标
    beizhu  备注（多音字的使用场景等）

繁体列规范化：
  原始字表按台港字形录入的写法（裡、麪、牀、羣、衆……）会被 tools/char_map.json
  的 t2g 表替换为大陆标准字形（裏、麵、床、群、众）。该表由
  tools/build_char_map.mjs 生成。个别有争议的字可以在 tools/char_override.json
  里写单字覆盖，格式 {"噉": "噉"}（保持原样）或 {"噉": "啖"}（强制改成别的字），
  优先级最高。

用法：
  python tools/build_data.py --data-dir "D:/BaiduSyncdisk/语言学习/深圳方言"
  python tools/build_data.py --data-dir ../深圳方言 --out data

依赖：openpyxl 仅在读取 xlsx 时需要；缺失时跳过拼音对照表，
仍可生成 dialects.json。
"""

import argparse
import csv
import glob
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import date

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# 方言点定义：id, 简称, 全称, 方言类别, 标注色, 说明文档中的来源编号, 字表文件名
POINTS = [
    ("nantou",   "南头",   "南头粤语",     "粤语",    "#c0392b", "[1]", "南头粤语.csv"),
    ("shajing",  "沙井",   "沙井粤语",     "粤语",    "#c0392b", "[2]", "沙井粤语字表.csv"),
    ("xixiang",  "西乡",   "西乡粤语",     "粤语",    "#c0392b", "[3]", "深圳西乡粤语字表.csv"),
    ("shatoujiao", "沙头角", "沙头角客家话", "客家话",  "#2f6fd0", "[2]", "沙头角客家.csv"),
    ("henggang", "横岗",   "横岗客家话",   "客家话",  "#2f6fd0", "[3]", "横岗客家话(1).csv"),
    ("pingshan", "坪山",   "坪山占米话",   "占米话",  "#7b4fb5", "[4]", "坪山占米话同音字表.20200210144739250.csv"),
]

FIELDS = ["fanti", "jianti", "pinyin2", "pinyin", "ipa", "beizhu"]


def load_char_map():
    """读取字形映射表；缺失时返回空表，数据按原样保留。

    返回 (t2g, t2s, override)。override 是人工仲裁表，两段生效：
    先按 t2g 转换，再把结果和原字都过一遍 override，
    所以 {"噉": "噉"} 能把「噉」从词典的「啖」拉回来。
    """
    path = os.path.join(HERE, "char_map.json")
    override = {}
    if not os.path.exists(path):
        print("  ! 找不到 tools/char_map.json，字形列不做规范化")
        return {}, {}, override
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    t2g = data.get("t2g") or {}
    t2s = data.get("t2s") or {}

    override_path = os.path.join(HERE, "char_override.json")
    if os.path.exists(override_path):
        with open(override_path, encoding="utf-8") as fh:
            raw = json.load(fh)
        # 除 meta / notes 外的每个分组都是「原字 -> 结果字」
        for key, group in raw.items():
            if key in ("meta", "notes") or not isinstance(group, dict):
                continue
            override.update(group)
        if override:
            print(f"  · 应用人工字形仲裁 {len(override)} 条")
    return t2g, t2s, override


def extend_t2s(t2g, t2s):
    """补齐 t2s 里缺的异体写法，让繁简互查不至于漏字。

    例：「罵」经 t2g 归到正字「駡」，但 t2s 只收了「駡→骂」，
    直接输入「罵」时就查不到。凡 t2g 有映射而 t2s 缺条目的，沿用目标的简体。
    """
    added = 0
    for src, dst in t2g.items():
        if src in t2s:
            continue
        simp = t2s.get(dst)
        if simp:
            t2s[src] = simp
            added += 1
    if added:
        print(f"  · t2s 补齐异体写法 {added} 条")
    return t2s


def extend_t2s_aliases(t2g, t2s, override=None):
    """再补一层：目标字本身已是简体、不在 t2s 键里的异体（貍→狸、鞌→鞍）。

    extend_t2s 只认「目标字在 t2s 里有条目」的情形，所以「貍」归到「狸」后
    补不进 t2s——「狸」是简体，本来就不是 t2s 的键。这类字有 148 个，
    输入异体写法就查不到。这里目标已是简体时取目标本身。

    人工仲裁表里的字不参与：方言字「噉」被词典并到「啖」，
    但它是独立的方言用字，归并过去就查不到本字了。

    结果只用于前端的归一表（variants.json），不改写字表记录。
    """
    override = override or {}
    added = 0
    for src, dst in t2g.items():
        if src in t2s or src in override or not dst:
            continue
        simp = t2s.get(dst) or dst
        if simp != src:
            t2s[src] = simp
            added += 1
    if added:
        print(f"  · 查询表再补异体写法 {added} 条")
    return t2s


def read_csv_rows(path):
    """读取一份字表，返回干净的行列表（已去重、去空行）。"""
    with open(path, encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        header = [h.strip().lower() for h in next(reader)]
        upper = [h.upper() for h in header]
        idx = {}
        for name in FIELDS:
            if name in header:
                idx[name] = header.index(name)
            elif name == "ipa" and "IPA" in upper:
                idx[name] = upper.index("IPA")
        missing = [f for f in FIELDS if f not in idx]
        if missing:
            raise ValueError(f"{os.path.basename(path)} 缺少字段: {missing}")

        rows, seen, dup = [], set(), 0
        for raw in reader:
            if not any(c.strip() for c in raw):
                continue
            row = []
            for name in FIELDS:
                i = idx[name]
                row.append(raw[i].strip() if i < len(raw) else "")
            if not row[0]:
                continue
            if row[4]:
                # 统一 IPA 音标里的上标数字（部分表用普通数字）
                row[4] = row[4].replace("^", "")
            key = tuple(row)
            if key in seen:
                dup += 1
                continue
            seen.add(key)
            rows.append(row)
        return rows, dup


def normalize(text, t2g, override=None):
    """逐字规范化，返回（新串，替换记录列表）。

    t2g 给出自动转换结果，override 做人工仲裁：结果字或原字命中即以 override 为准。
    """
    if not text or (not t2g and not override):
        return text, []
    override = override or {}
    out, changes = [], []
    for ch in text:
        rep = t2g.get(ch) or ch
        rep = override.get(rep) or override.get(ch) or rep
        if rep != ch:
            changes.append((ch, rep))
        out.append(rep)
    return "".join(out), changes


def sheet_to_table(ws):
    """把工作表转成二维字符串数组，去掉全空行 / 全空列。"""
    rows = []
    for row in ws.iter_rows(values_only=True):
        cells = ["" if c is None else str(c).strip() for c in row]
        if any(cells):
            rows.append(cells)
    if not rows:
        return []
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    keep = [i for i in range(width) if any(r[i] for r in rows)]
    return [[r[i] for i in keep] for r in rows]


def load_pinyin_tables(data_dir):
    """读取「深圳方言拼音对照表.xlsx」的声母 / 韵母 / 声调三张表。"""
    paths = [p for p in glob.glob(os.path.join(data_dir, "**", "*拼音对照表*.xlsx"), recursive=True)
             if not os.path.basename(p).startswith("~$")]
    if not paths:
        print("  ! 没找到拼音对照表，跳过")
        return {}
    try:
        import openpyxl
    except ImportError:
        print("  ! 未安装 openpyxl，跳过拼音对照表")
        return {}

    out = {}
    wb = openpyxl.load_workbook(paths[0], read_only=True, data_only=True)
    mapping = {"声母": "initials", "韵母": "finals", "声调": "tones"}
    for ws in wb.worksheets:
        key = mapping.get(ws.title.strip())
        if key:
            out[key] = reorder_columns(sheet_to_table(ws), drop_empty=(key == "finals"))
    wb.close()
    if "tones" in out:
        # 六个点里入声不分上下：去掉只存在于参考点的「下阴入 7h」，
        # 「（上）阴入」直接写成「阴入」。阴平确实分上下，保留原样。
        head, rows = out["tones"][0], out["tones"][1:]
        rows = [r for r in rows if str(r[1]).strip() != "7h"]
        for r in rows:
            if str(r[0]).strip() == "（上）阴入":
                r[0] = "阴入"
        out["tones"] = [head] + rows
    return out


def reorder_columns(table, drop_empty=False):
    """把表格的方言点列按 POINTS 的顺序排好，并丢掉无关的参考点列。"""
    if not table:
        return table
    order = [p[2] for p in POINTS]
    head = table[0]
    idx = {name: i for i, name in enumerate(head)}
    # 表头前几列的固定字段（拼音 / 调名 / 符号），其余非本表方言点的列一律丢弃
    leads = [i for i, name in enumerate(head) if name in ("拼音", "调名", "符号")]
    out = [[head[i] for i in leads] + order]
    for row in table[1:]:
        cells = [row[i] if i < len(row) else "" for i in leads]
        for name in order:
            j = idx.get(name)
            cells.append(row[j] if j is not None and j < len(row) else "")
        # 原表还带参考点列；丢掉这些列后，
        # 六个点全空的韵母只是参考点专用的拼写，本项目的韵母表里不列。
        # 声母 / 声调表不按「六点全空」删行：声调表的行首调名与符号
        # 是方案本身的一部分，具体取舍在 load_pinyin_tables 里处理。
        if drop_empty and not any(str(c).strip() for c in cells[len(leads):]):
            continue
        out.append(cells)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=os.environ.get("SHENYULU_DATA_DIR"),
                    help="「深圳方言」资料目录（含 字表/ 子目录）")
    ap.add_argument("--out", default=os.path.join(ROOT, "data"))
    args = ap.parse_args()

    if not args.data_dir or not os.path.isdir(args.data_dir):
        sys.exit("请用 --data-dir 指定「深圳方言」资料目录")

    data_dir = os.path.abspath(args.data_dir)
    table_dir = os.path.join(data_dir, "字表")
    if not os.path.isdir(table_dir):
        table_dir = data_dir

    os.makedirs(args.out, exist_ok=True)

    t2g, t2s, override = load_char_map()
    t2s = extend_t2s(t2g, t2s)
    # 查询用的归一表：在 t2s 基础上再补「目标字已是简体」的异体（貍→狸、鞌→鞍），
    # 只用于前端检索与 variants.json，不改写字表记录本身。
    query_t2s = extend_t2s_aliases(t2g, dict(t2s), override)

    print(f"资料目录: {data_dir}")
    points, rows_by_point, total, dup_total = [], {}, 0, 0
    changed_rows, change_counter, merges = 0, Counter(), Counter()

    for pid, short, full, group, color, src, filename in POINTS:
        path = os.path.join(table_dir, filename)
        if not os.path.exists(path):
            print(f"  ! 缺少 {filename}，跳过 {short}")
            continue
        raw_rows, dup = read_csv_rows(path)

        rows, seen = [], set()
        for row in raw_rows:
            new_fanti, changes = normalize(row[0], t2g, override)
            if changes:
                changed_rows += 1
                change_counter.update(changes)
            row = list(row)
            row[0] = new_fanti
            # 简体列同理归一：原表里有把繁体（嶽、峯、羣）填进简体列的
            row[1] = "".join(t2s.get(c, c) for c in row[1])
            # 「著」「着」按大陆标准是两个独立的字：「著」的简体仍是「著」，
            # 「着」的繁体也仍是「着」，并不构成简繁对应。原表把「着」的入声
            # 读音录成「繁著 / 简着」，这里按调类归位：
            #   入声（调类 7/8，穿着、附着义）→ 两列都作「着」
            #   非入声（著作、显著义）        → 两列都作「著」
            if row[0] == "著" and row[1] == "着":
                tone = re.search(r"\d+", row[3])
                is_ru = bool(tone and tone.group(0)[0] in "78")
                row[0] = row[1] = "着" if is_ru else "著"
            # 规范化后可能与其他行撞车，去掉完全相同的行
            key = tuple(row)
            if key in seen:
                merges[pid] += 1
                continue
            seen.add(key)
            rows.append(row)

        rows_by_point[pid] = rows
        total += len(rows)
        dup_total += dup
        points.append({
            "id": pid, "name": short, "full": full,
            "group": group, "color": color, "source": src,
        })
        print(f"  {short:4s} {len(rows):5d} 行（去重 {dup + merges[pid]}）")

    dialects = {
        "meta": {
            "title": "深语录 · 深圳方言字音数据",
            "generated": date.today().isoformat(),
            "total": total,
            "fields": FIELDS,
            "script": "大陆标准字形（《通用规范汉字表》字形）",
            "note": "字表由项目组根据公开出版物整理，仅供学习研究，转载或引用请注明原始出处。",
        },
        "points": points,
        "rows": rows_by_point,
    }
    with open(os.path.join(args.out, "dialects.json"), "w", encoding="utf-8") as fh:
        json.dump(dialects, fh, ensure_ascii=False, separators=(",", ":"))

    # t2s 全量保留：查询时用户可能输入已被规范化掉的异体（為、裡、麪），
    # 只有全量才能把这些写法也归一到简体
    variants = {
        "meta": {
            "generated": date.today().isoformat(),
            "note": "t2s：繁体 -> 简体，供前端归一后检索，简繁互查都靠它",
        },
        "t2s": dict(sorted(query_t2s.items())),
    }
    with open(os.path.join(args.out, "variants.json"), "w", encoding="utf-8") as fh:
        json.dump(variants, fh, ensure_ascii=False, separators=(",", ":"))

    tables = load_pinyin_tables(data_dir)
    if tables:
        with open(os.path.join(args.out, "pinyin.json"), "w", encoding="utf-8") as fh:
            json.dump({"meta": {"generated": date.today().isoformat()}, **tables},
                      fh, ensure_ascii=False, separators=(",", ":"))

    print(f"\n完成：{total} 条字音记录，{len(points)} 个方言点，去重 {dup_total + sum(merges.values())} 条")
    print(f"字形规范化：{changed_rows} 行被改写，涉及 {len(change_counter)} 个字形")
    if change_counter:
        sample = "、".join(f"{a}→{b}" for (a, b), _ in change_counter.most_common(24))
        print(f"  高频替换：{sample}")
    for name in sorted(os.listdir(args.out)):
        p = os.path.join(args.out, name)
        print(f"  data/{name}  {os.path.getsize(p) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
