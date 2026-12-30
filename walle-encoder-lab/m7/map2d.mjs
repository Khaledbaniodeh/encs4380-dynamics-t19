// The maze from above as one SVG: what the robot knows, what it has not seen, where it drove, and what differs from the real maze.
import {DIRS,key,edgesOf,edgeState,edgeDelta,refSide} from './analyzer.mjs?v=5';
export const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const C=44,L=24,T=8,B=22;
const f=v=>+v.toFixed(1),many=(n,w)=>n+' '+w+(n===1?'':'s');
export const place=(h,x,y)=>[L+(x+.5)*C,T+(h-y-.5)*C];
export function drawMap({w,h,goal=null,cells,ref=null,before=null,moves=[],parts=[],upto=Infinity,visits=null,path=null,pick=null,edit=false,title='Maze'}){
 const W=L+w*C+T,H=T+h*C+B,at=(x,y)=>place(h,x,y),same=ref&&ref.w===w&&ref.h===h,out=[];let walls=0,open=0,bad=0;
 out.push(`<rect class="ground" x="${L-5}" y="${T-5}" width="${w*C+10}" height="${h*C+10}" rx="4"/>`);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const [cx,cy]=at(x,y),n=(cells[key(x,y)]||[]).filter(v=>v!=='?').length,g=goal&&x>=goal[0]&&x<=goal[2]&&y>=goal[1]&&y<=goal[3],kind=g?'goal':x===0&&y===0?'start':n===4?'full':n>0?'some':'none';
  out.push(`<rect class="c ${kind}${pick&&pick[0]===x&&pick[1]===y?' pick':''}" data-cell="${x},${y}" x="${cx-C/2+.4}" y="${cy-C/2+.4}" width="${C-.8}" height="${C-.8}"/>`);
  if(g){let d='';const a=cx-C/2,b=cy-C/2;for(let q=8;q<C*2;q+=11)d+=`M${f(a+Math.max(0,q-C))} ${f(b+Math.min(C,q))}L${f(a+Math.min(C,q))} ${f(b+Math.max(0,q-C))}`;out.push(`<path class="hatch" d="${d}"/>`);}
  if(g||kind==='start')out.push(`<text class="name" x="${cx}" y="${cy+C/2-6}">${g?'Goal':'Start'}</text>`);
  const v=visits?.get(key(x,y));if(v)out.push(`<text class="visits" x="${cx+C/2-6}" y="${cy-C/2+13}">${v}</text>`);
 }
 for(let x=0;x<w;x++)out.push(`<text class="axis" x="${at(x,0)[0]}" y="${H-6}">${x}</text>`);for(let y=0;y<h;y++)out.push(`<text class="axis" x="${L/2-2}" y="${at(0,y)[1]+4}">${y}</text>`);
 // Paths first, so a wall always stays readable on top of them
 for(const p of parts){let d='',end=null,o=(p-1)*6;for(const m of moves.slice(0,upto)){if(m.phase!==p||m.inBounds===false||m.fromIn===false)continue;const [a,b]=at(...m.from),[c,e]=at(...m.to);if(!m.adjacent){end=null;d+=`M${f(c+o)} ${f(e+o)}L${f(c+o)} ${f(e+o)}`;}else{if(!end||end[0]!==a||end[1]!==b)d+=`M${f(a+o)} ${f(b+o)}`;d+=`L${f(c+o)} ${f(e+o)}`;}end=[c,e];}
  if(d){d=d.replace(/M[\d. ]+L([\d. ]+)(?=M|$)/g,(s,q)=>s.startsWith('M'+q+'L')?'':s);out.push(`<path class="route p${p}" d="${d}"/>`);if(end)out.push(`<circle class="end p${p}" cx="${end[0]+o}" cy="${end[1]+o}" r="4"/>`);}}
 if(path?.length>1)out.push(`<path class="short" d="M${path.map(c=>at(...c).join(' ')).join('L')}"/>`);
 const solid=edgesOf(w,h).filter(e=>['1','x'].includes(edgeState(cells,e).state)).map(e=>e.o==='h'?`M${L+e.lx*C} ${T+(h-e.ly)*C}h${C}`:`M${L+e.lx*C} ${T+(h-e.ly)*C}v${-C}`).join('');out.push(`<path class="shade" d="${solid}"/><path class="rim" d="${solid}"/>`);
 for(const e of edgesOf(w,h)){
  const s=edgeState(cells,e).state,q=e.o==='h'?[L+e.lx*C,T+(h-e.ly)*C,L+(e.lx+1)*C,T+(h-e.ly)*C]:[L+e.lx*C,T+(h-e.ly)*C,L+e.lx*C,T+(h-e.ly-1)*C],xy=`x1="${q[0]}" y1="${q[1]}" x2="${q[2]}" y2="${q[3]}"`;
  if(s==='1'||s==='x'){walls++;out.push(`<line class="${s==='x'?'clash':'w'}" ${xy}/>`);}else if(s==='?'){open++;out.push(`<line class="q" ${xy}/>`);}
  if(before&&edgeDelta(before,cells,e)==='changed')out.push(`<line class="moved" ${xy}/>`);
  if(same&&s!=='?'&&s!==refSide(ref,e)){bad++;const [x,y]=[(q[0]+q[2])/2,(q[1]+q[3])/2];out.push(`<g class="bad" data-real="${refSide(ref,e)}"><line ${xy}/><circle cx="${x}" cy="${y}" r="8"/><path d="M${x-3} ${y-3}l6 6m0 -6l-6 6"/></g>`);}
  if(edit&&e.a&&e.b){const {x,y,d}=e.a;out.push(`<line class="hit" ${xy} data-side="${x},${y},${d}" tabindex="0" role="checkbox" aria-checked="${s==='1'}" aria-label="Wall between cell ${x}, ${y} and cell ${x+DIRS[d][0]}, ${y+DIRS[d][1]}"/>`);}
 }
 for(let x=0;x<=w;x++)for(let y=0;y<=h;y++)out.push(`<rect class="post" x="${L+x*C-3}" y="${T+y*C-3}" width="6" height="6" rx="1"/>`);
 const say=`${title}. ${w} by ${h} maze${goal?', goal at cell '+goal[0]+', '+goal[1]:''}. ${many(walls,'wall')}, ${many(open,'side')} not seen yet.${same?' '+(bad===1?'1 side differs':many(bad,'side')+' differ')+' from the real maze.':''}`;
 return `<svg class="map2d${edit?' edit':''}" viewBox="0 0 ${W} ${H}" role="${edit?'group':'img'}" aria-label="${esc(say)}">${out.join('')}</svg>`;
}
