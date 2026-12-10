import {it,expect} from 'vitest';
import {prepareInstrument,RANK,isConsequential,enactmentDigest,enactInstrument} from '../src/kernel/instrument.js';
import type {BookEntry} from '../src/kernel/book.js';
const charter:BookEntry={year:2026,ordinal:1,slug:'genesisInstrument',kind:'charter',rule:{type:'free'},entrenched:true,supersedes:[],authority:{type:'sovereign'} as never,title:'Genesis',summary:'Charter'};
const ruling=(ordinal:number):BookEntry=>({year:2026,ordinal,slug:'ruling2026N'+ordinal,kind:'ruling',rule:{type:'free'},entrenched:false,supersedes:[],authority:{type:'derived',parent:{year:2026,ordinal:1}},title:'Ruling '+ordinal,summary:'Filed'});
const recovery=[11,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28].map(ruling);
const entries=[charter,...recovery];
const act={
  kind:'statute' as const,
  title:'Publication Recovery Consolidation Act 2026',
  summary:'Consolidates and supersedes the recovery determinations.',
  rule:{type:'recordRequired' as const,scope:'.court/original-archives'},
  supersedes:recovery.map(e=>({year:2026,ordinal:e.ordinal})),
  vectors:{deny:{pathsChanged:['.court/original-archives/x'],recordsAdded:0},allow:{pathsChanged:['.court/original-archives/x'],recordsAdded:1}},
};
it('prepares the consolidation as a lawful derived instrument and allocates the next ordinal',()=>{
  const e=prepareInstrument(act,entries);
  expect(e.ordinal).toBe(29);expect(e.kind).toBe('statute');
  expect(e.authority).toEqual({type:'derived',parent:{year:2026,ordinal:1}});
  expect(e.supersedes).toHaveLength(17);
});
it('refuses unfalsifiable law and vectors that belong to no operative rule',()=>{
  expect(()=>prepareInstrument({...act,vectors:undefined},entries)).toThrow('Unfalsifiable');
  expect(()=>prepareInstrument({...act,rule:{type:'free'}},entries)).toThrow('Vectors belong only');
});
it('refuses absent, entrenched, lower-rank and duplicate supersession targets',()=>{
  expect(()=>prepareInstrument({...act,supersedes:[{year:2026,ordinal:99}]},entries)).toThrow('absent');
  expect(()=>prepareInstrument({...act,supersedes:[{year:2026,ordinal:1}]},entries)).toThrow('immune');
  expect(()=>prepareInstrument({...act,kind:'note',supersedes:[{year:2026,ordinal:11}]},entries)).toThrow('lower rank');
  expect(()=>prepareInstrument({...act,supersedes:[{year:2026,ordinal:11},{year:2026,ordinal:11}]},entries)).toThrow('Duplicate');
});
it('ranks the kinds as the kernel does',()=>{
  expect(RANK.charter).toBeGreaterThan(RANK.statute);
  expect(RANK.statute).toBeGreaterThan(RANK.ruling);
  expect(RANK.ruling).toBeGreaterThan(RANK.note);
});

it('treats an operative rule, entrenchment or supersession as consequential, and a bare note as not',()=>{
  const free={kind:'note' as const,title:'A note',summary:'Says something.',rule:{type:'free' as const}};
  expect(isConsequential(prepareInstrument(act,entries))).toBe(true);
  expect(isConsequential(prepareInstrument({...free,entrenched:true},entries))).toBe(true);
  expect(isConsequential(prepareInstrument({...free,kind:'statute',supersedes:[{year:2026,ordinal:11}]},entries))).toBe(true);
  expect(isConsequential(prepareInstrument(free,entries))).toBe(false);
  expect(isConsequential(prepareInstrument({...free,kind:'statute'},entries))).toBe(false);
});

it('binds the digest to the exact instrument and its place in the book',()=>{
  const a=prepareInstrument(act,entries);
  expect(enactmentDigest(a)).toMatch(/^[0-9a-f]{64}$/);
  expect(enactmentDigest(prepareInstrument(act,entries))).toBe(enactmentDigest(a));
  expect(enactmentDigest(prepareInstrument({...act,title:act.title+'!'},entries))).not.toBe(enactmentDigest(a));
  expect(enactmentDigest(prepareInstrument(act,[ruling(40),...entries]))).not.toBe(enactmentDigest(a));
});

it('refuses consequential law without a confirmation, before the kernel is touched',async()=>{
  // enactInstrument reads the book from the jurisdiction; with no confirmation it must stop
  // at the confirmation step, which needs no kernel. The message carries the digest to repeat.
  const {setRoot,root}=await import('../src/paths.js');
  const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-confirm-')),before=root();
  try{
    fs.mkdirSync(path.join(dir,'.justice'),{recursive:true});
    fs.writeFileSync(path.join(dir,'.justice','book.json'),JSON.stringify(entries));
    setRoot(dir);
    const ledger=fs.readFileSync(path.join(dir,'.justice','book.json'),'utf8');
    const want=enactmentDigest(prepareInstrument(act,entries));
    await expect(enactInstrument(act)).rejects.toThrow(new RegExp('--confirm '+want));
    await expect(enactInstrument(act,{confirm:'0'.repeat(64)})).rejects.toThrow('does not match');
    expect(fs.readFileSync(path.join(dir,'.justice','book.json'),'utf8')).toBe(ledger);
  }finally{setRoot(before);fs.rmSync(dir,{recursive:true,force:true});}
});
