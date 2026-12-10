import {validateOriginalArchive,type OriginalInventory} from './projectionArchive.js';

const LAW='lawpack/v2/';
const FOUNDATIONS=['COMMENCEMENT-V2-0001.yaml','COMMENCEMENT-V2-0002.yaml'].map(n=>LAW+'provenance/founding/'+n);
const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
const unquote=(value:string)=>value.trim().replace(/^"+|"+$/g,'').replace(/^'+|'+$/g,'').trim();
function field(text:string,key:string):string|undefined {
 const prefix=key+':',line=text.split('\n').find(line=>line.startsWith(prefix));
 return line===undefined?undefined:unquote(line.slice(prefix.length));
}
function named(text:string,name:string|undefined):boolean {
 if(!name)return false;
 let offset=0;
 for(;;){const at=text.indexOf(name,offset);if(at<0)return false;
  const before=text[at-1],after=text[at+name.length];
  if((!before||!/[A-Za-z0-9_-]/.test(before))&&(!after||!/[A-Za-z0-9_-]/.test(after)))return true;
  offset=at+1;
 }
}
const governed=(p:string)=>(p.startsWith(LAW)&&/\.ya?ml$/.test(p))||p.startsWith('.vjs/orders/')||p.startsWith('.vjs/court/');

/** Historical committed-source limb of the V2 resolver, not a validator for new
 * V2 instruments. Supervisor-selected inventory/digest must pin a reviewed V2
 * HEAD snapshot captured from Git, including all three governed roots. Presence
 * in a candidate tree, an arbitrary archive, or a declaration is not this fact.
 * This resolves assent claims only; constitutive validity remains independent. */
export function auditHistoricalAssentResolution(input:unknown,inventory:OriginalInventory,expectedDigest:string){
 const archive=validateOriginalArchive(input,inventory,expectedDigest);
 const texts=new Map(archive.files.map(f=>[f.path,decode(Buffer.from(f.base64,'base64'))]));
 for(const p of FOUNDATIONS)if(!texts.has(p))throw new Error('Historical commencement evidence missing');
 const provenance=[...texts].filter(([p])=>{
  const root=[LAW+'provenance/assent/',LAW+'provenance/founding/'].find(prefix=>p.startsWith(prefix));
  return root&&!p.slice(root.length).includes('/')&&/\.(yaml|yml|md)$/.test(p);
 });
 const pins=provenance.flatMap(([path,text])=>text.split('\n').flatMap(line=>{
  const segment=line.split('digest:')[1];if(segment===undefined)return [];
  const value=unquote(segment);return value.startsWith('sha256:')?[{path,value}]:[];
 }));
 const records=[...texts].filter(([p])=>governed(p)).sort(([a],[b])=>a.localeCompare(b)).map(([path,text])=>{
  const declaration=field(text,'assent_source'),pointer=field(text,'assent_instrument_digest');
  let resolved=false,basis='unrecognized-or-missing-declaration',witness:string|undefined;
  if(declaration==='sovereign_assent'){
   if(pointer!==undefined){
    witness=pins.find(p=>p.value===pointer)?.path;resolved=!!witness;basis=resolved?'pinned-assent-event':'unresolved-explicit-digest';
   }else{
    witness=provenance.find(([,p])=>named(p,field(text,'id'))||named(p,field(text,'citation')))?.[0];
    resolved=true;basis=witness?'named-assent-event':'established-at-reviewed-v2-head';
   }
  }else if(declaration==='standing_bounded_assent'){resolved=true;basis='established-at-reviewed-v2-head';}
  const duplicateFields=['assent_source','assent_instrument_digest','id','citation'].filter(key=>text.split('\n').filter(line=>line.startsWith(key+':')).length>1);
  return {path,declaration:declaration??null,resolved,basis,...(witness?{witness}:{}),duplicateFields};
 });
 return {kind:'historical-assent-resolution-audit' as const,sourceCommit:archive.sourceCommit,archiveDigest:expectedDigest,records,
  resolved:records.filter(r=>r.resolved).length,unresolved:records.filter(r=>!r.resolved).length,
  constitutiveValidityAssessed:false as const,assentCertified:false as const,publicationAuthorized:false as const};
}
