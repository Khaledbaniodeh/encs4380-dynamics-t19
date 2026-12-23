const colors=['#59d9cf','#ffbf72','#8da8ff','#e99bdf','#a9df75','#f28b82'];
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
export function graph(title,series,{xLabel='Time (s)',yLabel='',equal=false}={}){
 const W=550,H=250,L=58,R=15,T=43,B=40;
 const pts=series.flatMap(s=>s.points).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));
 let xmin=Math.min(0,...pts.map(p=>p[0])),xmax=Math.max(1,...pts.map(p=>p[0])),ymin=Math.min(0,...pts.map(p=>p[1])),ymax=Math.max(1,...pts.map(p=>p[1]));
 if(equal){const scale=Math.max((xmax-xmin)/(W-L-R),(ymax-ymin)/(H-T-B));ymax=ymin+scale*(H-T-B);xmax=xmin+scale*(W-L-R);}
 const X=x=>L+(x-xmin)/(xmax-xmin)*(W-L-R),Y=y=>H-B-(y-ymin)/(ymax-ymin)*(H-T-B);
 let body='<rect width="100%" height="100%" rx="9" fill="#0d1b2a"/><text x="15" y="21" fill="#edf6ff" font-size="14" font-weight="bold">'+esc(title)+'</text>';
 for(let j=0;j<=4;j++){const x=xmin+(xmax-xmin)*j/4,y=ymin+(ymax-ymin)*j/4;body+='<path d="M'+L+' '+Y(y)+'H'+(W-R)+' M'+X(x)+' '+T+'V'+(H-B)+'" stroke="#30475b" fill="none"/><text x="'+(L-5)+'" y="'+(Y(y)+4)+'" text-anchor="end" fill="#a5bace" font-size="10">'+y.toFixed(1)+'</text><text x="'+X(x)+'" y="'+(H-B+17)+'" text-anchor="middle" fill="#a5bace" font-size="10">'+x.toFixed(1)+'</text>';}
 body+='<path d="M'+L+' '+Y(0)+'H'+(W-R)+'" stroke="#bdcbd8" stroke-dasharray="4 4"/><text x="'+(W/2)+'" y="'+(H-3)+'" text-anchor="middle" fill="#a5bace" font-size="11">'+esc(xLabel)+'</text><text x="12" y="37" fill="#a5bace" font-size="10">'+esc(yLabel)+'</text>';
 let legendX=160;series.forEach((s,j)=>{const color=colors[j%colors.length];let path='',started=false;for(const [x,y] of s.points){if(!Number.isFinite(x)||!Number.isFinite(y)){started=false;continue;}path+=(started?'L':'M')+X(x).toFixed(1)+' '+Y(y).toFixed(1);started=true;}body+='<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="2"><title>'+esc(s.name)+'</title></path>';for(let z=0;z<s.points.length;z+=Math.max(1,Math.ceil(s.points.length/45))){let [x,y]=s.points[z];if(Number.isFinite(x)&&Number.isFinite(y))body+='<circle cx="'+X(x)+'" cy="'+Y(y)+'" r="5" fill="transparent"><title>'+esc(s.name)+': '+x.toFixed(2)+', '+y.toFixed(2)+'</title></circle>';}if(j<4){body+='<text x="'+legendX+'" y="37" fill="'+color+'" font-size="11">'+esc(s.name.slice(0,18))+'</text>';legendX+=95;}});
 return '<svg xmlns="http://www.w3.org/2000/svg" class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(title)+'">'+body+'</svg>';
}
export function plotSet(data,group){
 const p=(name,key,x='elapsed')=>({name,points:data.map(t=>[x==='elapsed'?t.elapsed/1000:t[x],t[key]===-1&&['left','front','right'].includes(key)?NaN:t[key]])});
 if(group==='errors')return [graph('Wheel travel mismatch',[p('Right − left','error')],{yLabel:'mm'}),graph('Heading',[p('Estimated','deg')],{yLabel:'degrees'}),graph('Lateral displacement',[p('Estimated','y','distance')],{xLabel:'Distance (mm)',yLabel:'mm'})];
 if(group==='control')return [graph('Applied PWM',[p('Left','pwmL'),p('Right','pwmR'),p('Base','base')],{yLabel:'PWM'}),graph('Steering components',[p('P','p'),p('I','i'),p('Wall','w')],{yLabel:'PWM'})];
 if(group==='sensors')return [graph('Distance sensors',[p('Left','left'),p('Front','front'),p('Right','right')],{yLabel:'mm'})];
 if(group==='trajectory')return [graph('Encoder trajectory · equal scale',[p('WALL.E','y','x')],{xLabel:'Forward X (mm)',yLabel:'Left Y (mm)',equal:true})];
 return [graph('Wheel speed',[p('Left','vl'),p('Right','vr')],{yLabel:'mm/s'}),graph('Wheel distance',[p('Left','l'),p('Right','r')],{yLabel:'mm'})];
}
