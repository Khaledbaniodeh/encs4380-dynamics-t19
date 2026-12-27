// The end of a run seen close up: how far from the target it stopped, whether a wall was touched, and a picture of it for the report.
// All of it comes from the robot's own sensors, so the ruler still has the last word.
import {lateral} from './diagnose.mjs?v=10';
import {spread} from '../robot/drive.mjs?v=3';
const n=(v,d=1)=>Number.isFinite(v)?v.toFixed(d).replace(/^-(0(\.0+)?)$/,'$1'):'—',plus=v=>(v>=.05?'+':'')+n(v);
export const reached=st=>st.stop==='target'&&!st.running&&st.data.length>0;
export function stopCheck({c,data,events=[],calibrated,tolerance=10}){
 const t=data.at(-1),off=t.distance-c.target,y=lateral(t,c,calibrated).y,hit=events[0],wall=hit&&(hit.side==='front'?'Wall ahead':hit.side==='left'?'Left wall':'Right wall');
 return {off,side:y,items:[{name:'Distance',ok:Math.abs(off)<=tolerance,text:plus(off)+' mm from the target',more:'Limit ±'+n(tolerance,tolerance%1?1:0)+' mm'},
  {name:'Wall contact',ok:!hit,text:hit?wall+' at '+n(hit.x,0)+' mm':'None seen',more:events.length>1?events.length+' contacts in this run':''},
  {name:'Position',ok:null,text:Math.abs(y)<.5?'On the centre line':n(Math.abs(y),0)+' mm '+(y>0?'left':'right')+' of centre',more:Math.abs(t.deg)<.1?'Heading straight':'Turned '+n(Math.abs(t.deg))+'° to the '+(t.deg>0?'left':'right')}]};
}
export const proof=source=>source==='simulation'?'Simulation, not real evidence':'From the robot\'s sensors. Confirm with a ruler.';
// Draws the picture: the drawing itself, the conditions, and the numbers of the run
export function poster({scene,check,run,data,c,gains}){
 const W=1600,H=1000,cv=document.createElement('canvas');cv.width=W;cv.height=H;const p=cv.getContext('2d'),body='"Inter Tight",system-ui,Arial,sans-serif',sim=run.source==='simulation',t=data.at(-1);
 const text=(s,x,y,size,color,{weight=400,font=body,align='left'}={})=>{p.font=weight+' '+size+'px '+font;p.fillStyle=color;p.textAlign=align;p.textBaseline='alphabetic';p.fillText(s,x,y);return p.measureText(s).width;};
 p.fillStyle='#0b1017';p.fillRect(0,0,W,H);text(run.label||run.section||'M5 run',48,64,38,'#f0f1ef',{weight:650});text('WALL.E, Team T19. '+[run.label&&run.section,run.started&&new Date(run.started).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})].filter(Boolean).join(', '),48,98,22,'#a5b3c2');
 if(sim){p.font='650 24px '+body;const w=p.measureText('Simulation, not real evidence').width;p.fillStyle='#ffb067';p.fillRect(W-48-w-36,38,w+36,48);text('Simulation, not real evidence',W-66,71,24,'#0b1017',{weight:650,align:'right'});}
 p.fillStyle='#0a1119';p.fillRect(0,124,W,640);p.drawImage(scene.canvas,0,124,W,640);
 for(const row of ['top','low']){const l=scene.labels.filter(q=>q.row===row);for(const q of l){p.font='650 27px '+body;q.w=p.measureText(q.text).width;p.font='400 21px '+body;q.w=Math.max(q.w,p.measureText(q.name).width);}
  const at=spread(l.map(q=>({w:q.w,x:q.x})),W,24),y=row==='top'?160:700;p.strokeStyle='#c5d2de';p.lineWidth=1.5;l.forEach((q,i)=>{const x=at[i]+q.w/2,near=Math.max(at[i]+8,Math.min(at[i]+q.w-8,q.x));p.beginPath();p.moveTo(near,row==='top'?y+42:y-26);p.lineTo(q.x,q.y+124);p.stroke();text(q.name,x,y,21,'#a5b3c2',{align:'center'});text(q.text,x,y+30,27,'#f0f1ef',{weight:650,align:'center'});});}
 let y=196;for(const i of check.items){text(i.name,1130,y,22,'#a5b3c2');text((i.ok===null?'':i.ok?'✓ ':'✕ ')+i.text,1130,y+36,29,i.ok===null?'#f0f1ef':i.ok?'#8fe3b0':'#ff9fae',{weight:650});if(i.more)text(i.more,1130,y+66,21,'#a5b3c2');y+=136;}
 const nums=[['Travelled',n(t.distance),'mm'],['Target',String(c.target),'mm'],['Mismatch R − L',n(t.error,2),'mm'],['Run time',n(t.elapsed/1000),'s'],['Controller',gains,''],['Base PWM',String(c.mode>=4?c.cruise:c.pwm),'']];
 nums.forEach(([k,v,u],i)=>{const x=48+i*254;text(k,x,824,21,'#a5b3c2');const w=text(v,x,874,i===4?30:44,i?'#f0f1ef':'#7fe0ff',i===4?{weight:650}:{weight:700,font:'Antonio,"Arial Narrow",sans-serif'});if(u)text(u,x+w+8,874,21,'#a5b3c2');});
 p.fillStyle='#293747';p.fillRect(48,916,W-96,1);text(proof(run.source),48,960,22,sim?'#ffb067':'#a5b3c2');return cv;
}
