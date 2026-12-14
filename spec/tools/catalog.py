"""blocks.yaml から、AI に渡す簡潔な部品目録（spec/catalog.md）を作る。

使い方: python spec/tools/catalog.py            → spec/catalog.md を書き直す
        python spec/tools/catalog.py --stdout   → 標準出力へ

載せる部品: 模擬の土台に共通の実装がある部品（simulator/src/blocks/*.js・simulator/src/blocks/ui/*.js の registerBlock）だけ。
  ペルソナ専用の実装（ext/）しか無い部品は、生成した小アプリでは空の部品になるので載せない。
1 部品 1 行: 「型: 説明 | 設定（! は必須、=既定値。既定値は書かない）| 出口 | 動作」。
使い方の注意（出口の意味・よくある間違い）は catalog-notes.yaml から足す（手で書く）。
"""
import re
import sys
from pathlib import Path

import yaml

SPEC = Path(__file__).resolve().parents[1]
ROOT = SPEC.parent
MOCK = ROOT / "simulator" / "src" / "blocks"
CAT = yaml.safe_load((SPEC / "blocks.yaml").read_text(encoding="utf-8"))
NOTES = yaml.safe_load((Path(__file__).with_name("catalog-notes.yaml")).read_text(encoding="utf-8"))

ORDER = ["ui", "recipe", "proc", "input", "output", "data", "ctrl"]
HEAD = {"ui": "画面部品（screens の body に並べる）", "recipe": "レシピ（nodes に置くと画面を作る上位部品）",
        "proc": "処理（nodes）", "input": "入力（nodes）", "output": "出力（nodes）", "data": "データ（nodes）", "ctrl": "制御（nodes）"}
# 共通の実装があっても、生成した小アプリでは使わせない物（ペルソナの姿勢・カメラの道具など、単独では意味を持たない物）
DENY = set(NOTES.get("deny", []))


def implemented():
    """土台の共通の実装（ext/ を除く registerBlock の第 1 引数）"""
    out = set()
    for d in (MOCK, MOCK / "ui"):
        for f in d.glob("*.js"):
            for m in re.finditer(r"registerBlock\('([a-z_.]+)'", f.read_text(encoding="utf-8")):
                if not m.group(1).split(".")[1].startswith("_"):
                    out.add(m.group(1))
    return out


def cfg_text(cfg):
    parts = []
    for k, t in (cfg or {}).items():
        t = str(t)
        req = "!" in t
        t = re.sub(r"=.*$", "", t.replace("!", ""))   # 既定値は書かない（書くと予算の無駄になる）
        t = t.replace("enum(", "(")
        parts.append(f"{k}{'!' if req else ''}:{t}")
    return " ".join(parts)


def build():
    have = implemented()
    lines = ["# 部品目録（spec/tools/catalog.py が blocks.yaml から作る。手で直さない）", "",
             "書き方: `型: 説明 | 設定 | 出口 | 動作`。設定の `!` は必須。既定値と同じ値は書かない。", ""]
    for layer in ORDER:
        rows = []
        for t, b in CAT.items():
            if not t.startswith(layer + ".") or b.get("tier") not in ("core", "ext") or t not in have or t in DENY:
                continue
            note = (NOTES.get("blocks") or {}).get(t, {})
            cfg = dict(b.get("cfg") or {})
            for k in note.get("hide", []):
                cfg.pop(k, None)
            cols = [f"`{t}`: {note.get('desc') or b.get('desc', '')}"]
            if cfg:
                cols.append(f"設定 {cfg_text(cfg)}")
            outs = note.get("out") or (", ".join(f"{k}" for k in (b.get("out") or {})) if b.get("out") else "")
            if outs:
                cols.append(f"出口 {outs}")
            if note.get("actions"):
                cols.append(f"動作 {note['actions']}")
            rows.append("- " + " | ".join(cols))
            for u in note.get("use", []):
                rows.append(f"  - {u}")
        if rows:
            lines += [f"## {HEAD[layer]}", ""] + rows + [""]
    lines += ["## 部品ごとの決まり（共通）", ""] + [f"- {x}" for x in NOTES.get("common", [])] + [""]
    return "\n".join(lines)


if __name__ == "__main__":
    text = build()
    if "--stdout" in sys.argv:
        sys.stdout.reconfigure(encoding="utf-8")
        print(text)
    else:
        (SPEC / "catalog.md").write_text(text, encoding="utf-8")
        print(f"spec/catalog.md: {len(text.encode('utf-8'))} バイト")
