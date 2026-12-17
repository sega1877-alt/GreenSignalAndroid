const KEY="crazy-time-rounds-v2", $=id=>document.getElementById(id);
const labels=["1","2","5","10","coin_flip","cash_hunt","pachinko","crazy_time"], names={coin_flip:"Coin Flip",cash_hunt:"Cash Hunt",pachinko:"Pachinko",crazy_time:"Crazy Time"};
let rounds=load();function load(){try{return JSON.parse(localStorage.getItem(KEY)||"[]")}catch{return []}}function save(){localStorage.setItem(KEY,JSON.stringify(rounds.slice(0,500)))}
function outcome(r){return String(r.outcome??r.result??"").toLowerCase().replaceAll(" ","_")}function pretty(x){return names[x]||x.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase())}function net(r){const o=typeof r==="string"?r:outcome(r);if(o!=="1"&&o!=="2")return -50;const raw=typeof r==="string"?"":String(r.top_slot||"");const m=typeof r==="object"&&r.top_slot_matched?(Number(raw.match(/(?:x|×)\s*(\d+(?:\.\d+)?)/i)?.[1])||1):1;return o==="1"?30*m-50:40*m-50;}function money(n){return (n>0?"+":"")+n.toLocaleString("ru-RU")+" ₽"}function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function render(){const counts=Object.fromEntries(labels.map(x=>[x,0]));rounds.forEach(r=>{if(counts[outcome(r)]!==undefined)counts[outcome(r)]++});const total=rounds.length,hits=counts["1"]+counts["2"],balance=rounds.reduce((a,r)=>a+net(r),0);
$("total").textContent=total;$("hitRate").textContent=total?(hits/total*100).toFixed(1)+"%":"—";$("hitCount").textContent=total?hits+" из "+total+" раундов":"добавьте результаты";$("profit").textContent=money(balance);$("profit").className=balance>0?"good":balance<0?"bad":"";const last=rounds[0];$("last").textContent=last?pretty(outcome(last)):"—";$("lastAt").textContent=last?(last.at||"время не указано"):"нет данных";
$("bars").innerHTML=total?labels.map(x=>{const p=counts[x]/total*100;return '<div class="barrow"><span>'+esc(pretty(x))+'</span><div class="track"><div class="fill" style="width:'+p+'%"></div></div><b>'+p.toFixed(1)+'%</b></div>'}).join(""):'<p class="empty">Добавьте первый раунд.</p>';
const tops=rounds.map(r=>r.top_slot).filter(Boolean);$("topSlots").innerHTML=tops.length?tops.slice(0,30).map(v=>'<span class="chip">'+esc(v)+'</span>').join(""):"Пока нет данных.";
$("roundRows").innerHTML=total?rounds.slice(0,100).map((r,i)=>{const o=outcome(r),n=net(r);return '<tr><td>'+esc(r.round_id??(total-i))+'</td><td><span class="pill '+(o==="1"?"one":o==="2"?"two":"")+'">'+esc(pretty(o))+'</span></td><td>'+esc((r.top_slot||"—")+(r.top_slot_matched?" ✓":""))+'</td><td>'+esc(r.at||"—")+'</td><td class="'+(n>0?"good":"bad")+'">'+money(n)+'</td></tr>'}).join(""):'<tr><td colspan="5" class="empty">Нет сохранённых раундов</td></tr>'}
$("roundForm").addEventListener("submit",e=>{e.preventDefault();const at=$("roundTime").value?new Date($("roundTime").value).toISOString():new Date().toISOString();rounds.unshift({round_id:crypto.randomUUID(),outcome:$("outcome").value,top_slot:$("topSlot").value.trim(),top_slot_matched:$("topMatched").checked,at});rounds=rounds.slice(0,500);save();render();$("topSlot").value="";$("topMatched").checked=false;$("roundTime").value="";$("notice").textContent="Раунд добавлен и сохранён локально."});
function cell(x){return '"'+String(x??"").replaceAll('"','""')+'"'}$("exportBtn").addEventListener("click",()=>{const rows=[["round_id","outcome","top_slot","at"],...rounds.map(r=>[r.round_id,outcome(r),r.top_slot,r.at])];const blob=new Blob(["\ufeff"+rows.map(row=>row.map(cell).join(";")).join("\n")],{type:"text/csv;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="crazy-time-history.csv";a.click();URL.revokeObjectURL(a.href)});
$("importFile").addEventListener("change",async e=>{const f=e.target.files[0];if(!f)return;try{const lines=(await f.text()).replace(/^\uFEFF/,"").trim().split(/\r?\n/),sep=lines[0].includes(";")?";":",",parse=line=>line.split(sep).map(x=>x.replace(/^"|"$/g,"").replaceAll('""','"')),head=parse(lines.shift()).map(x=>x.trim().toLowerCase());const incoming=lines.map(line=>{const v=parse(line),o=Object.fromEntries(head.map((h,i)=>[h,v[i]]));return {round_id:o.round_id||o.id||crypto.randomUUID(),outcome:o.outcome||o.result,top_slot:o.top_slot||o.multiplier,top_slot_matched:/^(true|1|yes|matched|✓)$/i.test(o.top_slot_matched||o.matched||""),at:o.at||o.timestamp}}).filter(r=>labels.includes(outcome(r)));const map=new Map(rounds.map(r=>[String(r.round_id),r]));incoming.forEach(r=>map.set(String(r.round_id),r));rounds=[...map.values()].slice(0,500);save();render();$("notice").textContent="Импортировано записей: "+incoming.length+"."}catch(err){$("notice").className="notice error";$("notice").textContent="Ошибка CSV: "+err.message}e.target.value=""});
$("clearBtn").addEventListener("click",()=>{if(confirm("Удалить всю локальную историю? Сначала экспортируйте CSV.")){rounds=[];save();render();$("notice").textContent="История очищена."}});render();

// Automatic public-feed sync: polls only while this dashboard is open.
let liveSyncBusy=false;
async function syncLiveFeed(){
  if(liveSyncBusy || document.hidden) return;
  liveSyncBusy=true;
  try{
    const response=await fetch("/api/live",{cache:"no-store"});
    const data=await response.json();
    if(!response.ok || !data.ok) throw new Error(data.error||"Источник временно недоступен");
    const known=new Set(rounds.map(r=>String(r.round_id)));
    const fresh=data.rounds.filter(r=>!known.has(String(r.round_id)));
    const merged=new Map(rounds.map(r=>[String(r.round_id),r]));
    data.rounds.forEach(r=>merged.set(String(r.round_id),{...(merged.get(String(r.round_id))||{}),...r}));
    rounds=[...merged.values()].sort((a,b)=>new Date(b.at||0)-new Date(a.at||0)).slice(0,500);
    if(fresh.length || data.rounds.length){
      save();
      render();
    }
    const notice=$("notice");
    notice.className="notice ok";
    notice.textContent="Автосканирование включено · SpinLogs · проверено "+new Date(data.checkedAt).toLocaleTimeString("ru-RU")+" · новых раундов: "+fresh.length+" · получено записей: "+data.rounds.length+".";
    const status=document.querySelector(".status span");
    if(status) status.textContent="Автосканирование · SpinLogs";
  }catch(error){
    const notice=$("notice");
    notice.className="notice";
    notice.textContent="Автосканирование: источник временно не ответил ("+error.message+"). Повтор через 30 секунд.";
    const status=document.querySelector(".status span");
    if(status) status.textContent="Ожидание источника";
  }finally{liveSyncBusy=false;}
}
syncLiveFeed();
setInterval(syncLiveFeed,20000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden) syncLiveFeed();});
window.addEventListener("focus",syncLiveFeed);
window.addEventListener("online",syncLiveFeed);
window.addEventListener("pageshow",()=>{if(!document.hidden) syncLiveFeed();});
