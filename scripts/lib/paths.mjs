import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
export const TOOL_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
export function option(name,fallback){const i=process.argv.indexOf(name);if(i<0)return fallback;const value=process.argv[i+1];if(!value||value.startsWith('--'))throw new Error('Missing value for '+name);return value;}
export const ROOT=path.resolve(option('--memory',process.env.CROSS_AI_MEMORY_HOME||path.join(TOOL_ROOT,'memory')));
export const HOME=path.resolve(option('--home',os.homedir()));
export function normalizeWin(value){const s=String(value??'').replace(/^\\\\\?\\/,'').replaceAll('\\','/').replace(/\/+$/,'');return process.platform==='win32'||/^[a-z]:\//i.test(s)?s.toLowerCase():s;}
export function projectList(root=ROOT){try{return fs.readdirSync(path.join(root,'01_projects')).filter(n=>n.endsWith('.md')&&!n.startsWith('_')).map(name=>{const text=fs.readFileSync(path.join(root,'01_projects',name),'utf8');let localPaths=[];try{localPaths=JSON.parse(text.match(/^local_paths:\s*(\[.*\])\s*$/m)?.[1]??'[]');}catch{}return {name,dossier:'01_projects/'+name,title:text.match(/^# (.+)$/m)?.[1]??name,localPaths:Array.isArray(localPaths)?localPaths.filter(x=>typeof x==='string'):[]};});}catch{return [];}}
export function matchProject(cwd,root=ROOT){const current=normalizeWin(cwd);return projectList(root).flatMap(project=>project.localPaths.map(local=>({project,local:normalizeWin(local)}))).filter(x=>x.local&&(current===x.local||current.startsWith(x.local+'/'))).sort((a,b)=>b.local.length-a.local.length)[0]?.project??null;}
export function atomicWrite(file,content){fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.'+process.pid+'.tmp';try{fs.writeFileSync(temp,content,'utf8');fs.renameSync(temp,file);}finally{try{fs.unlinkSync(temp);}catch{}}}
export function requireMemory(root=ROOT){if(!fs.existsSync(path.join(root,'MEMORY_INDEX.md')))throw new Error('Memory directory is not initialized; run scripts/init.mjs first.');}
