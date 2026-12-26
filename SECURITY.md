# Security & Zero-Knowledge Privacy Policy

## Zero-Knowledge Guarantee (Local-First)

Token Manager Free Edition is engineered to run **100% locally on your machine**:

1. **No Prompt or Code Collection**: All 5-stage text compression, Agent Code Distillation, Log Distillation, Media pre-sampling, and Antigravity Lifecycle Hooks run deterministically in local Node.js. Your source code and prompts are **never** sent to Token Manager servers.
2. **No API Key Storage**: Provider API keys (Gemini, OpenAI, Anthropic, DeepSeek) are only read from your own local environment variables or per-request headers (`x-provider-api-key`) and forwarded directly to the official provider endpoint you select.
3. **Fail-Open Hook Safety**: All Antigravity lifecycle hooks catch unexpected errors and fail open so your development workflow is never unexpectedly blocked.
4. **Full Code Auditability**: Every line of the compression engine (`src/core/`), hooks (`.agents/plugins/token-manager/hooks/`), and MCP server (`.agents/plugins/token-manager/mcp/server.mjs`) is open-source and auditable under the MIT License.

## Reporting a Vulnerability

Please open a private security advisory on GitHub or contact the maintainer directly before public disclosure. Never commit API keys, `.env` files, or credentials to issues or pull requests.
