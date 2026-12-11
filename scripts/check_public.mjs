import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {TOOL_ROOT} from './lib/paths.mjs';
import {findSecrets} from './lib/redact.mjs';
function inventory(root,rel='',out=[]){for(const e of fs.readdirSync(path.join(root,rel),{withFileTypes:true})){if(!rel&&['.git','memory','node_modules','verification-local'].includes(e.name))continue;const name=path.posix.join(rel,e.name);if(e.isDirectory())inventory(root,name,out);else out.push(name);}return out;}
export function checkPublic(root=TOOL_ROOT){const allowed=JSON.parse(fs.readFileSync(path.join(root,'.public-files.json'),'utf8'));if(!Array.isArray(allowed)||allowed.some(x=>typeof x!=='string'||x.includes('..')||path.isAbsolute(x)))throw new Error('Invalid public file manifest');
const git=spawnSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8',windowsHide:true});
const files=git.status===0?[...new Set(git.stdout.split('\0').filter(Boolean))]:inventory(root),failures=[];
for(const file of files){if(!allowed.includes(file)){failures.push(file+': not in public manifest');continue;}const target=path.join(root,file);if(fs.lstatSync(target).isSymbolicLink()){failures.push(file+': symbolic links are not publishable');continue;}const content=fs.readFileSync(target,'utf8');for(const hit of findSecrets(content))failures.push(file+':'+hit.line+' suspected '+hit.rule);
if(/(?:[a-z]:[\\/]Users[\\/]|\/(?:Users|home)\/)[a-z0-9_.-]+[\\/]/i.test(content))failures.push(file+': machine-specific user directory');}
for(const file of allowed)if(!files.includes(file))failures.push(file+': missing public file');
return {ok:failures.length===0,files:files.length,failures};}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{const result=checkPublic();console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1;}catch{console.error('Public release check failed; inspect the manifest and local file permissions.');process.exitCode=1;}}
