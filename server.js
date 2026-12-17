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

function buildBotAnalysis(rounds,startingBalance){
  let balance=startingBalance,losses=0,peak=startingBalance,maxDrawdown=0,profit=0;
  let wins=0,lossRounds=0,skipped=0;
  const ordered=[...rounds].sort((a,b)=>new Date(a.at)-new Date(b.at));
  for(const r of ordered){
    const bet1=30*2**losses,bet2=20*2**losses,totalBet=bet1+bet2;
    if(balance<totalBet){skipped++;continue;}
    const outcome=String(r.outcome||"").toLowerCase();
    const raw=Number(String(r.result_multiplier??"1").trim().replace(/^[x×]\s*/i,""))||1;
    const multiplier=outcome==="2"?(raw>2?raw:1):(raw>1?raw:1);
    let payout=0;
    if(outcome==="1")payout=bet1*(multiplier+1);
    else if(outcome==="2")payout=bet2*(2*multiplier+1);
    const change=payout-totalBet;
    balance+=change;profit+=change;
    if(change>0)wins++;else lossRounds++;
    peak=Math.max(peak,balance);
    maxDrawdown=Math.max(maxDrawdown,peak-balance);
    if((outcome==="1"&&raw>1)||(outcome==="2"&&raw>2))losses=0;
    else if(outcome!=="1"&&outcome!=="2")losses++;
  }
  const counts={ "1":0,"2":0,"5":0,"10":0,coin_flip:0,cash_hunt:0,pachinko:0,crazy_time:0 };
  for(const r of rounds){const key=String(r.outcome||"").toLowerCase();if(Object.hasOwn(counts,key))counts[key]++;}
  return {source:"SpinLogs",round_count:rounds.length,starting_balance:startingBalance,balance:Number(balance.toFixed(2)),net_profit:Number(profit.toFixed(2)),profitable_rounds:wins,nonprofitable_rounds:lossRounds,skipped_rounds:skipped,max_drawdown:Number(maxDrawdown.toFixed(2)),next_bet:{sector_1:30*2**losses,sector_2:20*2**losses,total:50*2**losses,loss_streak:losses},frequency:counts,latest_round:rounds[0]||null,calculation_note:"Historical simulation only; not a prediction or betting signal."};
}
function authorizeBot(req,res,next){
  const token=process.env.BOT_API_TOKEN;
  if(!token)return res.status(503).json({ok:false,error:"BOT_API_TOKEN is not configured"});
  const supplied=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(supplied!==token)return res.status(401).json({ok:false,error:"Unauthorized"});
  next();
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
app.listen(port,"0.0.0.0",()=>{
  console.log("Crazy Time panel listening on "+port);
  getLiveRounds();
  setInterval(getLiveRounds,15000);
});
