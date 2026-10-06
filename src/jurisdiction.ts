// Jellytot: one court, many jurisdictions (Will, 6 Oct 2026, 14:55).
//
// A court root may carry a jurisdictions registry (config `jellytot.jurisdictions`, default
// `court/jurisdictions.json`). Each jurisdiction has its own citation series ("D3", "JEL", ...)
// in the court's single citator; the appellate benches sit at the court root. A jurisdiction
// may be `linked`: another court's record, read only through that court's own wrapper.
import fs from "node:fs";
import path from "node:path";
import { R, configFile } from "./paths.js";

export interface Jurisdiction { code: string; folder: string; name?: string; linked?: { wrapper: string; root: string } }
export interface Registry {
  court: string;
  jurisdictions: Record<string, Jurisdiction>;
  /** Citation series of the Supreme Court (rulings bind every jurisdiction). */
  supremeCode: string;
  /** Jurisdiction whose rulings bind every jurisdiction (the organisation). */
  orgKey: string;
}

let current: string | null = null;
export function setJurisdiction(key: string | undefined): void { current = key ? key.toUpperCase() : null; }

function registryFile(): string | null {
  try {
    const cfg = JSON.parse(fs.readFileSync(configFile(), "utf8"));
    const rel = cfg?.jellytot?.jurisdictions;
    if (rel) return path.isAbsolute(rel) ? rel : R(rel);
  } catch { /* no config */ }
  return null;
}

export function registry(): Registry | null {
  const f = registryFile();
  if (!f || !fs.existsSync(f)) return null;
  const r = JSON.parse(fs.readFileSync(f, "utf8"));
  return { court: r.court ?? "court", jurisdictions: r.jurisdictions ?? {}, supremeCode: r.supremeCode ?? "JSC", orgKey: r.orgKey ?? "ORG" };
}

/** The selected jurisdiction key: --jurisdiction, else $VJS_JURISDICTION, else the org. */
export function currentJurisdiction(): string | null {
  const reg = registry();
  if (!reg) return null;
  const k = current ?? (process.env.VJS_JURISDICTION ? process.env.VJS_JURISDICTION.toUpperCase() : reg.orgKey);
  const hit = resolveKey(k, reg);
  if (!hit) throw new Error(`Unknown jurisdiction ${k}; known: ${Object.keys(reg.jurisdictions).join(", ")}`);
  return hit;
}

function resolveKey(k: string, reg: Registry): string | null {
  if (reg.jurisdictions[k]) return k;
  const byCode = Object.entries(reg.jurisdictions).find(([, j]) => j.code.toUpperCase() === k);
  return byCode ? byCode[0] : null;
}

export function jurisdiction(key?: string): (Jurisdiction & { key: string }) | null {
  const reg = registry(); if (!reg) return null;
  const k = key ? resolveKey(key.toUpperCase(), reg) : currentJurisdiction();
  return k ? { key: k, ...reg.jurisdictions[k] } : null;
}

/** Jurisdiction key that owns a citation's series, or null (e.g. Supreme Court series). */
export function jurisdictionOfCitation(citation: string): string | null {
  const reg = registry(); if (!reg) return null;
  const code = citation.match(/^\[\d+\]\s+(\S+)\s+\d+$/)?.[1];
  if (!code) return null;
  return Object.entries(reg.jurisdictions).find(([, j]) => j.code === code)?.[0] ?? null;
}

/** Citation code for new filings: the selected jurisdiction's series, else the config's. */
export function codeOverride(): string | null {
  const j = jurisdiction();
  return j ? j.code : null;
}

/** Relative judgment directory for a court tier and series (single-citator layout). */
export function judgmentDir(court: string, code: string): string {
  return registry() ? path.join("judgments", court, code) : path.join("judgments", court);
}
