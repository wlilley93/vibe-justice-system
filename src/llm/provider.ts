// LLM provider interface + factory (§8.1). Every call logged to cases/<id>/llm.log.jsonl.
import { codeOverride } from "../jurisdiction.js";
import {CodexConfigSchema,type CodexConfig} from "./codexServer.js";
import fs from "node:fs";
import path from "node:path";
import {FallbackModelSchema,type ProviderIdentity} from "./modelIdentity.js";
import { configFile, R } from "../paths.js";
import { PolicySchema, type Policy } from '../adjudication/types.js';

export interface CompleteReq {
  promptName: string; caseId: string; system: string; user: string; maxTokens?: number;
}
export interface LLMProvider {
  complete(req: CompleteReq): Promise<string>;
  readonly identity?: ProviderIdentity;
  /** Operational measurements only; never part of model identity or authority. */
  readonly timing?: { protocolSetupMs:number; turnMs:number; cleanupMs:number; totalMs:number };
}

export interface Config {
  provider: "auto" | "cli" | "api" | "mock" | "codex" | "dispatch";
  court?: { roleModel: string; roleEffort: string; researcherModel: string; researcherEffort: string };
  codex?: CodexConfig;
  /** Jellytot: Sol workers through agent-dispatch (non-Lexby scopes). */
  dispatch?: import("./dispatchProvider.js").DispatchConfig;
  /** Jellytot scope metadata. leanAndGate:false files citations without Lean (Lexby keeps Lean). */
  jellytot?: { scope?: string; leanAndGate?: boolean; sharedLaw?: string; readableJudgments?: string; clerkModel?: string };
  model: string; traditionalFallbackModel?: string; ensembleK: number; maxJsonRepairs: number; maxProofRepairs: number;
  roundtripThreshold: string; ensembleThreshold: number; leanTimeoutMs: number;
  citationCourtCode: string;
  jev?: { model: string; mode: 'shadow' | 'auto'; policy: Policy };
  prover: { enabled: boolean; backend: string; model: string; endpoint: string; attempts: number; temperature: number; timeoutMsPerAttempt: number; maxTokens: number; allowNativeDecide?: boolean };
}

export function loadConfig(): Config {
  const p = configFile();
  const cfg = JSON.parse(fs.readFileSync(p, "utf8"));
  if (process.env.VJS_PROVIDER) cfg.provider = process.env.VJS_PROVIDER;
  if (process.env.VJS_MOCK_LLM === "1") cfg.provider = "mock";
  if (cfg.traditionalFallbackModel !== undefined) {
    cfg.traditionalFallbackModel=FallbackModelSchema.parse(cfg.traditionalFallbackModel);
    if(cfg.traditionalFallbackModel===cfg.model||!["auto","cli","mock"].includes(cfg.provider))throw new Error("Refusal fallback requires a distinct pinned CLI model");
  }
  if (cfg.provider === "codex") cfg.codex = CodexConfigSchema.parse(cfg.codex);
  // One court, many jurisdictions: new filings take the selected jurisdiction's series.
  const series = codeOverride(); if (series) cfg.citationCourtCode = series;
  if (cfg.jev) {
    if (typeof cfg.jev.model !== 'string' || !['shadow','auto'].includes(cfg.jev.mode)) throw new Error('Invalid Jev configuration');
    cfg.jev.policy = PolicySchema.parse(cfg.jev.policy ?? {});
  }
  return cfg;
}

function logCall(caseId: string, promptName: string, provider: string, ms: number, chars: number, identity?:LLMProvider['identity'], timing?:LLMProvider['timing']) {
  try {
    // One log for the jurisdiction. A court has matters, not cases, and a matter may
    // outlive any one of them, so the log is keyed by matter in the line rather than
    // by directory.
    fs.mkdirSync(R(".court", "runtime"), { recursive: true });
    const f = R(".court", "runtime", "bench.log.jsonl");
    fs.appendFileSync(f, JSON.stringify({ matter: caseId, promptName, provider, identity, timing, ms, chars, at: new Date().toISOString() }) + "\n");
  } catch { /* case dir may not exist in unit tests */ }
}

/**
 * Record the completion itself, not just that one happened.
 *
 * `llm.log.jsonl` holds only {promptName, provider, ms, chars} — metadata. So a MOCK run
 * can show what the model said (the fixtures hold it) while a LIVE run cannot, which is
 * backwards: the live run is the one whose reasoning nobody has seen. Writing each
 * completion in the same shape as `fixtures/llm/*` fixes that and buys something else for
 * free — a live run becomes its own fixture set, so it can be replayed deterministically
 * with VJS_FIXTURES pointed at it.
 *
 * Privacy, stated rather than assumed: instances carry real personal data (a CV), and the
 * prompts that reason about them carry it too. This directory inherits that sensitivity.
 * It is written inside the case dir, which is already where that data lives.
 */
function recordCompletion(caseId: string, promptName: string, provider: string, text: string, identity?:LLMProvider['identity']) {
  try {
    const dir = R(".court", "runtime", "opinions", Buffer.from(caseId || "adhoc").toString("base64url"));
    fs.mkdirSync(dir, { recursive: true });
    // Same envelope as fixtures/llm/*.json so the mock provider can replay it unchanged.
    fs.writeFileSync(path.join(dir, `${promptName}.json`),
      JSON.stringify({ text, provider, identity, at: new Date().toISOString() }, null, 2));
  } catch { /* never let instrumentation fail a case */ }
}

export function withLogging(p: LLMProvider, name: string): LLMProvider {
  return {
    get identity(){return p.identity;},
    get timing(){return p.timing;},
    async complete(req) {
      const t0 = Date.now();
      const out = await p.complete(req);
      logCall(req.caseId, req.promptName, name, Date.now() - t0, out.length,p.identity,p.timing);
      // Mock runs already have their content on disk under fixtures/; re-recording it would
      // duplicate the corpus without adding a fact.
      if (name !== "mock") recordCompletion(req.caseId, req.promptName, name, out,p.identity);
      return out;
    }
  };
}

export async function getProvider(cfg: Config): Promise<LLMProvider> {
  const kind = cfg.provider;
  if(cfg.traditionalFallbackModel!==undefined){
    FallbackModelSchema.parse(cfg.traditionalFallbackModel);
    if(cfg.traditionalFallbackModel===cfg.model||!["auto","cli","mock"].includes(kind))throw new Error("Refusal fallback requires a distinct pinned CLI model");
  }
  if (kind === "codex") return withLogging((await import("./codexServer.js")).codexServerProvider(cfg.model,CodexConfigSchema.parse(cfg.codex)), "codex");
  if (kind === "dispatch") return withLogging((await import("./dispatchProvider.js")).dispatchProvider(cfg.model,cfg.dispatch), "dispatch");
  if (kind === "mock") return withLogging((await import("./mock.js")).mockProvider(), "mock");
  if (kind === "cli") return withLogging((await import("./claudeCli.js")).cliProvider(cfg.model,cfg.traditionalFallbackModel), "cli");
  if (kind === "api") return withLogging((await import("./anthropicApi.js")).apiProvider(cfg), "api");
  // auto
  const { hasCli, cliProvider } = await import("./claudeCli.js");
  if (await hasCli()) return withLogging(cliProvider(cfg.model,cfg.traditionalFallbackModel), "cli");
  if (cfg.traditionalFallbackModel)throw new Error("Configured CLI refusal fallback unavailable");
  if (process.env.ANTHROPIC_API_KEY) return withLogging((await import("./anthropicApi.js")).apiProvider(cfg), "api");
  throw Object.assign(new Error("no LLM provider available (no claude CLI, no ANTHROPIC_API_KEY); use VJS_MOCK_LLM=1"), { code: 5 });
}
