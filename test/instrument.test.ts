import {it,expect} from 'vitest';
import {prepareInstrument,RANK} from '../src/kernel/instrument.js';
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
