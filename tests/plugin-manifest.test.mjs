import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(root, relPath), 'utf8'));
}

console.log('Verifying dual Antigravity + Gemini CLI Token Manager plugin...');

const pluginJson = readJson('plugin.json');
assert.equal(pluginJson.name, 'token-manager');
assert.equal(pluginJson.displayName, 'Token Manager for Gemini@antigravity');
assert.ok(fs.existsSync(path.join(root, pluginJson.logo)), 'logo asset missing');
assert.deepEqual(pluginJson.skills, ['./skills']);

const geminiExt = readJson('gemini-extension.json');
assert.equal(geminiExt.name, 'token-manager');
assert.equal(geminiExt.version, pluginJson.version);
assert.equal(geminiExt.contextFileName, 'GEMINI.md');
assert.ok(fs.existsSync(path.join(root, geminiExt.contextFileName)), 'GEMINI.md missing');

const mcpConfig = readJson('mcp_config.json');
assert.ok(mcpConfig.mcpServers['token-manager'], 'mcpServers.token-manager missing');
const mcpRel = mcpConfig.mcpServers['token-manager'].args[0].replace('${PLUGIN_ROOT}/', '');
assert.ok(fs.existsSync(path.join(root, mcpRel)), `MCP server missing at ${mcpRel}`);

const gemMcpRel = geminiExt.mcpServers['token-manager'].args[0].replace('${extensionPath}/', '');
assert.equal(gemMcpRel, mcpRel, 'Antigravity and Gemini CLI should point to same MCP server');

for (const cmdRel of [
  'commands/tokenmanager.toml',
  'commands/token-manager.toml',
  'commands/token-manager/status.toml',
  'commands/token-manager/boost.toml',
  'commands/token-manager/budget.toml',
  'commands/token-manager/sync.toml',
]) {
  const txt = fs.readFileSync(path.join(root, cmdRel), 'utf8');
  assert.match(txt, /^description\s*=/m, `${cmdRel} missing description`);
  assert.match(txt, /^prompt\s*=/m, `${cmdRel} missing prompt`);
}

for (const skillRel of ['skills/tokenmanager/SKILL.md', 'skills/token-manager/SKILL.md', 'skills/token-boost/SKILL.md']) {
  const txt = fs.readFileSync(path.join(root, skillRel), 'utf8');
  assert.match(txt, /^---\nname:/, `${skillRel} missing YAML frontmatter`);
}

const child = spawn(process.execPath, [path.join(root, mcpRel)], {
  cwd: root,
  env: { ...process.env, TOKEN_MANAGER_MODE: 'plugin' },
  stdio: ['pipe', 'pipe', 'pipe'],
});

const tools = await new Promise((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => {
    child.kill();
    reject(new Error('MCP server timed out'));
  }, 5000);
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    for (const line of buf.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.id === 2 && msg.result?.tools) {
          clearTimeout(timer);
          child.kill();
          resolve(msg.result.tools.map((t) => t.name));
          return;
        }
      } catch {
        // wait for full line
      }
    }
  });
  child.on('error', (err) => {
    clearTimeout(timer);
    reject(err);
  });
  child.stdin.write(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'verify', version: '1.0' } } }) + '\n'
  );
  child.stdin.write(
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n'
  );
});

const expectedTools = [
  'tm_get_dashboard',
  'tm_set_budget',
  'tm_check_budget',
  'tm_boost_context',
  'tm_log_usage',
  'tm_multi_ai_call',
  'tm_agent_boost',
  'tm_media_boost',
  'tm_sync_modes',
];
for (const name of expectedTools) {
  assert.ok(tools.includes(name), `Missing MCP tool: ${name}`);
}

console.log(`ALL PLUGIN MANIFEST TESTS PASSED! (${tools.length} MCP tools verified)`);
