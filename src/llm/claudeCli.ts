// §8.2: claude CLI provider.
import { execa } from "execa";
import {FallbackModelSchema,RefusalFallbackSchema,validateCliFallback,type ProviderIdentity} from "./modelIdentity.js";
import type { LLMProvider } from "./provider.js";

export async function hasCli(): Promise<boolean> {
  try { await execa("claude", ["--version"], { timeout: 15000 }); return true; } catch { return false; }
}

export function cliProvider(model?:string,fallbackModel?:string): LLMProvider {
  if(fallbackModel!==undefined){FallbackModelSchema.parse(fallbackModel);if(!model||model===fallbackModel)throw new Error('Invalid refusal fallback configuration');}
  const identity:ProviderIdentity={provider:'cli',requestedModel:model??'',observedModels:[]};
  return {
    identity,
    async complete(req) {
      // This interface is a completion provider, not an autonomous coding agent.
      // Never grant a judge tools, repository instructions, hooks or MCP servers.
      // Older CLIs that lack these controls fail closed; no unrestricted retry.
      const r = await execa("claude", ["--safe-mode", "--tools", "", "--strict-mcp-config",
        "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence",
        ...(model?["--model",model]:[]),
        "--system-prompt", req.system, "-p", "--output-format", fallbackModel?"stream-json":"json", ...(fallbackModel?["--verbose"]:[])], { input:req.user, timeout: 300000 });
      // Reset route evidence on every response; a previous fallback must not
      // authorize a later unexplained model substitution.
      delete identity.finalModel;delete identity.refusalFallback;
      let envelope;
      if(fallbackModel){
        const events=r.stdout.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
        const results=events.filter(e=>e.type==='result');
        if(results.length!==1||events.at(-1)!==results[0]||results[0].subtype!=='success')throw new Error('Invalid CLI completion stream');
        envelope=results[0];
        const assistants=events.filter(e=>e.type==='assistant');
        identity.finalModel=assistants.at(-1)?.message?.model;
        const routes=events.filter(e=>e.type==='system'&&e.subtype==='model_refusal_fallback');
        if(routes.length>1)throw new Error('Unsupported CLI fallback chain');
        if(routes.length){
          const route=routes[0];
          if(route.direction!=='retry'||route.scope!=='session')throw new Error('Unsupported CLI fallback event');
          identity.refusalFallback=RefusalFallbackSchema.parse({from:route.original_model,to:route.fallback_model,trigger:route.trigger,category:route.api_refusal_category});
          const index=events.indexOf(route);
          const before=events.slice(0,index).filter(e=>e.type==='assistant'),after=events.slice(index+1).filter(e=>e.type==='assistant');
          if(!after.length||before.some(e=>e.message?.model!==model)||after.some(e=>e.message?.model!==fallbackModel))throw new Error('Unsubstantiated CLI fallback event');
        }
        if(assistants.some(e=>![model,fallbackModel].includes(e.message?.model)))throw new Error('Unexpected CLI assistant model');
      }else envelope=JSON.parse(r.stdout);
      if(envelope.is_error===true||typeof envelope.result!=='string')throw new Error('CLI completion provider failed');
      identity.observedModels=envelope.modelUsage&&typeof envelope.modelUsage==='object'&&!Array.isArray(envelope.modelUsage)?Object.keys(envelope.modelUsage).sort():[];
      if(fallbackModel)validateCliFallback(identity,model!,fallbackModel);
      return envelope.result;
    }
  };
}
