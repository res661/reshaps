/**
 * Виджет Общего огонька в личке бота (Bot API 10.4, sendWidget). HTML фиксирован, меняется только chat_data.
 * Виджет офлайн: состояние пишет бот (editMessageWidgetData), действия идут запросами (widget_query) в ту же логику.
 */
import { FLAME_PATHS, flamePalette } from './palette.ts'
import { MOODS, type Flame } from './types.ts'
import { nextMilestone, streakOf, tierOf, visualOf, dayKey, partnerOf } from './logic.ts'

/** Компактное состояние для chat_data (≤1024 байт). Имена режем, чтобы влезало. */
export function widgetState(f: Flame, uid: number, at = Date.now()) {
  const today = dayKey(at, f.tz)
  const day = f.days[today] ?? {}
  const me = f.members.find((m) => m.id === uid)
  const partner = partnerOf(f, uid)
  const visual = visualOf(f, at)
  const ms = nextMilestone(f.total)
  return {
    r: f.rev,
    id: f.id,
    s: f.status === 'pending' ? 'wait' : visual,
    t: tierOf(f),
    d: streakOf(f, at),
    T: f.total,
    n: ms.next ?? 0,
    g: Math.round(ms.progress * 100),
    m: MOODS.indexOf(f.mood),
    a: [(me?.name ?? 'Ты').slice(0, 20), day[String(uid)] ? 1 : 0],
    b: [(partner?.name ?? '').slice(0, 20), partner && day[String(partner.id)] ? 1 : 0],
    c: flamePalette(f.status === 'pending' ? 'wait' : visual, tierOf(f)).slice(0, 3),
  }
}
export type WidgetState = ReturnType<typeof widgetState>

/** HTML виджета: SVG-пламя (не эмодзи), CSS-анимации transform, родные кнопки клиента. */
export function widgetHtml(): string {
  const P = FLAME_PATHS
  return `<style>
body{margin:0;padding:8px 12px 12px;font:15px system-ui;text-align:center;user-select:none}
#v{display:block;width:150px;height:150px;margin:0 auto -4px}
#sc{transform-origin:60px 134px;transition:transform .7s cubic-bezier(.3,1.5,.5,1)}
#fl{transform-origin:60px 134px;animation:a 2.6s ease-in-out infinite}
#md{transform-origin:60px 132px;animation:b 1.9s ease-in-out infinite}
#co{transform-origin:60px 131px;animation:b 1.3s ease-in-out infinite reverse}
.k1 #fl{animation-duration:1.5s}.k2 #fl{animation-name:p;animation-duration:1.2s}.k3 #fl{animation-duration:4.5s}
.weak #fl{animation-duration:4s}
#o circle{transform-origin:60px 80px;animation:o 9s linear infinite}
.sp circle{animation:u 1s ease-out forwards}
@keyframes a{0%,100%{transform:scale(1,1) skewX(0)}50%{transform:scale(1.04,.97) skewX(2deg)}}
@keyframes p{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(4deg) scale(1.05)}}
@keyframes b{0%,100%{transform:scale(1)}50%{transform:scale(.94,1.06)}}
@keyframes o{to{transform:rotate(360deg)}}
@keyframes u{0%{transform:translate(0,0) scale(1)}100%{transform:translate(var(--x),-60px) scale(0)}}
@keyframes q{0%{transform:scale(1)}40%{transform:scale(1.25)}100%{transform:scale(1)}}
.hit #sc{animation:q .5s ease-out}
h3{margin:2px 0 0;font-size:17px}
#h{color:var(--tg-theme-hint-color);font-size:13px;margin:2px 0 8px}
#r{display:flex;gap:6px;justify-content:center;margin:0 0 8px;flex-wrap:wrap}
#r span{padding:3px 9px;border-radius:12px;background:var(--tg-theme-secondary-bg-color);font-size:13px}
#r .y{color:var(--tg-theme-button-text-color);background:var(--tg-theme-button-color)}
#bar{height:5px;border-radius:3px;background:var(--tg-theme-secondary-bg-color);margin:0 4px 10px;overflow:hidden}
#bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,#ffb547,#ff5a36);transition:width .6s}
#bt{display:flex;gap:8px}#bt button{flex:1}
#m{min-height:16px;font-size:12px;color:var(--tg-theme-hint-color);margin-top:6px}
</style>
<svg id="v" viewBox="0 0 120 140"><defs><radialGradient id="au"><stop id="s0" offset="0" stop-color="#ff8c3c" stop-opacity=".45"/><stop id="s1" offset="1" stop-color="#ff8c3c" stop-opacity="0"/></radialGradient></defs>
<circle cx="60" cy="96" r="58" fill="url(#au)"/><g id="o"></g>
<g id="sc"><g id="fl"><path id="p0" fill="#ff6b2c" d="${P.outer}"/><g id="md"><path id="p1" fill="#ffb547" d="${P.mid}"/></g><g id="co"><path id="p2" fill="#fff6c8" d="${P.core}"/></g></g></g><g id="sp"></g></svg>
<h3 id="t"></h3><div id="h"></div><div id="r"></div><div id="bar"><i id="g"></i></div>
<div id="bt"><button id="s">Поддержать</button><button id="k">Отправить искру</button></div><div id="m"></div>
<script>
var W=window.TelegramWidget,S=null,$=function(i){return document.getElementById(i)},NS='http://www.w3.org/2000/svg';
function P(x){try{return JSON.parse(x)}catch(e){return null}}
function dw(n){var a=n%100,b=a%10;return a>10&&a<20?'дней':b==1?'день':b>1&&b<5?'дня':'дней'}
var SC={wait:.55,small:.62,steady:.8,big:1,special:1.08,weak:.5};
function el(t,a){var e=document.createElementNS(NS,t);for(var k in a)e.setAttribute(k,a[k]);return e}
function draw(){if(!S)return;var c=S.c||[];['p2','p1','p0'].forEach(function(id,i){$(id).setAttribute('fill',c[i]||'#f80')});
var ac=S.s=='weak'?'#7d93b2':c[2]||'#f80';$('s0').setAttribute('stop-color',ac);$('s1').setAttribute('stop-color',ac);
$('sc').style.transform='scale('+(SC[S.s]||.7)+')';document.body.className=(S.s=='weak'?'weak ':'')+'k'+(S.m||0);
var o=$('o');if(o.childNodes.length!=S.t){o.innerHTML='';for(var i=0;i<S.t;i++){var a=i/S.t*6.283;var ci=el('circle',{cx:60+Math.cos(a)*52,cy:80+Math.sin(a)*52,r:2.2,fill:c[1]||'#fc6'});ci.style.animationDelay=-i*1.3+'s';o.appendChild(ci)}}
var wait=S.s=='wait';$('t').textContent=wait?'Огонёк ждёт второго':S.d?S.d+' '+dw(S.d)+' вместе':S.s=='weak'?'Огонёк ослаб':'Общий огонёк';
$('h').textContent=wait?'Отправь приглашение из Mini App':S.T?'Всего совместных дней: '+S.T+(S.n?' · до этапа '+S.n:''):'Поддержите его оба сегодня';
var r=$('r');r.innerHTML='';[S.a,S.b].forEach(function(m,i){if(!m||!m[0])return;var s=document.createElement('span');s.textContent=(i?m[0]:'Ты')+(m[1]?' ✓':' · ещё нет');if(m[1])s.className='y';r.appendChild(s)});
$('g').style.width=(S.g||0)+'%';$('s').disabled=wait||!!(S.a&&S.a[1]);$('s').textContent=S.a&&S.a[1]?'Поддержано ✓':'Поддержать';$('k').disabled=wait}
function sp(){var g=$('sp');g.innerHTML='';for(var i=0;i<6;i++){var ci=el('circle',{cx:60,cy:96,r:2.6,fill:(S&&S.c[0])||'#fff'});ci.style.setProperty('--x',(i-2.5)*14+'px');ci.style.animationDelay=i*.05+'s';g.appendChild(ci)}g.setAttribute('class','sp');document.body.classList.add('hit');setTimeout(function(){document.body.classList.remove('hit')},520)}
function ask(a){if(!W||!S)return;if(a=='k')sp();$('m').textContent='…';W.request(a+':'+S.id).then(function(r){var o=P(r.result)||{};if(o.st&&(!S||o.st.r>=S.r))S=o.st;$('m').textContent=o.m||'';draw();if(o.b){sp();setTimeout(sp,300)}W.HapticFeedback&&W.HapticFeedback.notificationOccurred('success')},function(e){$('m').textContent=e.code=='RATE_LIMITED'?'Не так быстро':e.code=='NOT_ALLOWED'?'Открой чат с ботом':'Не дошло — попробуй ещё раз'})}
$('s').onclick=function(){ask('s')};$('k').onclick=function(){ask('k')};$('v').onclick=function(){ask('k')};
S=P(W&&W.chatData);draw();
if(W){W.onEvent('chatDataChanged',function(){var n=P(W.chatData);if(n&&(!S||n.r>=S.r)){S=n;draw()}});if(S)W.request('r:'+S.id).then(function(r){var o=P(r.result);if(o&&o.st&&o.st.r>=S.r){S=o.st;draw()}},function(){});W.ready&&W.ready()}
</script>`
}
