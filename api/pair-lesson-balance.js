// Private balance for the shared Elena/Ruslan client.
// No student balances or credentials are stored in this repository.
const PORTAL='https://script.google.com/macros/s/AKfycbwtwITpiUwFhcTM5qIAlFT617be6sDAymkSzBZ2Y5eGbJf3xue3kJxH_0nK0Cusm3tV/exec';
const ORIGIN='https://study.dariakuzno.it';
const COOKIE='__Host-kuzno-rel';
const MAX_AGE=90*24*60*60;
const validKey=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function readCookie(s){
  const found=String(s||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='));
  const v=found?found.slice(COOKIE.length+1):'';
  return validKey(v)?v:null;
}
function cookie(v,age){return COOKIE+'='+v+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Lax';}
function result(d){
  if(!d||!Number.isInteger(d.balance)||!Array.isArray(d.history)||d.history.length>20)throw new Error('invalid_dashboard');
  const str=v=>typeof v==='string'?v.slice(0,40):'';
  return {balance:d.balance,since:str(d.since),updated:str(d.updated),history:d.history.filter(r=>r&&Number.isInteger(r.delta)).map(r=>({date:str(r.date),delta:r.delta}))};
}
async function request(payload){
  const r=await fetch(PORTAL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'follow',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw new Error('upstream_unavailable');
  const j=await r.json();
  if(!j||typeof j.ok!=='boolean')throw new Error('bad_upstream');
  if(j.error==='unavailable')throw new Error('upstream_unavailable');
  return j;
}
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Vary','Cookie');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  const session=readCookie(req.headers.cookie);
  try{
    if(req.method==='GET'){
      if(!session)return res.status(401).json({error:'login_required'});
      const j=await request({action:'read',session});
      if(!j.ok){res.setHeader('Set-Cookie',cookie('',0));return res.status(401).json({error:'login_required'});}
      return res.status(200).json(result(j.data));
    }
    if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'method'});}
    if(req.headers.origin!==ORIGIN)return res.status(403).json({error:'origin'});
    if(Number(req.headers['content-length']||0)>2048)return res.status(413).json({error:'size'});
    let body=req.body;
    if(typeof body==='string'){try{body=JSON.parse(body);}catch{return res.status(400).json({error:'body'});}}
    if(!body||Array.isArray(body)||typeof body!=='object')return res.status(400).json({error:'body'});
    if(body.action==='logout'){
      res.setHeader('Set-Cookie',cookie('',0));
      if(session)await request({action:'logout',session});
      return res.status(200).json({ok:true});
    }
    if(body.action!=='exchange'||!validKey(body.key))return res.status(400).json({error:'invalid_key'});
    const j=await request({action:'exchange',key:body.key});
    if(!j.ok)return res.status(401).json({error:'login_required'});
    if(!validKey(j.session))throw new Error('invalid_session');
    const data=result(j.data);
    res.setHeader('Set-Cookie',cookie(j.session,MAX_AGE));
    return res.status(200).json(data);
  }catch(e){return res.status(503).json({error:'temporarily_unavailable'});}
};
