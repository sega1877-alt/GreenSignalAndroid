const KEY = "crazy-time-rounds-v1";
const $ = id => document.getElementById(id);
const labels = ["1","2","5","10","coin_flip","cash_hunt","pachinko","crazy_time"];
const names = {coin_flip:"Coin Flip",cash_hunt:"Cash Hunt",pachinko:"Pachinko",crazy_time:"Crazy Time"};
let rounds = load();

function load(){try{return JSON.parse(localStorage.getItem(KEY)||"[]")}catch{return []}}
function save(){localStorage.setItem(KEY,JSON.stringify(rounds))}
function outcome(r){return String(r.outcome ?? r.result ?? "unknown").toLowerCase().replaceAll(" ","_")}
function pretty(x){return names[x] || x.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase())}
function net(x){return x==="1"||x==="2"?10:-50}
function money(n){return `${n>0?"+":""}${n.toLocaleString("ru-RU")} ₽`}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}

function render(){
 const counts=Object.fromEntries(labels.map(x=>[x,0]));
 rounds.forEach(r=>{const o=outcome(r);if(counts[o]!==undefined)counts[o]++});
 const total=rounds.length, hits=counts["1"]+counts["2"], balance=rounds.reduce((a,r)=>a+net(outcome(r)),0);
 $("total").textContent=total.toLocaleString("ru-RU");
 $("hitRate").textContent=total?(hits/total*100).toFixed(1).replace(".",",")+"%":"—";
 $("hitCount").textContent=total?`${hits} из ${total} раундов`: "ожидаются данные";
 $("profit").textContent=money(balance); $("profit").className=balance>0?"good":balance<0?"bad":"";
 const last=rounds[0]; $("last").textContent=last?pretty(outcome(last)):"—";
 $("lastAt").textContent=last?(last.at||"время не указано"):"нет данных";
 $("bars").innerHTML=total?labels.map(x=>{const n=counts[x],p=n/total*100;return `<div class="barrow"><span>${esc(pretty(x))}</span><div class="track"><div class="fill" style="width:${p}%"></div></div><b>${p.toFixed(1)}%</b></div>`}).join(""):'<p class="empty">Пока нет раундов. Нажмите «Обновить историю».</p>';
 const tops=rounds.map(r=>r.top_slot).filter(v=>v!==undefined&&v!==null&&v!=="");
 $("topSlots").innerHTML=tops.length?tops.slice(0,20).map(v=>`<span class="chip">${esc(typeof v==="object"?JSON.stringify(v):v)}</span>`).join(""):"Провайдер пока не передал значения Top Slot.";
 $("roundRows").innerHTML=total?rounds.slice(0,50).map(r=>{const o=outcome(r),n=net(o),cls=o==="1"?"one":o==="2"?"two":"",ts=r.top_slot??"—";return `<tr><td>${esc(r.round_id??"—")}</td><td><span class="pill ${cls}">${esc(pretty(o))}</span></td><td>${esc(typeof ts==="object"?JSON.stringify(ts):ts)}</td><td>${esc(r.at??"—")}</td><td class="${n>0?"good":"bad"}">${money(n)}</td></tr>`}).join(""):'<tr><td colspan="5" class="empty">Нет сохранённых раундов</td></tr>';
}

async function status(){
 try{const r=await fetch("/api/status"),d=await r.json();$("dot").style.background=d.configured?"#63d7a2":"#e3ad57";$("statusText").textContent=d.configured?"Источник подключён":"Нужен API-ключ";
 if(d.configured){$("notice").className="notice ok";$("notice").textContent="Источник готов. Синхронизация выполняется только по нажатию кнопки, чтобы экономить бесплатные запросы."}
 }catch{$("statusText").textContent="Сервер недоступен"}
}
async function sync(){
 const btn=$("syncBtn");btn.disabled=true;btn.textContent="Загружаю…";
 try{
  const resp=await fetch("/api/history?limit=50");const data=await resp.json();
  if(!resp.ok)throw new Error(data.error||"Ошибка источника");
  const list=(data.rounds||[]).filter(r=>r&&r.type!=="gap");
  const map=new Map(rounds.map(r=>[String(r.round_id),r]));
  list.forEach(r=>map.set(String(r.round_id),r));
  rounds=[...map.values()].sort((a,b)=>new Date(b.at||0)-new Date(a.at||0));
  save();render();$("updated").textContent="Синхронизировано: "+new Date().toLocaleString("ru-RU");
  const u=data.usage||{};$("notice").className="notice ok";
  $("notice").textContent=`Получено ${list.length} записей. Запросов использовано: ${u.used??"н/д"} из ${u.limit??"лимит не передан"}.`;
 }catch(e){$("notice").className="notice error";$("notice").textContent=e.message}
 finally{btn.disabled=false;btn.textContent="Обновить историю"}
}
function csvCell(x){return '"'+String(x??"").replaceAll('"','""')+'"'}
$("syncBtn").addEventListener("click",sync);
$("exportBtn").addEventListener("click",()=>{
 const rows=[["round_id","outcome","multiplier","top_slot","at"],...rounds.map(r=>[r.round_id,outcome(r),r.multiplier,r.top_slot,r.at])];
 const blob=new Blob(["\ufeff"+rows.map(row=>row.map(csvCell).join(";")).join("\n")],{type:"text/csv;charset=utf-8"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="crazy-time-history.csv";a.click();URL.revokeObjectURL(a.href);
});
$("importFile").addEventListener("change",async e=>{
 const f=e.target.files[0];if(!f)return;
 try{
  const text=await f.text(),lines=text.replace(/^\uFEFF/,"").trim().split(/\r?\n/),sep=lines[0].includes(";")?";":",";
  const parse=line=>line.split(sep).map(x=>x.replace(/^"|"$/g,"").replaceAll('""','"'));
  const head=parse(lines.shift()).map(x=>x.trim());
  const incoming=lines.map(line=>{const vals=parse(line),o=Object.fromEntries(head.map((h,i)=>[h,vals[i]]));return {round_id:o.round_id||o.id||crypto.randomUUID(),outcome:o.outcome||o.result,at:o.at||o.timestamp,multiplier:o.multiplier,top_slot:o.top_slot}}).filter(r=>r.outcome);
  const map=new Map(rounds.map(r=>[String(r.round_id),r]));incoming.forEach(r=>map.set(String(r.round_id),r));rounds=[...map.values()];save();render();$("notice").textContent=`Импортировано строк: ${incoming.length}.`;
 }catch(err){$("notice").className="notice error";$("notice").textContent="Не удалось прочитать CSV: "+err.message}
 e.target.value="";
});
render();status();
