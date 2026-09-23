import {it,expect,afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';

const temporary:string[]=[];
const helper=path.resolve('scripts/publication/check-release-archive.py');
const installer=path.resolve('scripts/publication/install-reviewed-release.sh');
afterEach(()=>{for(const dir of temporary.splice(0))fs.rmSync(dir,{recursive:true,force:true});});
type Entry={name:string;type?:'symlink'|'hardlink'|'fifo';target?:string};
function fixture(entries:Entry[]){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vjs-release-'));temporary.push(dir);
 const archive=path.join(dir,'release.tar');
 execFileSync('python3',['-c',`
import io,json,sys,tarfile
with tarfile.open(sys.argv[1],'w') as out:
 for entry in json.loads(sys.argv[2]):
  item=tarfile.TarInfo(entry['name'])
  if entry.get('type'):
   item.type={'symlink':tarfile.SYMTYPE,'hardlink':tarfile.LNKTYPE,'fifo':tarfile.FIFOTYPE}[entry['type']]
   item.linkname=entry.get('target','')
   out.addfile(item)
  else:
   item.size=4
   out.addfile(item,io.BytesIO(b'test'))
`,archive,JSON.stringify(entries)]);
 return {dir,archive};
}
it('accepts ordinary source files and internal links without extracting them',()=>{
 const f=fixture([{name:'src/main.ts'},{name:'bin/main',type:'symlink',target:'../src/main.ts'}]);
 expect(spawnSync('python3',[helper,f.archive]).status).toBe(0);
 expect(fs.readdirSync(f.dir)).toEqual(['release.tar']);
});
it.each([
 ['court',[{name:'.court/opinions/private.json'}]],
 ['codex',[{name:'./.codex/config.json'}]],
 ['git',[{name:'.git/config'}]],
 ['traversal',[{name:'../outside'}]],
 ['absolute',[{name:'/outside'}]],
 ['duplicate',[{name:'src/a'},{name:'./src/a'}]],
 ['hardlink',[{name:'src/a',type:'hardlink',target:'src/b'}]],
 ['device',[{name:'fifo',type:'fifo'}]],
 ['external-link',[{name:'src/a',type:'symlink',target:'../../outside'}]],
 ['private-link',[{name:'link',type:'symlink',target:'.court/private'}]],
 ['link-parent',[{name:'src/link/child'},{name:'src/link',type:'symlink',target:'../other'}]],
 ['empty',[]],
] as [string,Entry[]][])('rejects %s archives before installer staging',(_name,entries)=>{
 const f=fixture(entries),bin=path.join(f.dir,'bin');fs.mkdirSync(bin);
 // Stub only privileged host prerequisites. The real installer and real archive
 // checker run; reaching mktemp would cross the first installation mutation.
 for(const [name,body] of Object.entries({id:'echo 0',sha256sum:'cat >/dev/null',mktemp:'echo REACHED_STAGING >&2; exit 63'}))
  fs.writeFileSync(path.join(bin,name),'#!/bin/sh\n'+body+'\n',{mode:0o755});
 const result=spawnSync('sh',[installer,f.archive,'a'.repeat(64),'b'.repeat(40)],{encoding:'utf8',env:{...process.env,PATH:bin+path.delimiter+process.env.PATH}});
 expect(result.status).toBe(1);expect(result.stderr).toContain('archive rejected before extraction');
 expect(result.stderr).not.toContain('REACHED_STAGING');
});
