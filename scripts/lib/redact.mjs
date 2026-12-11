// Scan results intentionally omit matched values.
const placeholder=/^(?:\[.*(?:redact|脱敏|removed).*\]|<[^>]*>|\.{2,}|null|undefined|true|false|none|待补|待确认|example|placeholder|process\.env\b.*|\$\{[^}]+\}|%[A-Z_]+%)$/i;
const rules=[
 ['private-key',/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g],
 ['provider-key',/\b(?:sk-(?:ant-(?:api\d+-)?|proj-|admin-|svcacct-)?[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{25,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{12,}|ya29\.[A-Za-z0-9._-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|npm_[A-Za-z0-9]{20,})\b/g],
 ['authorization',/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi],
 ['jwt',/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
 ['cookie-header',/(?:^|\n)[ \t]*(?:cookie|set-cookie|authorization|proxy-authorization)\s*:[^\r\n]+/gi],
 ['credential-url',/\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/gi],
 ['assignment',/["']?(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?(?:access[_-]?)?key|session[_-]?token|key|password|passwd|pwd|密码|secret|token|cookie|authorization|private[_-]?key)["']?\s*[:=]\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s,;}\])&<>]+))/gi],
 ['sensitive-query',/[?&](?:key|api_key|access_token|token|secret|password|signature|sig)=([^&#\s]+)/gi],
 ['personal-id',/(?<![0-9])[1-6][0-9]{5}(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[0-9]{3}[0-9Xx](?![0-9])/g],
 ['mobile-number',/(?<![0-9])(?:\+?86[- ]?)?1[3-9][0-9]{9}(?![0-9])/g],
 ['payment-card',/(?<![0-9])(?:[0-9][ -]?){14,18}[0-9](?![0-9])/g],
];
function luhn(raw){const d=raw.replace(/\D/g,'');if(d.length<15||d.length>19||/^(\d)\1+$/.test(d))return false;let sum=0,double=false;for(let i=d.length-1;i>=0;--i){let n=+d[i];if(double&&(n*=2)>9)n-=9;sum+=n;double=!double;}return sum%10===0;}
function matches(text){const hits=[];for(const [rule,re]of rules){re.lastIndex=0;for(const m of text.matchAll(re)){const v=m[1]??m[2]??m[3]??m[0];if((rule==='assignment'||rule==='sensitive-query')&&placeholder.test(v))continue;if(rule==='payment-card'&&!luhn(m[0]))continue;hits.push({start:m.index,end:m.index+m[0].length,rule});}}hits.sort((a,b)=>a.start-b.start||b.end-a.end);const out=[];for(const h of hits){const prev=out.at(-1);if(prev&&h.start<prev.end){prev.end=Math.max(prev.end,h.end);continue;}out.push({...h});}return out;}
export function redact(input){const t=String(input??'');let out='',cursor=0;for(const h of matches(t)){out+=t.slice(cursor,h.start)+'[已脱敏:'+h.rule+']';cursor=h.end;}return out+t.slice(cursor);}
export function findSecrets(input){const t=String(input??'');return matches(t).map(h=>{const before=t.slice(0,h.start);return {rule:h.rule,line:(before.match(/\n/g)||[]).length+1,column:h.start-before.lastIndexOf('\n')};});}
