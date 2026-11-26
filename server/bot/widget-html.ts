/**
 * HTML «Виджета дня» (Bot API 10.4, HTML widgets). Код фиксирован при отправке,
 * бот меняет только chat_data. Сеть недоступна: всё общение — TelegramWidget.request().
 * Состояние: { v, d, r:[[id,text,time]], t:[[id,text,step,total]], o:[[id,title,step,total,stepName]], p:[[id,text,status]], n:[r,t,o,p] }
 */
export const WIDGET_HTML = `<style>
body{margin:0;padding:0;font-size:15px}
.w{padding:14px 14px max(10px,env(safe-area-inset-bottom))}
.h{display:flex;align-items:baseline;justify-content:space-between;margin:0 2px 10px}
.t{font-size:22px;font-weight:700;letter-spacing:-.3px}
.d{color:var(--tg-theme-hint-color);font-size:13px}
.s{color:var(--tg-theme-hint-color);font-size:12px;text-transform:uppercase;letter-spacing:.4px;margin:12px 4px 6px}
.g{background:var(--tg-theme-secondary-bg-color);border-radius:14px;overflow:hidden}
.r{display:flex;align-items:center;gap:10px;padding:9px 10px 9px 12px;min-height:30px}
.r+.r{border-top:.5px solid var(--tg-theme-section-separator-color)}
.x{flex:1;min-width:0}
.l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m{color:var(--tg-theme-hint-color);font-size:12px;margin-top:2px;display:flex;align-items:center;gap:6px}
.bar{display:flex;gap:3px}
.bar i{width:14px;height:4px;border-radius:2px;background:var(--tg-theme-section-separator-color)}
.bar i.on{background:var(--tg-theme-button-color)}
button{border:0;border-radius:999px;padding:6px 11px;font-size:13px;font-weight:600;background:var(--tg-theme-bg-color);color:var(--tg-theme-link-color);white-space:nowrap}
button.ok{color:#34c759}
button[disabled]{opacity:.4}
.e{color:var(--tg-theme-hint-color);text-align:center;padding:18px 8px;font-size:14px}
.more{color:var(--tg-theme-hint-color);font-size:12px;padding:6px 12px 8px}
.err{color:var(--tg-theme-destructive-text-color);font-size:12px;text-align:center;min-height:14px;margin-top:6px}
</style>
<div class="w"><div class="h"><span class="t">Сегодня</span><span class="d" id="d"></span></div><div id="b"></div><div class="err" id="e"></div></div>
<script>
var W=window.TelegramWidget,S={};
function $(i){return document.getElementById(i)}
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function load(x){try{var j=JSON.parse(x);if(j&&(!S.v||j.v>=S.v))S=j}catch(e){}}
function bar(a,n){var h='<span class="bar">';for(var i=0;i<n;i++)h+='<i class="'+(i<=a?'on':'')+'"></i>';return h+'</span>'}
function btn(q,t,c){return '<button data-q="'+q+'" class="'+(c||'')+'">'+t+'</button>'}
function sec(title,rows,total){if(!rows.length)return '';var more=total>rows.length?'<div class="more">и ещё '+(total-rows.length)+'</div>':'';return '<div class="s">'+title+'</div><div class="g">'+rows.join('')+more+'</div>'}
function draw(){
 $('d').textContent=S.d||'';var n=S.n||[0,0,0,0],h='';
 h+=sec('Напоминания',(S.r||[]).map(function(x){return '<div class="r"><div class="x"><div class="l">'+esc(x[1])+'</div><div class="m">⏰ '+esc(x[2])+'</div></div>'+btn('rs:'+x[0],'+1ч')+btn('rd:'+x[0],'✓','ok')+'</div>'}),n[0]);
 h+=sec('Дела',(S.t||[]).map(function(x){return '<div class="r"><div class="x"><div class="l">'+esc(x[1])+'</div><div class="m">'+bar(x[2],x[3])+'</div></div>'+btn('on:'+x[0],x[2]+2>=x[3]?'✓ Готово':'▶︎ Дальше',x[2]+2>=x[3]?'ok':'')+'</div>'}),n[1]);
 h+=sec('Заказы',(S.o||[]).map(function(x){return '<div class="r"><div class="x"><div class="l">'+esc(x[1])+'</div><div class="m">'+bar(x[2],x[3])+' '+esc(x[4])+'</div></div>'+btn('on:'+x[0],'▶︎ Дальше')+'</div>'}),n[2]);
 h+=sec('Договорились',(S.p||[]).map(function(x){return '<div class="r"><div class="x"><div class="l">'+esc(x[1])+'</div><div class="m">'+(x[2]===0?'⏳ ждём подтверждения':x[2]===2?'⏰ срок наступил':'🤝 договорились')+'</div></div>'+(x[2]?btn('dd:'+x[0],'✓','ok'):'')+'</div>'}),n[3]);
 $('b').innerHTML=h||'<div class="g"><div class="e">На сегодня всё чисто ✨<br>Перешли боту сообщение, чтобы напомнить</div></div>';
}
document.addEventListener('click',function(ev){
 var b=ev.target&&ev.target.closest?ev.target.closest('button[data-q]'):null;if(!b||!W)return;
 b.disabled=true;$('e').textContent='';
 W.request(b.dataset.q).then(function(a){if(a&&a.result)load(a.result);draw();try{W.HapticFeedback.notificationOccurred('success')}catch(e){}},function(e){b.disabled=false;$('e').textContent=e.code==='NOT_ALLOWED'?'Открой чат с ботом':'Не получилось: '+e.code});
});
if(W){load(W.chatData);W.onEvent('chatDataChanged',function(){load(W.chatData);draw()});W.request('sync').then(function(a){if(a&&a.result){load(a.result);draw()}},function(){})}
draw();if(W)W.ready();
</script>`
