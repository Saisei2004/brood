// 本物の MCP の通信（stdio）で道具が見え、呼べることを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { tempConfig } from './helpers.mjs';

const MCP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'mcp.mjs');

test('MCP: 道具の一覧と呼び出し（stdio）', async () => {
  const env = tempConfig();
  const client = new Client({ name: 'test', version: '0' });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [MCP],
    env: { ...process.env, DODAI_STORE: env.cfg.store, DODAI_LOG_DIR: path.join(env.dir, 'logs') }, stderr: 'ignore',
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 15);
    const put = tools.find(t => t.name === 'app_put');
    assert.ok(put.inputSchema.properties.yaml);
    assert.deepEqual(put.inputSchema.required, ['yaml']);

    let r = await client.callTool({ name: 'blocks_search', arguments: { query: '往復 数える' } });
    assert.ok(!r.isError);
    assert.match(r.content[0].text, /proc\.rep_counter/);

    r = await client.callTool({ name: 'request_capture', arguments: { app: 'visual_lens', message: '上からも撮って' } });
    assert.match(r.content[0].text, /"status": "pending"/);

    r = await client.callTool({ name: 'app_get', arguments: { id: 'nothing' } });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /apps_list/);

    r = await client.callTool({ name: 'recording_get', arguments: { id: 'a/b', max_points: 1 } });   // 範囲外は SDK が弾く
    assert.equal(r.isError, true);
  } finally {
    await client.close();
    env.cleanup();
  }
});
