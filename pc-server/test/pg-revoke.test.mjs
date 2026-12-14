// 字面の守りをすり抜けたとしても、PGlite では権限で止まる（2026-12-14 のレビューの 3）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createPostgres } from '../src/services/postgres.mjs';

test('PGlite: 小アプリのロールは set_config・query_to_xml・current_setting を実行できない', async () => {
  const store = mkdtempSync(path.join(tmpdir(), 'brood-pg-'));
  const pg = createPostgres({ store, pgUrl: '' });
  await pg.ops.exec('victim', { sql: 'create table if not exists secret (v text)' });
  await pg.ops.exec('victim', { sql: "insert into secret values ('TOP')" });
  await pg.ops.exec('evil', { sql: 'create table if not exists t (v int)' });
  assert.deepEqual((await pg.ops.tables('victim')).tables, ['secret']);
  const { closePools } = await import('../src/services/postgres.mjs');
  await closePools();
  // 同じデータを直接開き、小アプリのロールになって試す（字面の守りを通らない道）
  const db = await PGlite.create(path.join(store, 'pglite'));
  for (const sql of ["select set_config('role','postgres',true)", "select query_to_xml('select * from app_victim.secret',true,true,'')", "select current_setting('data_directory')", "select * from app_victim.secret"]) {
    await assert.rejects(db.transaction(async (t) => { await t.query('set local role brood_app_evil'); await t.query(sql); }), /permission denied/, sql);
  }
  await db.close();
});
