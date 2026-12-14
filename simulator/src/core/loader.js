// アプリ定義（YAML 1.2）を読み、スキーマで検査する。DOM 非依存。
import * as yaml from '../../node_modules/js-yaml/dist/js-yaml.mjs';
import { createValidator } from './schema.js';

let validator = null;
export function setSchema(schema) { validator = createValidator(schema); }

export function parseDefinition(text) {
  const def = yaml.load(text, { schema: yaml.CORE_SCHEMA ?? yaml.DEFAULT_SCHEMA });
  const result = validator ? validator(def) : { ok: true, errors: [] };
  return { def, ...result };
}
export function dumpDefinition(def) { return yaml.dump(def, { lineWidth: 140, flowLevel: 3, noRefs: true }); }
