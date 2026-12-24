export const colors=['#7fe0ff','#ffb067','#c3a6ff','#8fe3b0','#f49ac1','#f4e285'];
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
export function graph(title,series,{xLabel='Time (s)',yLabel='',equal=false,markers=false,band=0,playhead=false,W=460,H=240}={}){
 const L=46,R=12,T=52,B=34;
 const pts=series.flatMap(s=>s.points).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));
 let xmin=pts.length&&xLabel==='Time (s)'?Math.min(...pts.map(p=>p[0])):Math.min(0,...pts.map(p=>p[0])),xmax=Math.max(xmin+0.01,1,...pts.map(p=>p[0])),ymin=Math.min(-1.25*band,0,...pts.map(p=>p[1])),ymax=Math.max(1,1.25*band,...pts.map(p=>p[1]));
 if(equal){const scale=Math.max((xmax-xmin)/(W-L-R),(ymax-ymin)/(H-T-B));ymax=ymin+scale*(H-T-B);xmax=xmin+scale*(W-L-R);}
 const X=x=>L+(x-xmin)/(xmax-xmin)*(W-L-R),Y=y=>H-B-(y-ymin)/(ymax-ymin)*(H-T-B);
 let body='<rect width="100%" height="100%" rx="5" fill="#0b131c"/><text x="15" y="21" fill="#edf6ff" font-size="14" font-weight="bold">'+esc(title)+'</text>';
 // Grid lines sit on round numbers.
 const ticks=(lo,hi)=>{const raw=(hi-lo)/4,p=10**Math.floor(Math.log10(raw)),st=p*([1,2,2.5,5,10].find(k=>k*p>=raw*.8)||10),dec=Math.max(0,Math.ceil(-Math.log10(st)-1e-9)+(Math.abs(st/p-2.5)<1e-9?1:0)),out=[];for(let v=Math.ceil(lo/st-1e-9);v*st<=hi+st*1e-9;v++)out.push([v*st,(v*st).toFixed(dec).replace(/^-(0(\.0+)?)$/,'$1')]);return out;};
 for(const [y,t] of ticks(ymin,ymax))body+='<path d="M'+L+' '+Y(y)+'H'+(W-R)+'" stroke="#22303d" fill="none"/><text x="'+(L-5)+'" y="'+(Y(y)+4)+'" text-anchor="end" fill="#a5b3c2" font-size="10">'+t+'</text>';
 for(const [x,t] of ticks(xmin,xmax))body+='<path d="M'+X(x)+' '+T+'V'+(H-B)+'" stroke="#22303d" fill="none"/><text x="'+X(x)+'" y="'+(H-B+17)+'" text-anchor="middle" fill="#a5b3c2" font-size="10">'+t+'</text>';
 body+='<path d="M'+L+' '+Y(0)+'H'+(W-R)+'" stroke="#bdcbd8" stroke-dasharray="4 4"/><text x="'+(W/2)+'" y="'+(H-3)+'" text-anchor="middle" fill="#a5b3c2" font-size="11">'+esc(xLabel)+'</text><text x="'+(W-R)+'" y="'+(T-4)+'" text-anchor="end" fill="#a5b3c2" font-size="10">'+esc(yLabel)+'</text>';
 if(band)body+='<rect x="'+L+'" y="'+Y(band)+'" width="'+(W-L-R)+'" height="'+(Y(-band)-Y(band))+'" fill="#8fe3b0" opacity=".13"/><text x="'+(L+5)+'" y="'+(Y(-band)-4)+'" fill="#a5b3c2" font-size="10">Settled zone, ±'+band+' mm</text>';
 series.forEach((s,j)=>{const color=s.color||colors[j%colors.length];let path='',started=false;for(const [x,y] of s.points){if(!Number.isFinite(x)||!Number.isFinite(y)){started=false;continue;}path+=(started?'L':'M')+X(x).toFixed(1)+' '+Y(y).toFixed(1);started=true;}body+='<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="2"'+(s.dashed?' stroke-dasharray="6 5"':'')+'><title>'+esc(s.name)+'</title></path>';for(let z=0;z<s.points.length;z+=Math.max(1,Math.ceil(s.points.length/45))){let [x,y]=s.points[z];if(Number.isFinite(x)&&Number.isFinite(y))body+='<circle cx="'+X(x)+'" cy="'+Y(y)+'" r="5" fill="transparent"><title>'+esc(s.name)+': '+x.toFixed(2)+', '+y.toFixed(2)+'</title></circle>';}if(markers&&s.name==='WALL.E'&&s.points.length){for(const [label,point] of [['Start',s.points[0]],['End',s.points.at(-1)]]){const [x,y]=point;if(Number.isFinite(x)&&Number.isFinite(y))body+='<circle cx="'+X(x)+'" cy="'+Y(y)+'" r="4" fill="'+color+'"><title>'+label+'</title></circle><text x="'+Math.min(W-65,X(x)+6)+'" y="'+(Y(y)-7)+'" font-size="10" fill="'+color+'">'+label+'</text>';}}const lx=15+(j%4)*(W>600?170:105),ly=38+Math.floor(j/4)*14;if(j<8){body+='<path d="M'+lx+' '+(ly-4)+'h12" stroke="'+color+'" stroke-width="3"/><text x="'+(lx+16)+'" y="'+ly+'" fill="#d5dfe7" font-size="11">'+esc(s.name.slice(0,W>600?28:15))+'</text>';}});
 if(playhead)body+='<path class="playhead" data-min="'+xmin+'" data-max="'+xmax+'" data-left="'+L+'" data-width="'+(W-L-R)+'" d="M'+L+' '+T+'V'+(H-B)+'" stroke="#f0f1ef" stroke-width="1.5"/>';
 return '<svg xmlns="http://www.w3.org/2000/svg" class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(title)+'">'+body+'</svg>';
}
export function plotSet(data,group,config={target:910}){
 const p=(name,key,x='elapsed')=>({name,points:data.map(t=>[x==='elapsed'?t.elapsed/1000:t[x],t[key]===-1&&['left','front','right'].includes(key)?NaN:t[key]])});
 if(group==='main')return [plotSet(data,'motion',config)[0],plotSet(data,'errors',config)[0],...plotSet(data,'control',config)];
 if(group==='errors')return [graph('Wheel travel mismatch',[p('Right − left','error')],{yLabel:'mm'}),graph('Heading',[p('Estimated','deg')],{yLabel:'degrees'}),graph('Lateral displacement',[p('Estimated','y','distance')],{xLabel:'Distance (mm)',yLabel:'mm'})];
 if(group==='control')return [graph('Applied PWM',[p('Left','pwmL'),p('Right','pwmR'),p('Base','base')],{yLabel:'PWM'}),graph('Steering components',[p('P','p'),p('I','i'),p('Wall','w')],{yLabel:'PWM'})];
 if(group==='sensors')return [graph('Distance sensors',[p('Left','left'),p('Front','front'),p('Right','right')],{yLabel:'mm'})];
 if(group==='trajectory')return [graph('Encoder trajectory · equal scale',[{name:'Ideal centre / target',points:[[0,0],[config.target,0]],dashed:true},p('WALL.E','y','x')],{xLabel:'Forward X (mm)',yLabel:'Left Y (mm)',equal:true,markers:true})];
 return [graph('Wheel speed',[p('Left','vl'),p('Right','vr')],{yLabel:'mm/s'}),graph('Wheel distance',[p('Left','l'),p('Right','r'),{name:'Target',points:[[(data[0]?.elapsed||0)/1000,config.target],[(data.at(-1)?.elapsed||1000)/1000,config.target]],dashed:true}],{yLabel:'mm'})];
}
