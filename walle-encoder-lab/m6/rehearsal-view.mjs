// Drawing only. Pose and metrics are supplied by the shared kinematic model.
const C={bg:'#0b131c',line:'#293747',axis:'#42586b',muted:'#a5b3c2',ink:'#f0f1ef',
    cyan:'#7fe0ff',amber:'#ffb067',green:'#8fe3b0',red:'#ff9aa8'};
const TAU=2*Math.PI, DEG=180/Math.PI;
const fmt=n=>(Math.abs(n)<.005?0:n).toFixed(2);
function surface(canvas){
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    if(!g)return null;
    g.fillStyle=C.bg;g.fillRect(0,0,w,h);g.lineJoin='round';g.lineCap='round';
    const line=(points,color=C.line,width=1,dash=[])=>{
        if(!points.length)return;
        g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash);g.beginPath();
        for(const [i,p] of points.entries())i?g.lineTo(...p):g.moveTo(...p);
        g.stroke();g.setLineDash([]);
    };
    const text=(s,x,y,color=C.muted,size=13,align='left')=>{
        g.fillStyle=color;g.textAlign=align;g.textBaseline='middle';
        g.font='600 '+size+'px system-ui,sans-serif';g.fillText(s,x,y);
    };
    const circle=(x,y,r,color,width=1,fill=null)=>{
        g.beginPath();g.arc(x,y,r,0,TAU);
        if(fill){g.fillStyle=fill;g.fill();}
        if(color){g.strokeStyle=color;g.lineWidth=width;g.stroke();}
    };
    const arrow=(x,y,angle,color,size=8)=>{
        g.save();g.translate(x,y);g.rotate(angle);g.fillStyle=color;
        g.beginPath();g.moveTo(0,0);g.lineTo(-size,-size*.55);g.lineTo(-size,size*.55);
        g.closePath();g.fill();g.restore();
    };
    return {g,w,h,line,text,circle,arrow};
}
function robot(s,x,y,heading,size){
    const {g,line,arrow}=s;
    g.save();g.translate(x,y);g.rotate(-heading);g.scale(size/80,size/80);
    g.fillStyle='#233fb6';g.strokeStyle='#7590ec';g.lineWidth=1.5;
    g.beginPath();g.moveTo(-29,27);g.lineTo(-34,-21);g.lineTo(-21,-37);
    g.lineTo(21,-37);g.lineTo(34,-21);g.lineTo(29,27);g.lineTo(23,34);
    g.lineTo(-23,34);g.closePath();g.fill();g.stroke();
    g.fillStyle='#111a24';g.fillRect(-20,-20,40,26);
    g.fillStyle='#aabbc8';g.fillRect(-7,-16,14,13);
    g.fillStyle='#333b48';g.fillRect(-17,10,34,11);
    g.fillStyle='#f1b560';g.fillRect(10,10,7,11);
    for(const [wx,colour] of [[-36,C.cyan],[36,C.amber]]){
        g.fillStyle='#11151c';g.fillRect(wx-5,-14,10,28);
        g.strokeStyle=colour;g.strokeRect(wx-5,-14,10,28);
    }
    line([[0,-40],[0,-57]],C.ink,2);arrow(0,-57,-Math.PI/2,C.ink,7);
    g.restore();
}
function samples(d,t,sample){
    const result=[sample(d,0)];
    for(let i=1;i<=Math.floor(t*16);i++)result.push(sample(d,i/16));
    if(t>0&&Math.abs(t-Math.floor(t*16)/16)>1e-8)result.push(sample(d,t));
    return result;
}
function headingArrow(s,x,y,r,heading,color,width,dash=[]){
    const angle=-Math.PI/2-heading;
    const end=[x+r*Math.cos(angle),y+r*Math.sin(angle)];
    s.line([[x,y],end],color,width,dash);s.arrow(...end,angle,color,9);
}
function headingMap(s,d,t,sample){
    const {g,w,h,line,text,circle}=s;
    const p=sample(d,t),cx=w/2,cy=h/2-8;
    const r=132;
    // Illustrative three-wall cell only for the dead-end scenario.
    if(d.test==='dead'){
        const half=123, inset=17;
        g.fillStyle='#14202a';g.fillRect(cx-half,cy-half,half*2,half*2);
        line([[cx-half,cy+half],[cx-half,cy-half],[cx+half,cy-half],[cx+half,cy+half]],'#9f4d60',9);
        line([[cx-half+inset,cy+half],[cx+half-inset,cy+half]],C.axis,1,[6,7]);
        text('Illustrative walls',cx,24,C.red,13,'center');
        text('Open side',cx,cy+half+17,C.muted,12,'center');
    }else{
        circle(cx,cy,r,C.axis,1.5);
        for(let a=0;a<360;a+=15){
            const rad=a*Math.PI/180;
            const v=a%90===0?11:5;
            line([[cx+(r-v)*Math.sin(rad),cy-(r-v)*Math.cos(rad)],
                [cx+r*Math.sin(rad),cy-r*Math.cos(rad)]],a%90===0?C.muted:C.line,1);
        }
        // Starting-heading tolerance is an angular reference, never a real pass.
        g.beginPath();g.moveTo(cx,cy);
        g.arc(cx,cy,r,-Math.PI/2-5/DEG,-Math.PI/2+5/DEG);
        g.closePath();g.fillStyle='#8fe3b026';g.fill();
        text('0° · Start',cx,cy-r-14,C.green,13,'center');
        text('−90°',cx+r+11,cy,C.muted,13);
        text('+90°',cx-r-11,cy,C.muted,13,'right');
        text('±180°',cx,cy+r+16,C.muted,13,'center');
    }
    // Position drift is tabulated; the heading dial centers the schematic icon.
    const rr=d.test==='dead'?100:124;
    headingArrow(s,cx,cy,rr,p.expected.heading,C.amber,3,[7,5]);
    headingArrow(s,cx,cy,rr*.86,p.pose.heading,C.cyan,3);
    robot(s,cx,cy,p.pose.heading,76);circle(cx,cy,3,C.green,1,C.green);
    text('Target '+fmt(p.expected.heading*DEG)+'°',15,h-24,C.amber,14);
    text('Model '+fmt(p.pose.heading*DEG)+'°',w-15,h-24,C.cyan,14,'right');
    text(d.test==='dead'?'Contact unknown':'Heading reference',cx,h-24,C.muted,12,'center');
}
function loopMap(s,d,t,sample){
    const {g,w,h,line,text,circle}=s;
    const p=sample(d,t),cell=d.cell,end=d.rows.length-1;
    const all=samples(d,end,sample),shown=samples(d,t,sample);
    const complete=all.flatMap(row=>[row.pose,row.expected]);
    // Bounds include all four cells and the same predicted path scale throughout playback.
    const pad=cell*.58;
    const minX=Math.min(-pad,...complete.map(p=>p.x-pad*.45));
    const maxX=Math.max(cell+pad,...complete.map(p=>p.x+pad*.45));
    const minY=Math.min(-cell-pad,...complete.map(p=>p.y-pad*.45));
    const maxY=Math.max(pad,...complete.map(p=>p.y+pad*.45));
    const scale=Math.min((w-55)/(maxY-minY),(h-70)/(maxX-minX));
    const point=p=>[w/2-(p.y-(minY+maxY)/2)*scale,h/2-(p.x-(minX+maxX)/2)*scale];
    const at=(x,y)=>point({x,y});
    for(const x of [-cell/2,cell/2,3*cell/2])line([at(x,cell/2),at(x,-3*cell/2)],C.axis,1.3);
    for(const y of [cell/2,-cell/2,-3*cell/2])line([at(-cell/2,y),at(3*cell/2,y)],C.axis,1.3);
    for(const [x,y] of [[0,0],[cell,0],[cell,-cell],[0,-cell]])circle(...at(x,y),3,C.axis,1,C.axis);
    const origin=at(0,0);
    circle(...origin,20*scale,C.green,1.5,'#8fe3b026');
    // Full ideal route gives context; actual path only draws as time advances.
    line(all.map(row=>point(row.expected)),C.amber,2.5,[8,6]);
    line(shown.map(row=>point(row.pose)),C.cyan,3.5);
    circle(...origin,3,null,0,C.green);
    const pos=point(p.pose);
    robot(s,...pos,p.pose.heading,Math.max(30,Math.min(62,cell*scale*.39)));
    text('Start',origin[0]+10,origin[1]+17,C.green,13);
    text('Green ring · 20 mm final return tolerance',15,18,C.green,12);
    text('Pitch '+fmt(cell)+' mm',w-15,18,C.muted,12,'right');
    text('Distance from start: '+fmt(p.closure)+' mm',15,h-18,C.cyan,14);
    text('Robot icon not to scale',w-15,h-18,C.muted,12,'right');
}
function graph(s,d,t,sample){
    const {g,w,h,line,text,circle}=s;
    const n=d.rows.length-1,loop=d.test==='loop',band=d.test==='eight'?5:loop?20:null;
    const all=samples(d,n,sample),shown=samples(d,t,sample);
    const value=r=>loop?r.closure:r.error;
    const target=r=>Math.hypot(r.expected.x,r.expected.y);
    const max=loop?Math.max(20,...all.map(value),...all.map(target))*1.1:Math.max(band||2,...all.map(row=>Math.abs(value(row))))*1.2;
    const min=loop?0:-max;
    const left=70,right=w-25,top=32,bottom=h-55;
    const X=t=>left+t/n*(right-left),Y=v=>bottom-(v-min)/(max-min)*(bottom-top);
    if(band!==null){
        const upper=Y(band),lower=Y(loop?0:-band);
        g.fillStyle='#8fe3b021';g.fillRect(left,upper,right-left,lower-upper);
        line([[left,upper],[right,upper]],C.green,1,[5,5]);
        if(!loop)line([[left,lower],[right,lower]],C.green,1,[5,5]);
    }
    const ticks=loop?[0,20,max]:d.test==='eight'?[-5,0,5]:[-max,0,max];
    // Avoid overlapping labels when the model is far away from the acceptance band.
    const placed=[];
    for(const k of ticks.sort((a,b)=>a-b)){
        const y=Y(k);
        if(placed.some(old=>Math.abs(old-y)<17))continue;
        placed.push(y);line([[left,y],[right,y]],C.line,1,[3,4]);
        text(fmt(k),left-10,y,C.muted,12,'right');
    }
    line([[left,top],[left,bottom],[right,bottom]],C.axis,1);
    for(let i=0;i<=n;i++){
        const x=X(i);line([[x,top],[x,bottom]],C.line,1,[3,5]);text(String(i),x,bottom+17,C.muted,12,'center');
    }
    if(loop)line(all.map(row=>[X(row.progress),Y(target(row))]),C.amber,2,[7,6]);
    line(shown.map(row=>[X(row.progress),Y(value(row))]),C.cyan,3);
    for(let i=0;i<=Math.floor(t);i++)circle(X(i),Y(value(sample(d,i))),3,null,0,C.cyan);
    const now=sample(d,t),px=X(t),py=Y(value(now));
    line([[px,top],[px,bottom]],'#577181',1.1,[3,4]);circle(px,py,5,C.ink,1.2,C.cyan);
    text(loop?'Distance (mm)':'Heading error (°)',left,15,C.ink,13);
    text('Move index',w/2,h-16,C.muted,12,'center');
    text(fmt(value(now))+(loop?' mm':'°'),right,15,C.cyan,15,'right');
}
export function drawRehearsal(map,chart,d,t,sample){
    const m=surface(map),c=surface(chart);
    if(m){if(d.test==='loop')loopMap(m,d,t,sample);else headingMap(m,d,t,sample);}
    if(c)graph(c,d,t,sample);
}
