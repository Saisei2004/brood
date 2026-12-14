// MCP サーバー（stdio）。Claude Code の設定から `node <このファイル>` で起動される。
// 標準出力は MCP の通信専用なので、ログは標準エラーと pc-server/logs/mcp-*.log に書く。
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig, makeLogger } from './config.mjs';
import { callTool, makeTools } from './tools.mjs';

const cfg = loadConfig();
const log = makeLogger(cfg, 'mcp', { stderrOnly: true });
const server = new McpServer({ name: 'brood-pc', version: '0.1.0' }, {
  instructions: '土台アプリ（iPhone の小アプリ = YAML の定義 1 枚）を PC から作る・試す・配る道具。' +
    '流れ: blocks_search で部品を選ぶ → app_get で最新を読む → 直した全文を app_put（base_version 付き）→ app_diff で確かめる → test_run で録画の試験 → deploy。' +
    '録画は recordings_list / recording_get、足りないデータは request_capture でスマホに頼む。' +
    '部品で作れない物はコード小アプリ（brood-bundle/1。HTML・JS のフォルダ＋brood.json、端末と外の機能は window.brood の橋だけ）: bundle_check → bundle_put → bundle_deploy。' +
    '同じ不足が続く時は部品を足す（module_put → module_deploy）。外の機能は service_call、共有は share_start、ネットワークの外へは cloudrun_deploy。Slack からの頼みは requests_list。',
});
for (const t of makeTools(cfg)) {
  server.registerTool(t.name, { description: t.description, inputSchema: t.schema }, async (args) => {
    const r = await callTool(t, args);
    log(t.name, r.isError ? 'NG' : 'OK');
    return r;
  });
}
await server.connect(new StdioServerTransport());
log(`MCP 起動 保存先 ${cfg.store}`);
