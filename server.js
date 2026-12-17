import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app=express(), root=path.dirname(fileURLToPath(import.meta.url));
const port=process.env.PORT||3000;
app.use(express.static(path.join(root,"public")));

let liveCache={at:0,rounds:[],sourceTime:null,error:null};
let liveFetchPromise=null;

function clean(value=""){
  return value
    .replace(/<img[^>]*alt=["']([^"']*)["'][^>]*>/gi," $1 ")
    .replace(/<\/(?:span|div|a|strong|b|i|small|em)>/gi," ")
    .replace(/<[^>]*>/g," ")
    .replace(/&nbsp;|&#160;/gi," ")
    .replace(/&mdash;|&#8212;|&#x2014;/gi," — ")
    .replace(/&ndash;|&#8211;|&#x2013;/gi," – ")
    .replace(/&check;|&#10003;|&#x2713;/gi," ✓ ")
    .replace(/&times;|&#215;|&#xD7;/gi,"×")
    .replace(/&amp;/gi,"&")
    .replace(/&#39;|&apos;/gi,"'")
    .replace(/&quot;/gi,'"')
    .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)))
    .replace(/\s+/g," ").trim();
}
function parseSpinLogs(html){
  const stamp=html.match(/Latest stored result:\s*([0-9T:.+-]+Z)/i)?.[1] || new Date().toISOString();
  const base=new Date(stamp);
  const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(m=>m[1]);
  const table=tables.find(t=>/Time\s*UTC/i.test(clean(t)) && /Top Slot/i.test(clean(t)));
  if(!table) throw new Error("SpinLogs results table not found");
  const trs=[...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>m[1]);
  const rows=[];
  let previousMinute=null, dayOffset=0;
  for(const tr of trs){
    const cells=[...tr.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m=>clean(m[1]));
    if(cells.length<4 || !/^\d{2}:\d{2}:\d{2}$/.test(cells[0])) continue;
    const time=cells[0], resultText=cells[1];
    let outcome=null;
    if(/Coin\s*Flip/i.test(resultText)) outcome="coin_flip";
    else if(/Cash\s*Hunt/i.test(resultText)) outcome="cash_hunt";
    else if(/Pachinko/i.test(resultText)) outcome="pachinko";
    else if(/Crazy\s*Time/i.test(resultText)) outcome="crazy_time";
    else if(/^1$|\b1\b/.test(resultText)) outcome="1";
    else if(/^2$|\b2\b/.test(resultText)) outcome="2";
    else if(/^5$|\b5\b/.test(resultText)) outcome="5";
    else if(/^10$|\b10\b/.test(resultText)) outcome="10";
    if(!outcome) continue;
    const [hh,mm,ss]=time.split(":").map(Number), minute=hh*60+mm;
    if(previousMinute!==null && minute>previousMinute+720) dayOffset++;
    previousMinute=minute;
    const date=new Date(base);
    date.setUTCDate(date.getUTCDate()-dayOffset);
    date.setUTCHours(hh,mm,ss,0);
    const topText=cells[3]||"";
    const matchedToken=topText.match(/(?:[x×]\s*(\d+(?:\.\d+)?)\s*✓|✓\s*[x×]\s*(\d+(?:\.\d+)?))/i);
    const topSlotMultiplier=matchedToken?Number(matchedToken[1]||matchedToken[2]):null;
    const matched=Boolean(matchedToken)||/matched/i.test(topText);
    const topSlot=topText.replace(/\s*(?:✓|matched)\s*/gi,"").trim();
    const at=date.toISOString();
    rows.push({round_id:"spinlogs-"+at+"-"+outcome,outcome,top_slot:topSlot,top_slot_matched:matched,top_slot_multiplier:topSlotMultiplier,result_multiplier:cells[2]||"",at,source:"SpinLogs"});
  }
  return {sourceTime:stamp,rounds:rows};
}
async function getLiveRounds(){
  if(Date.now()-liveCache.at<5000 && liveCache.at) return liveCache;
  if(liveFetchPromise) return liveFetchPromise;
  liveFetchPromise=(async()=>{
    try{
      const response=await fetch("https://spinlogs.com/crazy-time/",{
        headers:{"user-agent":"CrazyTimeAnalytics/1.0 (public results page reader)","accept":"text/html"},
        signal:AbortSignal.timeout(12000)
      });
      if(!response.ok) throw new Error("SpinLogs returned HTTP "+response.status);
      const html=await response.text();
      const parsed=parseSpinLogs(html);
      if(!parsed.rounds.length) throw new Error("No settled rounds found in SpinLogs page");
      liveCache={at:Date.now(),rounds:parsed.rounds,sourceTime:parsed.sourceTime,error:null};
    }catch(error){
      liveCache={...liveCache,at:Date.now(),error:error.message};
    }finally{liveFetchPromise=null;}
    return liveCache;
  })();
  return liveFetchPromise;
}

app.get("/api/status",(_req,res)=>res.json({ok:true,mode:"spinlogs-auto"}));
app.get("/api/bot/analysis",authorizeBot,async(req,res)=>{
  const data=await getLiveRounds();
  if(!data.rounds.length)return res.status(502).json({ok:false,error:data.error||"Live feed unavailable",source:"SpinLogs"});
  const raw=Number(req.query.starting_balance??10000);
  if(!Number.isFinite(raw)||raw<0||raw>1000000000)return res.status(400).json({ok:false,error:"starting_balance must be between 0 and 1000000000"});
  res.json({ok:true,checked_at:new Date(data.at).toISOString(),source_time:data.sourceTime,analysis:buildBotAnalysis(data.rounds,raw)});
});
app.get("/api/live",async(_req,res)=>{
  const data=await getLiveRounds();
  if(!data.rounds.length) return res.status(502).json({ok:false,error:data.error||"Live feed unavailable",source:"SpinLogs"});
  res.json({ok:true,source:"SpinLogs",sourceUrl:"https://spinlogs.com/crazy-time/",sourceTime:data.sourceTime,checkedAt:new Date(data.at).toISOString(),rounds:data.rounds});
});
app.get("*",(_req,res)=>res.sendFile(path.join(root,"public","index.html")));
app.listen(port,"0.0.0.0",()=>console.log("Crazy Time panel listening on "+port));
