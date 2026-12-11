import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {ROOT,TOOL_ROOT,normalizeWin,atomicWrite} from './lib/paths.mjs';
if(normalizeWin(ROOT)===normalizeWin(TOOL_ROOT))throw new Error('Memory must be separate from the tool root.');
let created=0;
function copy(dir,relative=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const rel=path.join(relative,e.name),source=path.join(dir,e.name),dest=path.join(ROOT,rel);if(e.isDirectory())copy(source,rel);else if(!fs.existsSync(dest)){atomicWrite(dest,fs.readFileSync(source,'utf8'));created++;}}}
copy(path.join(TOOL_ROOT,'templates/memory'));
if(!fs.existsSync(path.join(ROOT,'.memory-settings.json')))atomicWrite(path.join(ROOT,'.memory-settings.json'),JSON.stringify({backgroundHarvest:false},null,2)+'\n');
if(process.argv.includes('--git')){const r=spawnSync('git',['init','--initial-branch=main',ROOT],{encoding:'utf8',windowsHide:true});if(r.error||r.status!==0)throw new Error('Could not initialize local memory Git repository.');}
console.log(JSON.stringify({memory:ROOT,created,backgroundHarvest:false,note:'Existing memory files are never overwritten. No global configuration was changed.'}));
