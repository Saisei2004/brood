"""blocks.yaml から app-definition.schema.json と BLOCKS.md の部品表を作る。

使い方: python spec/tools/gen.py
  - spec/app-definition.schema.json を書き直す
  - BLOCKS.md の <!-- BEGIN:blocks --> と <!-- END:blocks --> の間を部品表で書き直す
"""
import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
CAT = yaml.safe_load((ROOT / "blocks.yaml").read_text(encoding="utf-8"))

ACCENTS = ["blue", "indigo", "purple", "pink", "red", "orange", "yellow",
           "green", "mint", "teal", "cyan", "brown", "gray"]
PERMISSIONS = ["camera", "microphone", "speech", "location_when_in_use", "location_always",
               "motion", "health_read", "health_write", "photos_add", "bluetooth",
               "notifications", "local_network", "contacts_add", "homekit", "calendar",
               "nfc", "device_auth"]
VERBS = ["go", "back", "sheet", "close", "run", "start", "stop", "toggle", "set", "emit",
         "write", "delete", "notify", "speak", "sound", "haptic", "light", "toast",
         "confirm", "enqueue", "sync", "open", "export", "share", "record", "call"]
STYLE_KEYS = r"^(color|colour|colors|tint|background|bg|font|font_size|font_weight|size|size_pt|width|height|padding|margin|radius|corner_radius|opacity|shadow|css|style_css|rgb|hex)$"
SCREEN_TYPES = ["stack", "tabs", "camera", "map", "sheet", "settings"]

ID = r"^[a-z][a-z0-9_]*$"
REF = r"^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$"
DUR = r"^[0-9]+(\.[0-9]+)?(ms|s|min|h|d)$"
EXPR = r"^\$\{[\s\S]*\}$"

TIERS_IN_SCHEMA = ("core", "ext")
NODE_LAYERS = ("input", "proc", "output", "data", "ctrl", "recipe")

# 型の欄ごとの特別な形（自由な obj にしない所）
SPECIAL = {
    "tap": {"$ref": "#/$defs/actions"},
    "tap_day": {"$ref": "#/$defs/actions"},
    "submit": {"$ref": "#/$defs/actions"},
    "on_region": {"$ref": "#/$defs/actions"},
    ("ui.share", "send"): {"$ref": "#/$defs/actions"},
    ("ui.share", "copy"): {"$ref": "#/$defs/actions"},
    ("ui.list", "row"): {"$ref": "#/$defs/list_row"},
    ("recipe.search", "row"): {"$ref": "#/$defs/list_row"},
    ("ui.form", "fields"): {"type": "array", "items": {"$ref": "#/$defs/form_field"}},
    ("recipe.crud_list", "fields"): {"type": "array", "items": {"$ref": "#/$defs/form_field"}},
    ("ui.camera_view", "overlays"): {"type": "array", "items": {"$ref": "#/$defs/overlay"}},
    ("ui.image_view", "overlays"): {"type": "array", "items": {"$ref": "#/$defs/overlay"}},
    ("ui.button_row", "items"): {"type": "array", "items": {"$ref": "#/$defs/button_item"}},
    ("ui.metric", "items"): {"type": "array", "items": {"$ref": "#/$defs/metric_item"}},
    ("ui.steps", "steps"): {"type": "array", "items": {"$ref": "#/$defs/step_item"}},
    ("ui.card", "kind"): None,  # 下の列挙のまま
    ("ctrl.state_machine", "states"): {"type": "object", "propertyNames": {"pattern": ID},
                                       "additionalProperties": {"$ref": "#/$defs/fsm_state"}},
    "icon": {"$ref": "#/$defs/symbol"},
}


def parse_type(spec):
    """'enum(a|b)=a' -> (schema, default, required)"""
    spec = str(spec)
    required = False
    default = None
    m = re.match(r"^(.*?)(!)?(?:=(.*))?$", spec)
    t, bang, dflt = m.group(1), m.group(2), m.group(3)
    required = bool(bang)
    sch = type_schema(t)
    if dflt is not None:
        default = yaml.safe_load(dflt) if dflt.strip() else ""
    return sch, default, required


def type_schema(t):
    t = t.strip()
    if t.startswith("list<") and t.endswith(">"):
        return {"type": "array", "items": type_schema(t[5:-1])}
    if t.startswith("enum(") and t.endswith(")"):
        return {"enum": t[5:-1].split("|")}
    return {
        "int": {"type": "integer"},
        "num": {"type": "number"},
        "bool": {"type": "boolean"},
        "str": {"type": "string"},
        "dur": {"$ref": "#/$defs/dur"},
        "expr": {"type": "string"},
        "ref": {"$ref": "#/$defs/ref"},
        "refs": {"$ref": "#/$defs/refs"},
        "table": {"$ref": "#/$defs/ident"},
        "obj": {"$ref": "#/$defs/free"},
    }[t]


def with_expr(sch):
    if sch.get("type") == "string" and len(sch) == 1:
        return sch
    return {"anyOf": [sch, {"$ref": "#/$defs/expr"}]}


def cfg_schema(name, block):
    layer = name.split(".")[0]
    props = {"type": {"const": name}}
    required = ["type"]
    if layer in NODE_LAYERS:
        props["from"] = {"$ref": "#/$defs/from"}
        props["enabled"] = {"anyOf": [{"type": "boolean"}, {"$ref": "#/$defs/expr"}]}
    else:  # ui
        props["id"] = {"type": "string", "pattern": ID}
        props["when"] = {"type": "string"}
        props["title"] = {"type": "string"}
    for key, spec in (block.get("cfg") or {}).items():
        sch, default, req = parse_type(spec)
        special = SPECIAL.get((name, key), SPECIAL.get(key, "none"))
        if special is not None and special != "none":
            sch = dict(special)
        sch = with_expr(sch)
        if default is not None:
            sch = dict(sch)
            sch["default"] = default
        props[key] = sch
        if req:
            required.append(key)
    return {"type": "object", "properties": props, "required": required,
            "additionalProperties": False}


def build_schema():
    names = [n for n, b in CAT.items() if b["tier"] in TIERS_IN_SCHEMA]
    node_types = [n for n in names if n.split(".")[0] in NODE_LAYERS]
    ui_types = [n for n in names if n.startswith("ui.")]
    defs = {
        "ident": {"type": "string", "pattern": ID},
        "ref": {"type": "string", "pattern": REF},
        "refs": {"anyOf": [{"$ref": "#/$defs/ref"}, {"type": "array", "items": {"$ref": "#/$defs/ref"}}]},
        "from": {"anyOf": [
            {"$ref": "#/$defs/ref"},
            {"type": "array", "items": {"$ref": "#/$defs/ref"}, "minItems": 1},
            {"type": "object", "propertyNames": {"pattern": ID}, "additionalProperties": {"$ref": "#/$defs/ref"}}]},
        "dur": {"type": "string", "pattern": DUR},
        "expr": {"type": "string", "pattern": EXPR},
        "symbol": {"type": "string", "pattern": r"^[a-z0-9]+(\.[a-z0-9]+)*$",
                   "description": "SF Symbols の名前。Android は土台の対応表で Material Symbols に置き換える"},
        "free": {
            "description": "設定値の自由な入れ物。色・大きさ・フォントの鍵と、#RRGGBB・px/pt の値は書けない",
            "anyOf": [{"$ref": "#/$defs/free_obj"}, {"type": "array", "items": {"$ref": "#/$defs/free_val"}}]},
        "free_obj": {"type": "object", "propertyNames": {"not": {"pattern": STYLE_KEYS}},
                     "additionalProperties": {"$ref": "#/$defs/free_val"}},
        "free_val": {"anyOf": [
            {"type": "string", "not": {"pattern": r"^#[0-9a-fA-F]{3,8}$|^[0-9.]+ ?(px|pt|dp|sp|em|rem)$|^rgba?\("}},
            {"type": ["number", "boolean", "null"]},
            {"type": "array", "items": {"$ref": "#/$defs/free_val"}},
            {"$ref": "#/$defs/free_obj"}]},
        "action": {"anyOf": [
            {"type": "string", "pattern": "^(" + "|".join(VERBS) + r")(:[\s\S]+)?$"},
            {"type": "object", "minProperties": 1, "maxProperties": 2,
             "properties": {**{v: {"$ref": "#/$defs/free_val"} for v in VERBS}, "if": {"type": "string"}},
             "additionalProperties": False}]},
        "actions": {"anyOf": [{"$ref": "#/$defs/action"},
                              {"type": "array", "items": {"$ref": "#/$defs/action"}}]},
        "event": {"type": "string", "pattern": REF,
                  "description": "部品id.出来事 / ui.画面部品id.tap / app.open|app.background|app.first_run / data.表.insert"},
        "fsm_state": {"type": "object", "properties": {
            "enter": {"$ref": "#/$defs/actions"}, "exit": {"$ref": "#/$defs/actions"},
            "on": {"type": "object", "propertyNames": {"pattern": REF}, "additionalProperties": {"$ref": "#/$defs/ident"}},
            "after": {"type": "object", "propertyNames": {"pattern": DUR}, "additionalProperties": {"$ref": "#/$defs/ident"}}},
            "additionalProperties": False},
        "list_row": {"type": "object", "properties": {k: {"type": "string"} for k in
                     ["title", "subtitle", "thumb", "snippet", "trailing"]} | {
                     "badges": {"type": "array", "items": {"type": "string"}},
                     "action": {"type": "object", "properties": {
                         "label": {"type": "string"}, "icon": {"$ref": "#/$defs/symbol"},
                         "set": {"type": "object"}, "tap": {"$ref": "#/$defs/actions"}, "done": {"type": "string"},
                         "done_label": {"type": "string"}},
                         "required": ["label"], "additionalProperties": False}},
                     "additionalProperties": False},
        "form_field": {"type": "object", "properties": {
            "bind": {"type": "string"}, "label": {"type": "string"},
            "kind": {"enum": ["text", "multiline", "number", "stepper", "slider", "toggle", "choice", "date",
                              "datetime", "date_range", "time", "tags", "photo", "location", "duration", "computed"]},
            "options": {"type": ["array", "string"]}, "default": {}, "optional": {"type": "boolean"}, "placeholder": {"type": "string"},
            "voice": {"type": "boolean"}, "suggest": {"$ref": "#/$defs/ref"},
            "min": {"type": "number"}, "max": {"type": "number"}, "step": {"type": "number"}},
            "required": ["bind"], "additionalProperties": False},
        "overlay": {"type": "object", "properties": {
            "kind": {"enum": ["skeleton", "angle_arc", "missing_joints", "boxes", "text_boxes", "codes",
                              "mask", "guide", "translation"]},
            "from": {"$ref": "#/$defs/ref"}, "when": {"type": "string"},
            "status_from": {"$ref": "#/$defs/ref"},
            "others": {"enum": ["thin", "hidden"]}},
            "required": ["kind", "from"], "additionalProperties": False},
        "button_item": {"type": "object", "properties": {
            "label": {"type": "string"}, "icon": {"$ref": "#/$defs/symbol"}, "tap": {"$ref": "#/$defs/actions"},
            "role": {"enum": ["primary", "secondary", "destructive"]}},
            "required": ["label", "tap"], "additionalProperties": False},
        "metric_item": {"type": "object", "properties": {
            "value": {"type": "string"}, "label": {"type": "string"},
            "format": {"enum": ["int", "num1", "hms", "ms", "pace", "km", "kcal", "percent"]}},
            "required": ["value"], "additionalProperties": False},
        "step_item": {"type": "object", "properties": {
            "label": {"type": "string"}, "done_when": {"type": "string"}, "icon": {"$ref": "#/$defs/symbol"}},
            "required": ["label"], "additionalProperties": False},
        "permission": {"anyOf": [
            {"enum": PERMISSIONS},
            {"type": "object", "properties": {
                "kind": {"enum": PERMISSIONS}, "reason": {"type": "string", "maxLength": 120},
                "ask": {"enum": ["onboarding", "on_use"], "default": "on_use"},
                "optional": {"type": "boolean", "default": False}},
             "required": ["kind"], "additionalProperties": False}]},
        "column": {"type": "string", "pattern":
                   r"^(id|text|int|real|bool|json|blob|file|ts|date|enum\([a-z0-9_]+(\|[a-z0-9_]+)*\))\??"
                   r"( pk)?( unique)?( fk\([a-z][a-z0-9_.]*\)( cascade)?)?( =\S.*)?$",
                   "description": "列の型。? は空を許す。id/created_at/updated_at は自動で付く（_plain: true で付けない）"},
        "setting": {"anyOf": [
            {"type": "string", "pattern": r"^(int|num|bool|str|dur|time|enum\([^)]*\)|list<[^>]*>)(=.*)?$"},
            {"type": "object", "properties": {
                "type": {"type": "string"}, "default": {}, "min": {"type": "number"}, "max": {"type": "number"},
                "label": {"type": "string"}}, "required": ["type"], "additionalProperties": False}]},
        "screen": {"type": "object", "properties": {
            "type": {"enum": SCREEN_TYPES, "default": "stack"},
            "title": {"type": "string"},
            "subtitle": {"type": "string"},
            "tabs": {"type": "array", "minItems": 2, "maxItems": 5, "items": {
                "type": "object", "properties": {
                    "screen": {"$ref": "#/$defs/ref"}, "label": {"type": "string"}, "icon": {"$ref": "#/$defs/symbol"}},
                "required": ["screen", "label", "icon"], "additionalProperties": False}},
            "body": {"type": "array", "items": {"$ref": "#/$defs/ui"}},
            "toolbar": {"type": "array", "items": {"$ref": "#/$defs/button_item"}},
            "on_open": {"$ref": "#/$defs/actions"},
            "orientation": {"enum": ["any", "portrait", "landscape"]}},
            "additionalProperties": False},
        "node": {"type": "object", "required": ["type"],
                 # ext. で始まる型は、後から足した部品（brood-module/1）。設定はその部品が自分で確かめる
                 "properties": {"type": {"anyOf": [{"enum": node_types}, {"type": "string", "pattern": r"^ext\.[a-z][a-z0-9_]*$"}]}},
                 "allOf": [{"if": {"properties": {"type": {"const": n}}},
                            "then": {"$ref": f"#/$defs/cfg.{n}"}} for n in node_types]},
        "ui": {"type": "object", "required": ["type"],
               "properties": {"type": {"enum": ui_types}},
               "allOf": [{"if": {"properties": {"type": {"const": n}}},
                          "then": {"$ref": f"#/$defs/cfg.{n}"}} for n in ui_types]},
    }
    for n in names:
        defs[f"cfg.{n}"] = cfg_schema(n, CAT[n])
        if CAT[n].get("desc"):
            defs[f"cfg.{n}"]["description"] = CAT[n]["desc"]

    schema = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://brood.local/spec/app-definition.schema.json",
        "title": "土台アプリ 小アプリ定義（brood/1）",
        "description": "BLOCKS.md の中核・拡張の部品だけを使える。色・大きさ・フォントはデザイン基盤が決めるので書けない。この JSON は spec/tools/gen.py が blocks.yaml から作る。",
        "type": "object",
        "required": ["spec", "meta", "screens"],
        "additionalProperties": False,
        "properties": {
            "spec": {"const": "brood/1"},
            "meta": {"type": "object", "additionalProperties": False,
                     "required": ["id", "name", "version", "icon", "accent"],
                     "properties": {
                         "id": {"type": "string", "pattern": r"^[a-z][a-z0-9_-]{1,31}$"},
                         "name": {"type": "string", "minLength": 1, "maxLength": 20},
                         "version": {"type": "integer", "minimum": 1},
                         "icon": {"$ref": "#/$defs/symbol"},
                         "accent": {"enum": ACCENTS, "description": "デザイン基盤のパレットから選ぶ"},
                         "description": {"type": "string", "maxLength": 200},
                         "locale": {"type": "string", "default": "ja-JP"},
                         "permissions": {"type": "array", "items": {"$ref": "#/$defs/permission"}},
                         "entry": {"$ref": "#/$defs/ref"},
                         "entry_points": {"type": "object", "propertyNames": {"pattern": ID},
                                          "additionalProperties": {"type": "object", "properties": {
                                              "screen": {"$ref": "#/$defs/ref"}, "do": {"$ref": "#/$defs/actions"},
                                              "label": {"type": "string"}, "intent": {"type": "boolean"},
                                              "phrase": {"type": "string"}}, "additionalProperties": False}},
                         "orientation": {"enum": ["any", "portrait", "landscape"], "default": "portrait"},
                         "privacy": {"type": "object", "additionalProperties": False, "properties": {
                             "lock": {"type": "boolean", "default": False},
                             "relock_after": {"$ref": "#/$defs/dur"},
                             "shield": {"type": "boolean", "default": False},
                             "notification_content": {"enum": ["full", "generic"], "default": "full"},
                             "cloud_ai": {"enum": ["never", "ask", "allow"], "default": "ask"},
                             "recording_deny": {"type": "array", "items": {"enum": [
                                 "camera", "audio", "imu", "location", "touch", "screen"]}}}}}},
            "settings": {"type": "object", "propertyNames": {"pattern": ID},
                         "additionalProperties": {"$ref": "#/$defs/setting"}},
            "data": {"type": "object", "additionalProperties": False, "properties": {
                "tables": {"type": "object", "propertyNames": {"pattern": ID}, "additionalProperties": {
                    "type": "object",
                    "properties": {"_pk": {"type": "array", "items": {"$ref": "#/$defs/ident"}},
                                   "_plain": {"type": "boolean"}},
                    "patternProperties": {ID: {"$ref": "#/$defs/column"}},
                    "additionalProperties": False}},
                "indexes": {"type": "array", "items": {"type": "string"}},
                "search": {"type": "object", "propertyNames": {"pattern": ID}, "additionalProperties": {
                    "type": "object", "required": ["table", "columns"], "additionalProperties": False,
                    "properties": {"table": {"$ref": "#/$defs/ident"},
                                   "columns": {"type": "object", "additionalProperties": {"type": "number"}},
                                   "tokenizer": {"enum": ["trigram", "unicode61"], "default": "trigram"},
                                   "where": {"type": "string"}}}},
                "packs": {"type": "object", "propertyNames": {"pattern": ID}, "additionalProperties": {
                    "type": "string", "pattern": r"^shared/[a-z0-9_/-]+(@[A-Za-z0-9_.]+)?$"}},
                "seed": {"type": "object", "propertyNames": {"pattern": ID}, "additionalProperties": {
                    "anyOf": [{"type": "array", "items": {"$ref": "#/$defs/free_obj"}},
                              {"type": "string", "pattern": r"^pack:[a-z][a-z0-9_]*$"}]}},
                "files": {"type": "object", "propertyNames": {"pattern": ID}, "additionalProperties": {
                    "type": "object", "additionalProperties": False, "properties": {
                        "keep_local": {"$ref": "#/$defs/dur"}, "offload": {"type": "boolean"},
                        "sync": {"type": "boolean", "default": True},
                        "protection": {"enum": ["until_first_unlock", "complete"]}}}},
                "sync": {"type": "object", "additionalProperties": False, "properties": {
                    "to_pc": {"type": "boolean", "default": True},
                    "when": {"type": "array", "items": {"enum": ["wifi", "charging", "tailscale", "nightly"]}},
                    "encrypt": {"type": "boolean", "default": False},
                    "except": {"type": "array", "items": {"$ref": "#/$defs/ident"}}}},
                "retention": {"type": "object", "propertyNames": {"pattern": ID},
                              "additionalProperties": {"$ref": "#/$defs/dur"}}}},
            "nodes": {"type": "object", "propertyNames": {"pattern": ID},
                      "additionalProperties": {"$ref": "#/$defs/node"}},
            "screens": {"type": "object", "minProperties": 1, "propertyNames": {"pattern": ID},
                        "additionalProperties": {"$ref": "#/$defs/screen"}},
            "rules": {"type": "array", "items": {
                "type": "object", "required": ["when", "do"], "additionalProperties": False,
                "properties": {
                    "id": {"$ref": "#/$defs/ident"},
                    "when": {"anyOf": [
                        {"$ref": "#/$defs/event"},
                        {"type": "array", "items": {"$ref": "#/$defs/event"}},
                        {"type": "object", "additionalProperties": False, "properties": {
                            "at": {"type": "string", "pattern": r"^([01][0-9]|2[0-3]):[0-5][0-9]$|^\$\{.*\}$"},
                            "days": {"type": "array", "items": {"enum": ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]}},
                            "every": {"$ref": "#/$defs/dur"},
                            "via": {"enum": ["notification", "background"], "default": "notification"},
                            "requires": {"type": "array", "items": {"enum": ["charging", "network", "wifi"]}}}}]},
                    "if": {"type": "string"},
                    "do": {"$ref": "#/$defs/actions"}}}},
            "assets": {"type": "object", "description": "作るときに PC が生成する絵（{名前: {prompt, style, aspect}}）。画面では \"asset:名前\" で使う。絵は定義の大きさの予算に数えない（長辺 768px の webp で別に配る）",
                       "maxProperties": 8, "propertyNames": {"pattern": "^[a-z][a-z0-9_]*$"},
                       "additionalProperties": {"type": "object", "required": ["prompt"], "additionalProperties": False, "properties": {
                           "prompt": {"type": "string", "minLength": 8, "maxLength": 400},
                           "style": {"enum": ["illustration", "photo", "icon", "sketch"], "default": "illustration"},
                           "aspect": {"enum": ["1:1", "4:3", "3:4", "16:9"], "default": "1:1"},
                           "alt": {"type": "string", "maxLength": 60},
                           "src": {"type": "string", "pattern": "^/out/gen/images/[0-9a-f]{16}\\.webp$", "description": "配置の時に PC が入れる（書かない）"}}}},
            "scripts": {"type": "object", "description": "逃げ道のスクリプト本体（proc.script の code から参照）。予算に数える",
                        "additionalProperties": {"type": "string", "maxLength": 4096}},
            "tests": {"type": "array", "description": "録画での試験。定義の大きさの予算には数えない", "items": {
                "type": "object", "required": ["id", "expect"], "additionalProperties": False,
                "properties": {
                    "id": {"type": "string", "pattern": r"^[A-Za-z0-9_-]+$"},
                    "recording": {"type": "string", "pattern": r"^rec://\S+$"},
                    "synthetic": {"type": "string"},
                    "window": {"type": "string"},
                    "replay": {"type": "array", "items": {"$ref": "#/$defs/ref"}},
                    "fake": {"type": "array", "items": {"$ref": "#/$defs/ref"}},
                    "expect": {"anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}]},
                    "gate": {"type": "boolean", "default": True,
                             "description": "true なら落ちたら配置しない"}}}}},
        "$defs": defs,
    }
    return schema


def tables_md():
    out = []
    layers = [("input", "入力"), ("proc", "処理"), ("output", "出力"), ("data", "データ"),
              ("ctrl", "制御"), ("ui", "画面"), ("recipe", "レシピ（上位部品）")]
    tier_ja = {"core": "中核", "ext": "拡張", "later": "後回し"}
    for lay, ja in layers:
        out.append(f"\n### {ja}（`{lay}.*`）\n")
        out.append("| 部品 | 区分 | 説明 | 入力ポート | 出力ポート | 設定値（型=既定値、! は必須） | ペルソナ | iOS | Android |")
        out.append("|---|---|---|---|---|---|---|---|---|")
        items = [(n, b) for n, b in CAT.items() if n.split(".")[0] == lay]
        order = {"core": 0, "ext": 1, "later": 2}
        items.sort(key=lambda x: order[x[1]["tier"]])
        for n, b in items:
            tier = tier_ja[b["tier"]]
            if n in ("proc.script", "ui.free_screen"):
                tier = "中核（逃げ道）"
            ins = ", ".join(f"{k}:{v}" for k, v in (b.get("in") or {}).items()) or "—"
            outs = ", ".join(f"{k}:{v}" for k, v in (b.get("out") or {}).items()) or "—"
            cfg = "<br>".join(f"`{k}: {v}`" for k, v in (b.get("cfg") or {}).items()) or "—"
            if b["tier"] == "later":
                ins = outs = cfg = "（初版では決めない）"
            p = ",".join(f"{x:02d}" for x in b.get("p", [])) or "—"
            cfg = cfg.replace("|", "\\|")
            out.append(f"| `{n}` | {tier} | {b.get('desc','')} | {ins} | {outs} | {cfg} | {p} | {b.get('ios','')} | {b.get('android','')} |")
    counts = {}
    for n, b in CAT.items():
        counts.setdefault((n.split(".")[0], b["tier"]), 0)
        counts[(n.split(".")[0], b["tier"])] += 1
    return "\n".join(out), counts


if __name__ == "__main__":
    schema = build_schema()
    (ROOT / "app-definition.schema.json").write_text(
        json.dumps(schema, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    md, counts = tables_md()
    bm = ROOT.parent / "docs" / "blocks.md"
    if bm.exists():
        doc = bm.read_text(encoding="utf-8")
        doc = re.sub(r"<!-- BEGIN:blocks -->.*<!-- END:blocks -->",
                     lambda _: "<!-- BEGIN:blocks -->\n" + md + "\n<!-- END:blocks -->", doc, flags=re.S)
        bm.write_text(doc, encoding="utf-8")
    print("schema written; counts:", counts)
