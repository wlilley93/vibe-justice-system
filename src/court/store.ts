// §11.4: PrecedentStore over .justice/. From M11, ordinal allocation and standing
// go through the kernel book (§21.6); pre-M11 max+1 scan retained as interim.
import fs from "node:fs";
import {resolveProjectionKey,projectionKeyAliases} from '../publication/projectionRuntime.js';
import path from "node:path";
import { justice } from "../paths.js";
import { judgmentDir } from "../jurisdiction.js";
import { assertRecordReadable, filingTransaction } from './transaction.js';
import type {Update} from '../publication/permit.js';
import {assertOpinionLength} from './opinion.js';

export interface Ruling {
  citation: string; court: string; questionKey: string; caseId: string;
  date: string; status: string; file: string;
  question?: string; facts?: string; ruling?: string; reasoning?: string;
  /** Written by fileRuling; recovered by precedent/search.ts, which is the only reader. */
  lawApplied?: string[];
  execution?: { packetHash?: string; trace?: string; intake?: string; method?: string; procedure?: string; model?: string; verified?: boolean;
    publication?: {update:Update;decision:'permit'|'deny'} };
}

// NB the filename. An earlier mechanical const->function refactor rewrote every bare
// `INDEX` token to `INDEX()`, including the one INSIDE this string literal, so reader and
// writer both used ".justice/INDEX().md" — consistently, and therefore silently. The
// citator is the memo table res judicata is built on; a silent second copy of it is the
// worst possible thing to get wrong quietly. test/citator.test.ts now asserts the book and
// the index agree, which would have caught this the moment it happened.
const INDEX = () => justice("INDEX.md");

export function readIndex(): Ruling[] {
  assertRecordReadable();
  if (!fs.existsSync(INDEX())) return [];
  return parseIndex(fs.readFileSync(INDEX(), "utf8"));
}

/** Pure reader shared by live court access and migration verification. */
export function parseIndex(source:string):Ruling[] {
  const rows: Ruling[] = [];
  for (const line of source.split("\n")) {
    const m = line.match(/^\|\s*\[([^\]]+)\]\s+([A-Z][A-Z0-9]*)\s+(\d+)\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|/);
    if (!m) continue;
    rows.push({
      citation: `[${m[1]}] ${m[2]} ${m[3]}`, court: m[4].trim(), questionKey: m[5].trim(),
      caseId: "", date: "", status: "standing", file: m[6].trim()
    });
  }
  return rows;
}

export function courtKeyAliases(questionKey:string):string[] {
  return projectionKeyAliases(questionKey,readIndex().map(r=>r.questionKey));
}

export function canonicalCourtKey(questionKey:string):string {
  return resolveProjectionKey(questionKey,readIndex().map(r=>r.questionKey));
}

export function lookup(questionKey: string): Ruling | null {
  const index=readIndex();
  const canonical=resolveProjectionKey(questionKey,index.map(r=>r.questionKey));
  const rows = index.filter(r => r.questionKey === canonical);
  for (const r of rows.reverse()) {
    const j = readJudgment(r.file);
    if (j && j.status.startsWith("standing")) return { ...r, ...j };
  }
  return null;
}

export function readJudgment(file: string): Ruling | null {
  assertRecordReadable();
  const p = justice(file);
  if (!fs.existsSync(p)) return null;
  return parseJudgment(fs.readFileSync(p, "utf8"),file);
}

/** Decode the same payload used by live exact lookup, without changing roots. */
export function parseJudgment(src:string,file:string):Ruling|null {
  const fm = src.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) return null;
  const get = (k: string) => fm[1].match(new RegExp(`^${k}:\\s*"?([^"\\n]+)"?`, "m"))?.[1]?.trim() ?? "";
  const section = (h: string) => src.match(new RegExp(`## ${h}\\n([\\s\\S]*?)(?=\\n## |$)`))?.[1]?.trim() ?? "";
  // New records keep an unambiguous copy: headings inside submitted prose cannot
  // masquerade as the court's ruling or overwrite its execution metadata.
  const encoded = get('payload');
  const payload = encoded ? JSON.parse(Buffer.from(encoded,'base64').toString('utf8')) as FileRulingInput : null;
  return {
    citation: get("citation"), court: get("court"), questionKey: get("questionKey"),
    caseId: get("caseId"), date: get("date"), status: get("status"), file,
    question: payload?.question ?? section("Question"), facts: payload?.facts ?? section("Facts"), ruling: payload?.ruling ?? section("Ruling"),
    reasoning: payload?.reasoning ?? section("Reasoning"),
    lawApplied: payload?.lawApplied ?? section('Law applied').split('\n').map(s=>s.replace(/^-\s*/, '')).filter(Boolean),
    execution: payload?.execution,
  };
}

export interface FileRulingInput {
  question: string; facts: string; ruling: string; reasoning: string; lawApplied: string[];
  execution?: Ruling['execution'];
}

export interface Allocator {
  // returns citation like "[2026] VPS 7"; from M11 this is kernel enactment (§21.6)
  allocate(court: string, questionKey: string, caseId: string): Promise<string>;
}

export function interimAllocator(courtCode: string): Allocator {
  return {
    async allocate() {
      const rows = readIndex();
      const year = new Date().getFullYear();
      // Each citation series counts on its own (one citator, many jurisdictions).
      const max = rows
        .map(r => r.citation.match(/^\[(\d+)\]\s+(\S+)\s+(\d+)$/))
        .filter((m): m is RegExpMatchArray => !!m && m[2] === courtCode)
        .reduce((a, m) => Math.max(a, Number(m[3])), 0);
      return `[${year}] ${courtCode} ${max + 1}`;
    }
  };
}

export async function fileRuling(
  alloc: Allocator, court: "first-instance" | "appeals-court" | "supreme-court" | "recorded",
  questionKey: string, caseId: string, input: FileRulingInput
): Promise<Ruling> {
  questionKey=canonicalCourtKey(questionKey);
  if (!questionKey || /[\r\n|"\\]/.test(questionKey)) throw new Error('Question key contains record delimiters');
  if (/[\r\n]/.test(caseId)) throw new Error('Invalid matter identifier');
  assertOpinionLength(input);
  const payload = Buffer.from(JSON.stringify(input)).toString('base64');
  return filingTransaction(async () => {
  const citation = await alloc.allocate(court, questionKey, caseId);
  const nnn = citation.match(/(\d+)$/)![1].padStart(3, "0");
  const slug = questionKey.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 48);
  const rel = path.join(judgmentDir(court, citation.match(/^\[\d+\]\s+(\S+)\s+\d+$/)![1]), `${nnn}-${slug}.md`);
  const date = new Date().toISOString().slice(0, 10);
  const body = `---
citation: "${citation}"
court: ${court}
questionKey: "${questionKey}"
caseId: ${caseId}
date: ${date}
status: standing
payload: ${payload}
---
## Question
${input.question}

## Facts
${input.facts}

## Ruling
${input.ruling}

## Reasoning
${input.reasoning}

## Law applied
${input.lawApplied.map(l => "- " + l).join("\n")}
`;
  fs.mkdirSync(path.dirname(justice(rel)), { recursive: true });
  fs.writeFileSync(justice(rel), body);
  if (!fs.existsSync(INDEX()))
    fs.writeFileSync(INDEX(), "# Citator\n\n| Citation | Court | Question key | File |\n|---|---|---|---|\n");
  fs.appendFileSync(INDEX(), `| ${citation} | ${court} | ${questionKey} | ${rel} |\n`);
  return { citation, court, questionKey, caseId, date, status: "standing", file: rel, ...input };
  });
}

export function markOverturned(citation: string, byCitation: string): void {
  const row = readIndex().find(r => r.citation === citation);
  if (!row) throw new Error(`citation not found: ${citation}`);
  const p = justice(row.file);
  const src = fs.readFileSync(p, "utf8");
  fs.writeFileSync(p, src.replace(/^status: standing$/m, `status: overturned:${byCitation}`));
}

/** Record that a later ruling supersedes an earlier one. In full: status becomes `superseded:<by>`.
 * In part: the ruling stays standing and gains a `## Superseded in part` entry naming the part and the later ruling.
 * Idempotent; never rewrites the original ruling text. */
export function markSuperseded(citation: string, byCitation: string, part?: string): { changed: boolean } {
  const row = readIndex().find(r => r.citation === citation);
  if (!row) throw new Error(`citation not found: ${citation}`);
  if (!readIndex().some(r => r.citation === byCitation)) throw new Error(`citation not found: ${byCitation}`);
  if (citation === byCitation) throw new Error("A ruling cannot supersede itself");
  const p = justice(row.file);
  let src = fs.readFileSync(p, "utf8");
  if (!part) {
    if (new RegExp(`^status: superseded:${byCitation.replace(/[[\]]/g, "\\$&")}$`, "m").test(src)) return { changed: false };
    if (!/^status: standing$/m.test(src)) throw new Error(`${citation} is not standing`);
    fs.writeFileSync(p, src.replace(/^status: standing$/m, `status: superseded:${byCitation}`));
    return { changed: true };
  }
  if (/[\r\n]/.test(part)) throw new Error("The superseded part must be one line");
  const entry = `- ${part} — superseded by ${byCitation}`;
  if (src.includes(entry)) return { changed: false };
  if (!/\n## Superseded in part\n/.test(src)) src = src.replace(/\n*$/, "\n\n## Superseded in part\n");
  fs.writeFileSync(p, src.replace(/\n*$/, "\n") + entry + "\n");
  return { changed: true };
}
