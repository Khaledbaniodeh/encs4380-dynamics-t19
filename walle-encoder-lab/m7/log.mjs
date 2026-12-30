// Reads one saved or live robot log. The analyzer finds the moves, the phases and the map dumps; this file adds what M7 needs on top:
// the time stamps this page writes in front of each line while it is connected, every single wall reading, and the map at any move.
import {parseLog,splitLines,DIRS,key,opp} from './analyzer.mjs?v=5';
const STAMP=/^\[\s*(\d+(?:\.\d+)?)\] /,LOOK=/Sensing cell \((-?\d+),(-?\d+)\), heading=([0-3])/,SEEN=/(?:^|\s)(Front|Right|Left): (WALL|OPEN)\b/,MM=/HAL sense L=(-?\d+) F=(-?\d+) R=(-?\d+)/,FAULT=/\bHAL (?:STOP|FAULT\b).*$/,LIVE=/\bHAL live (forward|turn|align) t=(\d+) L=(-?[\d.]+) R=(-?[\d.]+) deg=(-?[\d.]+) l=(-?\d+) f=(-?\d+) r=(-?\d+)/;
export const SENSORS=['left','front','right'],TURN={front:0,right:1,left:3};
export const stamp=s=>'['+s.toFixed(3).padStart(8)+'] ';

// One line of the robot while its wheels move: its own clock, how far each wheel went and how far it turned since this piece began, and the three sensors
export function liveLine(l){const m=LIVE.exec(l);return m?{op:m[1]==='forward'?'drive':m[1],s:+m[2]/1000,l:+m[3],r:+m[4],deg:+m[5],mm:{left:+m[6],front:+m[7],right:+m[8]}}:null;}

export function readLog(text,opts){
 const times=[],lines=splitLines(text).map((l,i)=>{const m=STAMP.exec(l);times[i]=m?+m[1]:null;return m?l.slice(m[0].length):l;}),run=parseLog(lines,opts),senses=[],faults=[],live=[];
 let mm=null,now=null,at=0;
 for(let i=run.range[0]-1;i<run.range[1];i++){
  const l=lines[i];if(!l)continue;while(at<run.moves.length&&run.moves[at].line<=i+1)at++;let m;
  if(l.includes('HAL live')&&(m=liveLine(l)))live.push({...m,line:i+1,moveIndex:at});
  else if((m=MM.exec(l)))mm={left:+m[1],front:+m[2],right:+m[3]};
  else if((m=LOOK.exec(l))){now={line:i+1,x:+m[1],y:+m[2],heading:+m[3],moveIndex:at,phase:run.moves[at-1]?.phase??0,mm,see:{}};mm=null;senses.push(now);}
  else if(now&&(m=SEEN.exec(l)))now.see[m[1].toLowerCase()]??=m[2]==='WALL'?'1':'0';
  else if((m=FAULT.exec(l)))faults.push({line:i+1,moveIndex:at,text:m[0]});
 }
 // Browser times say when a line reached the page, in small heaps. The robot's own clock is steadier, so live lines keep its rhythm and only the shift comes from the page. A line can come late but never early, so the quickest ones tell the shift.
 const stamped=times.some(t=>t!==null);let shift=0;
 if(live.length&&stamped){const d=live.map(s=>times[s.line-1]).map((t,i)=>t===null?null:t-live[i].s).filter(v=>v!==null).sort((a,b)=>a-b);shift=d[Math.floor(d.length*.05)]??0;}
 for(const s of live)s.t=s.s+shift;
 if(live.length&&!stamped){let t=live[0].s,n=0;for(let i=run.range[0]-1;i<run.range[1];i++){while(live[n]&&live[n].line<=i+1)t=live[n++].s;times[i]=t;}}
 return {live,shift,clock:stamped?'page':live.length?'robot':null,lines,times,timed:times.some(t=>t!==null),run,senses:senses.filter(s=>s.x>=0&&s.y>=0&&s.x<run.w&&s.y<run.h&&Object.keys(s.see).length),faults};
}
export const inside=(run,x,y)=>x>=0&&y>=0&&x<run.w&&y<run.h;
export function blank(w,h){const c={};for(let y=0;y<h;y++)for(let x=0;x<w;x++)c[key(x,y)]=[y===h-1?'1':'?',x===w-1?'1':'?',y===0?'1':'?',x===0?'1':'?'];return c;}
export function setSide(run,cells,x,y,d,v){cells[key(x,y)][d]=v;const nx=x+DIRS[d][0],ny=y+DIRS[d][1];if(inside(run,nx,ny))cells[key(nx,ny)][opp(d)]=v;}

// What the robot knew after u moves. From its wall readings when the log has them, otherwise from the map dump of that part of the run.
export function mapAt(run,senses,u=Infinity){
 if(!senses.length){let d=run.dumps[0];for(const x of run.dumps)if(x.moveIndex<=u)d=x;return d&&d.checks.dims?Object.fromEntries(Object.entries({...blank(run.w,run.h),...d.cells}).map(([k,v])=>[k,[...v]])):blank(run.w,run.h);}
 const cells=blank(run.w,run.h);for(const s of senses){if(s.moveIndex>u)break;for(const k in s.see)setSide(run,cells,s.x,s.y,(s.heading+TURN[k])&3,s.see[k]);}return cells;
}
// Seconds each part took, only when the page wrote the times itself
export function seconds({run,times,senses}){
 const t=line=>line?times[line-1]??null:null,first=t(run.markers.start[0]?.line)??t(senses[0]?.line);
 return [0,1,2].map(p=>{const a=p?t(run.markers.start[p]?.line):first,b=t(run.markers.done[p]?.line);return a===null||b===null||b<a?null:b-a;});
}
// The second each move ended, to replay a run at the speed it was driven
export const moveTimes=({run,times})=>run.moves.map(m=>times[m.line-1]??null);
