"""アプリ定義をスキーマで検査し、大きさの予算を測る。

使い方: python spec/tools/check.py spec/examples/*.yaml
予算（BLOCKS.md 4 章）: tests を除いた本体を、コメントなし・最小化した JSON（UTF-8）で測る。
  生 16KB 以内（目標 8KB）、gzip 6KB 以内（目標 3KB）。
"""
import gzip
import json
import re
import sys
from pathlib import Path

import jsonschema
import yaml

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / "app-definition.schema.json").read_text(encoding="utf-8"))
RAW_MAX, GZ_MAX = 16 * 1024, 6 * 1024
RAW_GOAL, GZ_GOAL = 8 * 1024, 3 * 1024
WARN = []


def refs_ok(doc):
    """from・イベントの参照先の部品が存在するかを軽く確かめる（スキーマでは見られない所）。"""
    nodes = set((doc.get("nodes") or {}).keys())
    known = nodes | {"ui", "ev", "app", "data", "settings", "perm", "row", "item", "entry", "today", "base"}
    errs = []
    for nid, n in (doc.get("nodes") or {}).items():
        f = n.get("from")
        vals = f if isinstance(f, list) else list(f.values()) if isinstance(f, dict) else [f] if f else []
        for v in vals:
            if v.split(".")[0] not in known:
                errs.append(f"nodes.{nid}.from: 未定義の部品 {v}")
    for i, r in enumerate(doc.get("rules") or []):
        w = r["when"]
        for v in (w if isinstance(w, list) else [w] if isinstance(w, str) else []):
            if v.split(".")[0] not in known:
                errs.append(f"rules[{i}].when: 未定義の部品 {v}")
    # 既定値と同じ値を書いている所（予算の無駄。エラーにはしない）
    defs = SCHEMA["$defs"]
    items = [(f"nodes.{k}", n) for k, n in (doc.get("nodes") or {}).items()]
    for sid, s in (doc.get("screens") or {}).items():
        items += [(f"screens.{sid}.body[{i}]", u) for i, u in enumerate(s.get("body") or [])]
    for where, it in items:
        props = defs.get(f"cfg.{it.get('type')}", {}).get("properties", {})
        for k, val in it.items():
            if "default" in props.get(k, {}) and props[k]["default"] == val:
                WARN.append(f"{where}.{k}: 既定値と同じ（省ける）")
    scripts = set((doc.get("scripts") or {}).keys())
    for nid, n in (doc.get("nodes") or {}).items():
        if n["type"] == "proc.script" and n["code"] not in scripts:
            errs.append(f"nodes.{nid}.code: scripts に {n['code']} が無い")
    return errs


def main(paths):
    v = jsonschema.Draft202012Validator(SCHEMA)
    ok = True
    for p in paths:
        doc = yaml.safe_load(Path(p).read_text(encoding="utf-8"))
        errors = sorted(v.iter_errors(doc), key=lambda e: list(e.absolute_path))
        body = {k: val for k, val in doc.items() if k != "tests"}
        raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz = gzip.compress(raw, 9)
        print(f"== {p}")
        for e in errors:
            ok = False
            path = "/".join(str(x) for x in e.absolute_path)
            print(f"  NG {path}: {e.message[:200]}")
        WARN.clear()
        for e in refs_ok(doc):
            ok = False
            print(f"  NG {e}")
        for w in WARN:
            print(f"  注意 {w}")
        if not errors:
            print("  スキーマ: 合格")
        flag = "OK" if len(raw) <= RAW_MAX and len(gz) <= GZ_MAX else "予算超え"
        goal = "（目標内）" if len(raw) <= RAW_GOAL and len(gz) <= GZ_GOAL else ""
        print(f"  大きさ: 生 {len(raw)/1024:.1f}KB / gzip {len(gz)/1024:.1f}KB  → {flag}{goal}"
              f"  部品 {len(doc.get('nodes') or {})}・画面 {len(doc.get('screens') or {})}・規則 {len(doc.get('rules') or [])}")
        if flag != "OK":
            ok = False
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
