// Shared local trainer progress & optional teacher reporting. No raw answers sent.
const PROFILE='rel-study-profile-v1';
const VALID=['elena','ruslan'];
const API='/api/pair-study-progress';
const storage={
 get(k){try{return localStorage.getItem(k)}catch{return null}},
 set(k,v){try{localStorage.setItem(k,v);return true}catch{return false}},
 remove(k){try{localStorage.removeItem(k)}catch{}},
 json(k,fallback){try{return JSON.parse(this.get(k)||'null')??fallback}catch{return fallback}}
};
export function getProfile(){const url=new URL(location.href);const q=url.searchParams.get('profile');if(VALID.includes(q)){setProfile(q);url.searchParams.delete('profile');history.replaceState(null,'',url.pathname+url.search+url.hash);return q}const p=storage.get(PROFILE);return VALID.includes(p)?p:'elena'}
export function setProfile(p){if(VALID.includes(p))storage.set(PROFILE,p)}
export function progressKey(p=getProfile()){return p==='ruslan'?'italiano-trainer-rel-k2m7-ruslan-v1':'italiano-trainer-rel-k2m7-v1'}
export function readLocalProgress(p){const state=storage.json(progressKey(p),{});const h=Array.isArray(state.history)?state.history:[];return{sessions:h.length,attempts:h.reduce((n,x)=>n+(Number(x.completed)||0),0),first:h.reduce((n,x)=>n+(Number(x.firstCorrect)||0),0),targets:Object.keys(state.reviews||{}).length}}
const tokenKey=p=>'rel-study-write-token-'+p;
const consentKey=p=>'rel-study-reporting-'+p;
const queueKey=p=>'rel-study-outbox-'+p;
export function hasReportingConsent(p){return /^[a-f0-9]{64}$/.test(storage.get(tokenKey(p))||'')&&storage.get(consentKey(p))==='yes'}
export function reportingStatus(p){if(!hasReportingConsent(p))return 'Только это устройство. Отчёт преподавателю не включён.';
const q=storage.json(queueKey(p),[]);return q.length?'Есть отчёт, ожидающий отправки. Проверим соединение ещё раз.':'Отчёт включён: результаты завершённых тренировок передаются Дарье.'}
export function stopReporting(p){storage.remove(consentKey(p));storage.remove(tokenKey(p));storage.remove(queueKey(p));}
async function request(payload){const result=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:JSON.stringify(payload)});if(!result.ok)throw new Error('report unavailable');const data=await result.json();if(!data.ok)throw new Error('report unavailable');return data}
export async function acceptProgressInvite(){const h=location.hash.match(/^#study=([a-f0-9]{64})$/);if(!h)return false;const token=h[1];history.replaceState(null,'',location.pathname+location.search);try{const answer=await request({action:'identify',token});if(!VALID.includes(answer.profile))throw new Error('profile');const profile=answer.profile;setProfile(profile);if(!window.confirm('Включить отчёт для преподавателя? Дарья будет получать количество заданий, число верных ответов с первой попытки и темы для повторения. Тексты ответов не отправляются.'))return false;if(!storage.set(tokenKey(profile),token)||!storage.set(consentKey(profile),'yes'))throw new Error('storage');return true}catch{window.alert('Не удалось подключить отчёт. Тренироваться можно как обычно. Попроси Дарью прислать ссылку ещё раз.');return false}}
const busy=new Set();
export async function flushOutbox(p){if(!hasReportingConsent(p)||busy.has(p))return;busy.add(p);try{let q=storage.json(queueKey(p),[]);if(!Array.isArray(q))q=[];while(q.length&&hasReportingConsent(p)){const item=q[0];await request({action:'record',token:storage.get(tokenKey(p)),profile:p,summary:item});const latest=storage.json(queueKey(p),[]);q=Array.isArray(latest)?latest.filter(x=>x.id!==item.id):[];storage.set(queueKey(p),JSON.stringify(q));}}finally{busy.delete(p)}}
export function reportSession(p,s){if(!hasReportingConsent(p))return Promise.resolve(false);const safe={id:s.id,topic:s.topic||'essere-esserci',date:s.date,completed:s.completed,firstCorrect:s.firstCorrect,targets:[...new Set(s.targets)],mode:s.mode,manualReview:s.manualReview||0,hinted:s.hinted||0};let q=storage.json(queueKey(p),[]);if(!Array.isArray(q))q=[];if(!q.some(x=>x.id===safe.id))q.push(safe);if(!storage.set(queueKey(p),JSON.stringify(q)))return Promise.reject(new Error('local storage'));return flushOutbox(p).then(()=>true)}
