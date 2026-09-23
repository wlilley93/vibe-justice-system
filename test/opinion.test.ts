import {it,expect,beforeEach,afterEach,vi} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {root,setRoot} from '../src/paths.js';
import {loadConfig} from '../src/llm/provider.js';
import {firstInstance,appeal} from '../src/court/bench.js';
import {wordCount,opinionWordCount,assertOpinionLength} from '../src/court/opinion.js';
import {fileRuling,lookup} from '../src/court/store.js';
const repository=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const words=(n:number)=>Array(n).fill('word').join(' ');
const short={ruling:'The claim is not established.',reasoning:'The receipt concerns dispatch, not delivery.',lawApplied:['SPEC-LAW']};
let previous:string,dir:string;
beforeEach(()=>{
 previous=root();dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-opinion-'));setRoot(dir);
 fs.mkdirSync(path.join(dir,'.justice'));fs.mkdirSync(path.join(dir,'prompts'));
 for(const file of ['judge-first-instance.md','judge-appeal.md'])fs.copyFileSync(path.join(repository,'prompts',file),path.join(dir,'prompts',file));
 fs.writeFileSync(path.join(dir,'vjs.config.json'),JSON.stringify({provider:'mock',maxJsonRepairs:1}));
});
afterEach(()=>{setRoot(previous);fs.rmSync(dir,{recursive:true,force:true});});
it('counts ruling and reasons together at the exact boundary',()=>{
 expect(wordCount(' \n one\t two\u2003three ')).toBe(3);expect(wordCount('  ')).toBe(0);
 expect(opinionWordCount({ruling:words(75),reasoning:words(75)})).toBe(150);
 expect(()=>assertOpinionLength({ruling:words(75),reasoning:words(75)})).not.toThrow();
 expect(()=>assertOpinionLength({ruling:words(75),reasoning:words(76)})).toThrow('150 words');
});
it('repairs an overlong first-instance opinion without silently truncating it',async()=>{
 const complete=vi.fn().mockResolvedValueOnce(JSON.stringify({...short,reasoning:words(151)})).mockResolvedValueOnce(JSON.stringify(short));
 expect(await firstInstance({complete},loadConfig(),'case',{key:'key',text:'Delivered?',facts:'Original evidence'},'context')).toEqual(short);
 expect(complete).toHaveBeenCalledTimes(2);expect(complete.mock.calls[1][0].user).toContain('at most 150 words');
 expect(complete.mock.calls[1][0].user).toContain('Original evidence');
 expect(complete.mock.calls[1][0].user).toContain('156 words (ruling 5, reasoning 151)');
 expect(complete.mock.calls[1][0].user).toContain('exceeding the limit by 6');
 expect(complete.mock.calls[1][0].user).toContain('60 words for the ruling and 40 for the reasoning');
});
it('rejects persistent overlong model output after the configured repair allowance',async()=>{
 const complete=vi.fn(async()=>JSON.stringify({...short,reasoning:words(151)}));
 await expect(firstInstance({complete},loadConfig(),'case',{key:'key',text:'question',facts:'facts'},'context')).rejects.toThrow('exhausted repairs');
 expect(complete).toHaveBeenCalledTimes(2);
});
it('rejects overlong filing before allocation without touching existing records',async()=>{
 fs.writeFileSync(path.join(dir,'.justice','historical.md'),words(300));
 const allocate=vi.fn(async()=>'[2026] TST 1');
 await expect(fileRuling({allocate},'first-instance','key','case',{...short,question:'question',facts:'facts',reasoning:words(151)})).rejects.toThrow('150 words');
 expect(allocate).not.toHaveBeenCalled();expect(lookup('key')).toBeNull();
 expect(fs.readFileSync(path.join(dir,'.justice','historical.md'),'utf8')).toBe(words(300));
 expect(fs.existsSync(path.join(dir,'.court','filing-journal.json'))).toBe(false);
});
it('preserves full evidence while filing a 150-word opinion',async()=>{
 const evidence=words(1000);
 await fileRuling({allocate:async()=>'[2026] TST 1'},'first-instance','key','case',{question:evidence,facts:evidence,ruling:words(75),reasoning:words(75),lawApplied:[]});
 expect(lookup('key')?.facts).toBe(evidence);expect(lookup('key')?.reasoning).toBe(words(75));
});
it('repairs individual appeal opinions and the final synthesis under the same bound',async()=>{
 const synthesis={upheld:true,ruling:'The original ruling stands.',reasoning:'The grounds do not change the decisive evidence.'};
 const complete=vi.fn().mockResolvedValueOnce(words(151)).mockResolvedValueOnce('A short textual opinion.')
  .mockResolvedValueOnce('A short purposive opinion.').mockResolvedValueOnce('A short practical opinion.')
  .mockResolvedValueOnce(JSON.stringify({...synthesis,reasoning:words(151)})).mockResolvedValueOnce(JSON.stringify(synthesis));
 expect(await appeal({complete},loadConfig(),'case',{citation:'[2026] TST 1',question:'question',ruling:'ruling'},'grounds')).toEqual(synthesis);
 expect(complete.mock.calls[1][0].promptName).toBe('judge-appeal.textualist.repair1');
 expect(complete.mock.calls[5][0].promptName).toBe('judge-appeal.synthesis.repair1');
});
it('stops an appeal when an individual opinion never meets the bound',async()=>{
 const complete=vi.fn(async()=>words(151));
 await expect(appeal({complete},loadConfig(),'case',{citation:'[2026] TST 1',question:'question',ruling:'ruling'},'grounds')).rejects.toThrow('bounded repairs');
 expect(complete).toHaveBeenCalledTimes(2);
});
