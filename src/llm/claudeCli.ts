// §8.2: claude CLI provider.
import { execa } from "execa";
import type { LLMProvider } from "./provider.js";

export async function hasCli(): Promise<boolean> {
  try { await execa("claude", ["--version"], { timeout: 15000 }); return true; } catch { return false; }
}

export function cliProvider(): LLMProvider {
  return {
    async complete(req) {
      // This interface is a completion provider, not an autonomous coding agent.
      // Never grant a judge tools, repository instructions, hooks or MCP servers.
      // Older CLIs that lack these controls fail closed; no unrestricted retry.
      const r = await execa("claude", ["--safe-mode", "--tools", "", "--strict-mcp-config",
        "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence",
        "--system-prompt", req.system, "-p", "--output-format", "json"], { input:req.user, timeout: 300000 });
      const envelope=JSON.parse(r.stdout);
      if(envelope.is_error===true||typeof envelope.result!=='string')throw new Error('CLI completion provider failed');
      return envelope.result;
    }
  };
}
