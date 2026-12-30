// Builds what M7 asks to submit: the sensor numbers and limits, and the map dump beside a photo of that maze. It never fills in a missing number.
import {DIR_NAMES} from './analyzer.mjs?v=5';
import {SENSORS} from './log.mjs?v=5';
import {passChecks,phases,logState} from './checks.mjs?v=5';
import {summary,threshold,wrongReadings,fits} from './sensors.mjs?v=5';
import {drawMap,esc} from './map2d.mjs?v=5';
export const LIMIT={missing:'Needs readings with and without a wall',none:'The open side never gave a distance',overlap:'Readings cross, no safe limit',few:'Fewer than 20 readings on a side',ready:'Ready'},STATE={pass:'Pass',fail:'Fail',part:'Not proven',wait:'Waiting'};
export const ASK={changed:'What did you have to change between the simulator and the robot?',wrong:'What happened in the run with a wrong wall reading?'};
const n=(v,d=0)=>v===null||v===undefined?'—':v.toFixed(d),cap=s=>s[0].toUpperCase()+s.slice(1),span=s=>s.n?s.min===null?'nothing seen':n(s.min)+' to '+n(s.max)+(s.none?', '+s.none+' × nothing':''):'—';
export const sayWrong=w=>cap(w.sensor)+' sensor at cell ('+w.x+', '+w.y+'), '+DIR_NAMES[w.d].toLowerCase()+' side: read '+(w.read==='1'?'a wall':'open')+(w.mm!==null?' at '+(w.mm<0?'nothing seen':w.mm+' mm'):'')+(w.truth?', the maze has '+(w.truth==='1'?'a wall':'no wall'):', an earlier reading said '+(w.before==='1'?'a wall':'open'))+(w.truth?w.fixedAt===null?'. It was never read correctly later.':'. Read correctly at move '+w.fixedAt+'.':'.');
const rowsOf=rows=>{const s=summary(rows);return SENSORS.map(k=>{const t=threshold(s[k]);return [cap(k),s[k].wall.n,n(s[k].wall.mean,1),span(s[k].wall),s[k].open.n,n(s[k].open.mean,1),span(s[k].open),t.at===null?'—':t.at+' mm',LIMIT[t.state]];});};
const LIMITS=['Sensor','Wall, readings','Mean mm','Range mm','Open, readings','Mean mm','Range mm','Limit','State'],PARTS=['Part','Moves','Turns','Seconds','Seconds per move'];
const partsOf=l=>phases(l).map(p=>[p.name,p.begun?p.moves:'—',p.begun?p.turns:'—',n(p.seconds,1),n(p.perCell,2)]),lastDump=l=>l.run.dumps.at(-1),dumpText=l=>{const d=lastDump(l);return d?l.lines.slice(d.line-1,d.endLine??d.line+d.crcText.length).join('\n'):'';};
const made=l=>l?.run.synthetic?'This run is a made-up (synthetic) example, not evidence. Do not submit it.':'';

export function markdown({name,log:l,ref,maze,rows,answers={}}){
 const t=(h,r)=>['| '+h.join(' | ')+' |','|'+h.map(()=>' --- |').join(''),...r.map(x=>'| '+x.map(v=>String(v).replaceAll('|','\\|')).join(' | ')+' |')].join('\n'),out=['# M7: '+name.replace(/[\r\n]+/g,' '),'WALL.E, Team T19.'];
 if(l){if(made(l))out.push('**'+made(l)+'**');const g=l.run.goal;out.push(l.run.ok?`Maze ${l.run.w}×${l.run.h}${g?', goal ('+g[0]+', '+g[1]+')':''}. ${logState(l).text}`:logState(l).text);
  if(l.run.ok)out.push('## Pass checks',passChecks(l,ref).map(c=>'- **'+c.title+'**: '+STATE[c.state]+'. '+c.text).join('\n'),'## Each part of the run',t(PARTS,partsOf(l)));}
 out.push('## Wall limits',t(LIMITS,rowsOf(rows)));
 if(l?.run.ok){const w=wrongReadings(l,ref);out.push('## Wrong wall readings',w.length?w.map(x=>'- '+sayWrong(x)).join('\n'):ref?'None found.':'No contradictions in the log. Add the real maze to check every reading.');if(dumpText(l))out.push('## Last map the robot sent','```\n'+dumpText(l)+'\n```');if(maze)out.push('## Real maze','```\n'+maze.trim()+'\n```');}
 for(const k in ASK)if(answers[k])out.push('## '+ASK[k],answers[k]);return out.join('\n\n')+'\n';
}
export function sheet({name,log:l,ref,rows,photo,answers={}}){
 const t=(h,r)=>'<table><thead><tr>'+h.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+r.map(x=>'<tr>'+x.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>',need=x=>'<p class="missing">'+x+'</p>',out=[];
 if(made(l))out.push('<p id="watermark">'+made(l)+'</p>');
 out.push('<section><h2>Sensor limits</h2><p>Readings at the point where WALL.E decides about walls, with and without a wall. The limit is half way between the farthest wall and the nearest open side.</p>'+(rows.length?t(LIMITS,rowsOf(rows)):need('No readings recorded yet.'))+'</section>');
 if(!l?.run.ok)return out.join('')+'<section><h2>Practice run</h2>'+need('No run opened yet.')+'</section>';
 const d=lastDump(l),pic=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo||'')?photo:null,same=fits(l.run,ref),w=wrongReadings(l,ref);
 out.push('<section><h2>Practice run: '+esc(name)+'</h2>'+t(['Check','Result','Why'],passChecks(l,ref).map(c=>[c.title,STATE[c.state],c.text]))+t(PARTS,partsOf(l))+'</section>');
 out.push('<section class="proof"><h2>Map dump and the real maze</h2><div class="two"><figure>'+(d?drawMap({w:l.run.w,h:l.run.h,goal:l.run.goal,cells:d.cells,ref:same?ref:null,title:'Last map the robot sent'}):need('No map in this log.'))+'<figcaption>Last map the robot sent. Solid: wall. Dashed: not seen.</figcaption></figure><figure>'+(pic?'<img src="'+pic+'" alt="Photo of the maze">':need('Photo of the maze is missing.'))+'<figcaption>The maze of this run.</figcaption></figure></div>'+(d?'<pre>'+esc(dumpText(l))+'</pre>':'')+'</section>');
 out.push('<section><h2>Wrong wall readings</h2>'+(w.length?'<ul>'+w.map(x=>'<li>'+esc(sayWrong(x))+'</li>').join('')+'</ul>':'<p>'+(same?'None found against the real maze.':'No contradictions in the log. The real maze was not given.')+'</p>')+'</section>');
 out.push('<section><h2>Be ready to answer</h2>'+Object.keys(ASK).map(k=>'<h3>'+ASK[k]+'</h3>'+(answers[k]?'<p class="said">'+esc(answers[k])+'</p>':need('Not written yet.'))).join('')+'</section>');
 return out.join('');
}
// What still has to be done before M7 can be handed in, and the part of the page where it is done
export function missing({log:l,ref,rows,photo,answers={}}){
 const s=summary(rows),out=[],add=(id,at,text)=>out.push({id,at,text});if(SENSORS.some(k=>threshold(s[k]).state!=='ready'))add('walls','walls','Measure all three sensors with and without a wall, 20 readings each.');
 if(!l?.run.ok)add('run','maze','Record or open a practice run.');
 else{if(l.run.synthetic)add('real','maze','The open run is made up. Record or open a run of the robot.');if(!ref)add('maze','real','Add the real maze of this run.');if(!photo)add('photo','real','Add a photo of that maze.');
  const bad=passChecks(l,ref).filter(c=>c.state!=='pass'&&!(c.id==='map'&&!ref));if(bad.length)add('checks','maze','Not passed yet: '+bad.map(c=>c.title.toLowerCase()).join(', ')+'.');}
 if(!answers.changed)add('answer','ready','Write what you changed between the simulator and the robot.');return out;
}
