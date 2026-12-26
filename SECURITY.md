# Security & Local-First Privacy Policy

## Local-First & No Middleware Telemetry

Token Manager is designed to run locally on your machine without a Token Manager backend or telemetry collector:

1. **No Middleware Server**: Text compression, Agent Code Distillation, Log Distillation, Media pre-sampling command generation, and Antigravity lifecycle hooks execute locally in Node.js.
2. **Direct Provider Requests Only**: When you invoke the optional Multi-AI Proxy (`/v1/chat/completions`, `/api/gateway/chat`) or `tm_multi_ai_call`, your prompt and API key are sent directly from your machine to the official endpoint of the AI provider you select (Google Gemini, OpenAI, Anthropic, or DeepSeek). API keys are not written to disk.
3. **Local State & Hardening**:
   - Local usage telemetry is stored only in `~/.token-manager/state.json` (or `$PLUGIN_DATA`) using exclusive lockfiles (`wx`) and atomic temp-file renames to prevent concurrent write races (CWE-367).
   - Mutating HTTP routes enforce localhost `Origin` checks to defend against cross-site browser requests.
   - Gateway endpoints (`/api/gateway/chat`, `/v1/chat/completions`) run in explicit non-privileged `data_only_no_tools` completion mode with immutable server-owned system profiles, centralized OWASP-LLM01 prompt boundary validation (`validateUntrustedGatewayInput` + `<untrusted_user_input>` delimiters + client pre-flight checks), and OWASP-LLM02 sensitive output redaction (`redactSensitiveOutput`).
4. **Fail-Open Hook Behavior**: Antigravity lifecycle hooks are designed to catch errors and fail open so your workflow is not unexpectedly interrupted.
5. **Open-Source Auditability**: All engines (`src/core/`), hooks (`.agents/plugins/token-manager/hooks/`), and the MCP server (`.agents/plugins/token-manager/mcp/server.mjs`) are open-source under the MIT License.

## Reporting a Vulnerability

Please open a private security advisory on GitHub before public disclosure. Do not post API keys, `.env` files, or credentials in public issues or pull requests.
