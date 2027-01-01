'use strict';
const UPSTREAM=process.env.PAIR_STUDY_PROGRESS_URL||'https://script.google.com/macros/s/AKfycbycv2lz1_QFRNbjlwJKvrzRDhGHdevBg7PQoNhIi9j-UeS6HiMSaUEET0V0TkYCRw4/exec'; // Set deployment URL server-side only.
const ORIGIN='https://study.dariakuzno.it';
const validProfile=new Set(['elena','ruslan']);
const topics=new Set(['essere-esserci','panettone-pandoro']);
const targets=new Set(['hw-f1','hw-f2','hw-f3','hw-f4','hw-f5','hw-f6','hw-f7','hw-f8','esserci-singular','esserci-plural','essere-singular','essere-plural','negative-esserci-singular','negative-esserci-plural','contrast-singular','contrast-plural']);
function validSummary(s){return !!s&&typeof s==='object'&&topics.has(s.topic)&&typeof s.id==='string'&&/^[0-9]{10,16}-[a-f0-9]{1,24}$/.test(s.id)&&typeof s.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.date)&&Number.isInteger(s.completed)&&s.completed>=1&&s.completed<=12&&Number.isInteger(s.firstCorrect)&&s.firstCorrect>=0&&s.firstCorrect<=s.completed&&Number.isInteger(s.manualReview)&&s.manualReview>=0&&s.manualReview<=s.completed&&Number.isInteger(s.hinted)&&s.hinted>=0&&s.hinted<=s.completed&&Array.isArray(s.targets)&&s.targets.length<=8&&s.targets.every(x=>targets.has(x))&&new Set(['normal','review','more','homework']).has(s.mode)&&(s.topic==='panettone-pandoro'?s.mode==='homework'&&s.completed===8&&s.targets.every(x=>x.startsWith('hw-')):s.mode!=='homework'&&s.targets.every(x=>!x.startsWith('hw-')))}
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Origin');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({ok:false})}
 if(req.headers.origin!==ORIGIN)return res.status(403).json({ok:false});
 let body=req.body;try{if(typeof body==='string')body=JSON.parse(body)}catch{return res.status(400).json({ok:false})}
 if(!body||JSON.stringify(body).length>3000||!['identify','record'].includes(body.action)||typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))return res.status(400).json({ok:false});
 const outbound={action:body.action,token:body.token};
 if(body.action==='record'){
  if(!validProfile.has(body.profile)||!validSummary(body.summary))return res.status(400).json({ok:false});
  const s=body.summary;outbound.profile=body.profile;outbound.summary={id:s.id,topic:s.topic,date:s.date,completed:s.completed,firstCorrect:s.firstCorrect,manualReview:s.manualReview,hinted:s.hinted,targets:[...new Set(s.targets)],mode:s.mode};
 }
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(UPSTREAM))return res.status(503).json({ok:false});
 try{const response=await fetch(UPSTREAM,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(outbound),redirect:'follow',signal:AbortSignal.timeout(18000)});if(!response.ok)return res.status(502).json({ok:false});const r=await response.json();if(r.ok!==true)return res.status(403).json({ok:false});if(body.action==='identify'){if(!validProfile.has(r.profile))return res.status(502).json({ok:false});return res.status(200).json({ok:true,profile:r.profile})}return res.status(200).json({ok:true})}catch{return res.status(502).json({ok:false})}
};
module.exports.validSummary=validSummary;