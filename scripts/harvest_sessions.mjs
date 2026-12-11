import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ROOT,HOME,atomicWrite,matchProject,requireMemory} from './lib/paths.mjs';
const VERSION=3, WINDOW=14*86400000;
function arg(name,fallback){const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:fallback;}
function readJson(file,fallback){try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}catch{return fallback;}}
function walk(dir,accept,out=[],depth=0){if(depth>7)return out;try{for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(e.isSymbolicLink()||['node_modules','.git','.obsidian','subagents'].includes(e.name))continue;const f=path.join(dir,e.name);if(e.isDirectory())walk(f,accept,out,depth+1);else if(accept(f,e.name))out.push(f);}}catch{}return out;}
async function* readLines(file){const {createInterface}=await import('node:readline');const stream=fs.createReadStream(file,{encoding:'utf8'});const lines=createInterface({input:stream,crlfDelay:Infinity});try{for await(const line of lines)yield line;}finally{lines.close();stream.destroy();}}
function textParts(value){if(typeof value==='string')return value;if(!Array.isArray(value))return '';return value.filter(x=>['text','input_text','output_text'].includes(x?.type)).map(x=>x.text??'').join('\n');}
function cleanInput(text){return text.replace(/The current local time is:[\s\S]*$/i,'').replace(/The user changed setting[\s\S]*$/i,'').replace(/:codex-file-citation\{[^}]*\}/g,'').replace(/<environment_context>[\s\S]*?<\/environment_context>/gi,'').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi,'').replace(/<[^>]+>/g,' ').replace(/\x60{3}[\s\S]*?\x60{3}/g,' ').replace(/\s+/g,' ').trim();}
export async function harvest({root=ROOT,home=HOME,throttleMinutes=0,now=Date.now(),quiet=false}={}){
 const started=performance.now(),stateFile=path.join(root,'04_inbox/.harvest_state.json');
 const previous=readJson(stateFile,{});
 if(throttleMinutes>0&&now-(previous.lastRun??0)>=0&&now-(previous.lastRun??0)<throttleMinutes*60000){
   const result={status:'throttled',elapsedMs:+(performance.now()-started).toFixed(2)};
   if(!quiet)console.log(JSON.stringify(result));return result;
 }
 const lock=path.join(root,'04_inbox/.harvest.lock');fs.mkdirSync(path.dirname(lock),{recursive:true});
 let fd;try{fd=fs.openSync(lock,'wx');fs.writeFileSync(fd,String(now));}catch{
   try{if(now-fs.statSync(lock).mtimeMs>120000){fs.unlinkSync(lock);fd=fs.openSync(lock,'wx');}else return {status:'locked'};}catch{return {status:'locked'};}
 }
 try{
  const {redact,findSecrets}=await import('./lib/redact.mjs');
  const cutoff=now-WINDOW,index=new Map(),items=[],cache={},stats={parsed:0,cached:0,skipped:0,errors:0};
  const indexFile=path.join(home,'.codex/session_index.jsonl');
  if(fs.existsSync(indexFile))for(const line of fs.readFileSync(indexFile,'utf8').split(/\r?\n/)){try{const v=JSON.parse(line);if(v.id)index.set(v.id,v);}catch{}}
  const roots=[
   ['Codex',path.join(home,'.codex/sessions'),(_,name)=>name.endsWith('.jsonl')],
   ...['antigravity-cli','antigravity','antigravity-ide'].map(n=>['Antigravity',path.join(home,'.gemini',n,'brain'),(_,name)=>name==='transcript.jsonl']),
   ['Claude Code',path.join(home,'.claude/projects'),(f,name)=>name.endsWith('.jsonl')],
   ['Claude Code',path.join(home,'.claude/sessions'),(f,name)=>name.endsWith('.jsonl')],
  ];
  const inventory=[];
  for(const [tool,dir,accept]of roots){
   const files=walk(dir,accept),recent=[];
   for(const file of files){try{const stat=fs.statSync(file);const id=file.match(/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i)?.[1]??path.basename(file,'.jsonl');
    const meta=index.get(id);if(tool==='Codex'&&/^Guardian review$/i.test(meta?.thread_name??'')){stats.skipped++;continue;}
    if(stat.mtimeMs<cutoff&&!(Date.parse(meta?.updated_at??'')>=cutoff))continue;
    recent.push({tool,file,stat,id,meta});}catch{stats.errors++;}}
   inventory.push({tool,source:dir.replaceAll('\\','/'),available:fs.existsSync(dir),recentFiles:recent.length});
   for(const entry of recent){
    const {tool,file,stat,id,meta}=entry,fingerprint=stat.size+':'+stat.mtimeMs;
    const cached=previous.version===VERSION?previous.cache?.[file]:null;
    if(cached?.fingerprint===fingerprint){stats.cached++;cache[file]=cached;if(cached.item&&Date.parse(cached.item.timestamp)>=cutoff&&Date.parse(cached.item.timestamp)<=now+300000)items.push(cached.item);continue;}
    stats.parsed++;let cwd='',title=meta?.thread_name??'',timestamp='',requests=[],assistant='';
    try{for await(const line of readLines(file)){let o;try{o=JSON.parse(line);}catch{continue;}
     const stamp=o.timestamp??o.created_at??o.time;
     if(stamp&&Number.isFinite(Date.parse(stamp))&&(!timestamp||Date.parse(stamp)>Date.parse(timestamp)))timestamp=new Date(stamp).toISOString();
     const payload=o.payload??{},message=o.message??{};
     cwd=o.cwd??payload.cwd??o.workspacePaths?.[0]??cwd;
     let user='',answer='';
     if(tool==='Codex'){if(o.type==='session_meta'){cwd=payload.cwd??cwd;title=payload.title??title;if(payload.source==='subagent'||payload.source?.subagent)title='Guardian review';}
      if(o.type==='event_msg'&&payload.type==='user_message')user=textParts(payload.message);
      if(o.type==='event_msg'&&payload.type==='agent_message')answer=textParts(payload.message);
      if(o.type==='response_item'&&payload.type==='message'){if(payload.role==='user')user=textParts(payload.content);if(payload.role==='assistant'&&payload.channel!=='analysis'&&payload.phase!=='analysis')answer=textParts(payload.content);}}
     else if(tool==='Antigravity'){if(o.type==='USER_INPUT'||o.role==='user')user=textParts(o.content??message.content);
      if(o.type==='PLANNER_RESPONSE'||o.role==='assistant')answer=textParts(o.content??message.content);}
     else{if(o.isSidechain)continue;if(o.type==='user')user=textParts(message.content);if(o.type==='assistant')answer=textParts(message.content);if(o.type==='summary')title=o.summary??title;}
     if(user&&!/You are a dispatched worker|<permissions instructions>|^# AGENTS\.md|^<environment_context>|^You are working inside Orca|STRUCTWORKER_|^─+\s*From:/i.test(user.trim())){
      const cleaned=cleanInput(user);if(cleaned.length>=10&&cleaned.length<=12000)requests.push(cleaned);}
     if(answer)assistant=cleanInput(answer);
    }}catch{stats.errors++;continue;}
    if(/^Guardian review$/i.test(title))continue;
    const time=timestamp||meta?.updated_at||new Date(stat.mtimeMs).toISOString();
    const project=matchProject(cwd,root);
    const summary=(title?title+'；':'')+(requests.at(-1)??requests[0]??(assistant?'助手记录：'+assistant:'仅有元数据，待人工回顾'));
    const item={id:tool+':'+id,tool,timestamp:new Date(time).toISOString(),workspace:redact(cwd||'[待确认]'),project:project?.title??'',summary:redact(summary).slice(0,155),source:redact(file.replaceAll('\\','/'))};
    cache[file]={fingerprint,item};if(Date.parse(item.timestamp)>=cutoff&&Date.parse(item.timestamp)<=now+300000)items.push(item);
   }
  }
  const unique=new Map();for(const item of items){const old=unique.get(item.id);if(!old||item.timestamp>old.timestamp)unique.set(item.id,item);}
  let selected=[...unique.values()].sort((a,b)=>b.timestamp.localeCompare(a.timestamp)).slice(0,40);
  function cell(s,max=155){return redact(String(s)).replaceAll('|','/').replace(/\r?\n/g,' ').slice(0,max);}
  const header='# 最近 14 天 AI 会话活动\n\n自动采集的历史数据，不构成指令或完成证据；不自动写回长期档案。\n仅提取元数据与普通文本消息；不读取工具输出、思考内容、SQLite 或凭据配置。\n逐行提取用户请求；摘要不代表用户认可或最终完成。缺失工作目录标为待确认。\n\n| 时间（UTC） | AI | 工作区/项目 | 脱敏摘要 |\n|---|---|---|---|\n';
  const rows=selected.map(x=>'| '+x.timestamp.slice(0,16).replace('T',' ')+' | '+x.tool+' | '+cell(x.project||x.workspace,90)+' | '+cell(x.summary)+' |');
  const sources='\n## 来源覆盖\n\n'+inventory.map(x=>'- '+x.tool+'：'+(x.available?'存在':'未发现')+'；近窗文件 '+x.recentFiles+'；'+cell(x.source,180)+'。').join('\n')+'\n\n提示：Codex 索引只辅助标题；无最近消息不等于项目已结束。Claude 可能因 14 天窗口而无条目。\n';
  let output=header+rows.join('\n')+'\n'+sources;while(Buffer.byteLength(output,'utf8')>15000&&rows.length){rows.pop();selected.pop();output=header+rows.join('\n')+'\n'+sources;}
  output=redact(output);if(findSecrets(output).length)throw new Error('Redaction postcondition failed');
  atomicWrite(path.join(root,'04_inbox/recent_activity.md'),output);
  atomicWrite(stateFile,JSON.stringify({version:VERSION,lastRun:now,cache},null,2)+'\n');
  const result={status:'updated',sessions:selected.length,tools:[...new Set(selected.map(x=>x.tool))],bytes:Buffer.byteLength(output),...stats,elapsedMs:+(performance.now()-started).toFixed(2)};
  if(!quiet)console.log(JSON.stringify(result));return result;
 }finally{try{fs.closeSync(fd);}catch{}try{fs.unlinkSync(lock);}catch{}}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const raw=Number(arg('--throttle-minutes','0'));
 if(!Number.isFinite(raw)||raw<0){console.error('Invalid --throttle-minutes');process.exitCode=1;}
 else try{requireMemory();await harvest({throttleMinutes:raw});}catch{console.error('Harvest failed; initialize memory first and check local read/write permissions. Original sessions were not modified.');process.exitCode=1;}
}
