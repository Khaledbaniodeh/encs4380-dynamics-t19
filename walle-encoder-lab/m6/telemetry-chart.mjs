// Plot validated samples at their board timestamps. Missing values, encoder
// discontinuities and sampling gaps break lines; do not invent interpolation.
const C={bg:'#0c151e',grid:'#263846',text:'#afbfca',cyan:'#7fe0ff',amber:'#ffb067',green:'#8fe3b0',purple:'#c0a8f5'};
export const CHARTS={
    wheels:[
        {title:'Wheel travel',unit:'mm',series:[{key:'wheelL',label:'Left',color:C.cyan},{key:'wheelR',label:'Right',color:C.amber}],zero:true,segmented:true,symmetric:true},
        {title:'Wheel velocity',unit:'mm/s',series:[{key:'speedL',label:'Left',color:C.cyan},{key:'speedR',label:'Right',color:C.amber}],zero:true,segmented:true,symmetric:true}],
    steering:[
        {title:'Relative heading estimate',unit:'°',series:[{key:'heading',label:'Heading',color:C.cyan}],zero:true,segmented:true},
        {title:'Reported motor PWM',unit:'0–255 signed',series:[{key:'pwmL',label:'Left',color:C.cyan},{key:'pwmR',label:'Right',color:C.amber}],bounds:[-60,60]}],
    sensors:[
        {title:'Wall sensor ranges',unit:'mm',series:[{key:'ranges.0',label:'Left',color:C.cyan},{key:'ranges.1',label:'Front',color:C.green},{key:'ranges.2',label:'Right',color:C.amber}],zero:true,nonNegative:true},
        {title:'Battery ADC',unit:'raw / 4095',series:[{key:'adc',label:'ADC',color:C.purple}],bounds:[0,4095]}]
};
export const valueAt=(row,key)=>key.startsWith('ranges.')?row.ranges[Number(key.at(-1))]:row[key];
export function chartDomain(rows,spec){
    if(spec.bounds)return spec.bounds;
    let lo=spec.zero?0:Infinity,hi=spec.zero?0:-Infinity;
    for(const r of rows)for(const s of spec.series){const v=valueAt(r,s.key);if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}}
    if(!Number.isFinite(lo))return [-1,1];
    if(spec.symmetric){const edge=Math.max(1,Math.abs(lo),Math.abs(hi));lo=-edge;hi=edge;}
    if(lo===hi){if(spec.nonNegative)return [0,Math.max(1,hi)];const pad=Math.max(1,Math.abs(lo)*.1);return [lo-pad,hi+pad];}
    const raw=(hi-lo)/4,power=10**Math.floor(Math.log10(raw));
    const step=([1,2,2.5,5,10].find(n=>n>=raw/power)??10)*power;
    if(spec.symmetric)return [-2*step,2*step];
    if(spec.nonNegative||lo===0)return [0,4*step];
    if(hi===0)return [-4*step,0];
    return [Math.floor(lo/step)*step,Math.ceil(hi/step)*step];
}
export function chartSegments(rows,key,segmented){
    const paths=[];let path=[],prev=null;
    for(let i=0;i<rows.length;i++){
        const r=rows[i],v=valueAt(r,key);
        if(r.gap||segmented&&prev&&r.segment!==prev.segment||!Number.isFinite(v)){
            if(path.length)paths.push(path);path=[];
        }
        if(Number.isFinite(v))path.push({row:i,t:r.elapsed,v});
        prev=r;
    }
    if(path.length)paths.push(path);return paths;
}
const fmt=n=>Number.isFinite(n)?(Math.abs(n)<.005?'0':Number(n.toFixed(2)).toString()):'—';
export function drawChart(canvas,rows,spec,cursor,source){
    const g=canvas.getContext('2d');if(!g)return;
    const w=canvas.width,h=canvas.height;
    const pad={l:72,r:22,t:20,b:40},cw=w-pad.l-pad.r,ch=h-pad.t-pad.b;
    const [lo,hi]=chartDomain(rows,spec);
    const t0=rows[0]?.elapsed??0,t1=Math.max(t0+1000,rows.at(-1)?.elapsed??1000);
    const x=t=>pad.l+(t-t0)/(t1-t0)*cw,y=v=>pad.t+(hi-v)/(hi-lo)*ch;
    const line=(x1,y1,x2,y2,col,width=1,dash=[])=>{g.beginPath();g.strokeStyle=col;g.lineWidth=width;g.setLineDash(dash);g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();g.setLineDash([]);};
    const txt=(s,X,Y,align='left',color=C.text)=>{g.fillStyle=color;g.font='15px system-ui,sans-serif';g.textAlign=align;g.textBaseline='middle';g.fillText(s,X,Y);};
    g.fillStyle=C.bg;g.fillRect(0,0,w,h);
    for(let i=0;i<=4;i++){
        const v=lo+(hi-lo)*i/4;line(pad.l,y(v),w-pad.r,y(v),C.grid);txt(spec.series[0].key==='adc'?String(Math.round(v)):fmt(v),pad.l-9,y(v),'right');
        const t=t0+(t1-t0)*i/4;line(x(t),pad.t,x(t),h-pad.b,C.grid);txt(fmt((t-t0)/1000),x(t),h-pad.b+14,'center');
    }
    if(lo<0&&hi>0)line(pad.l,y(0),w-pad.r,y(0),'#526979',1,[4,5]);
    if(!rows.length||!spec.series.some(s=>rows.some(r=>Number.isFinite(valueAt(r,s.key))))){
        txt(rows.length?'No valid '+spec.title.toLowerCase()+' samples':'Waiting for samples',pad.l+cw/2,pad.t+ch/2,'center');
    }else{
        for(const s of spec.series)for(const path of chartSegments(rows,s.key,spec.segmented)){
            g.strokeStyle=s.color;g.lineWidth=2.3;g.beginPath();
            for(let i=0;i<path.length;i++){const p=path[i];i?g.lineTo(x(p.t),y(p.v)):g.moveTo(x(p.t),y(p.v));}
            g.stroke();if(path.length===1){g.fillStyle=s.color;g.beginPath();g.arc(x(path[0].t),y(path[0].v),2.8,0,Math.PI*2);g.fill();}
        }
        if(rows[cursor]){
            const r=rows[cursor];line(x(r.elapsed),pad.t,x(r.elapsed),h-pad.b,'#d2e3ef',1,[3,4]);
            for(const s of spec.series){const v=valueAt(r,s.key);if(!Number.isFinite(v))continue;
                g.fillStyle=s.color;g.beginPath();g.arc(x(r.elapsed),y(v),4,0,Math.PI*2);g.fill();}
        }
    }
    txt('Time from first plotted sample (s)',pad.l+cw/2,h-8,'center');
}
