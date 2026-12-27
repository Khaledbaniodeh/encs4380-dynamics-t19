// Everything that is printed on WALL.E: board artwork, chip markings and the battery label. The boards follow photos of the team's own parts.
// It is all painted once on one sheet, so the whole robot shares a single picture and the graphics card never has to switch between them.
export const SHEET={w:2048,h:1088};
// name: left and top on the sheet, pixels per mm, width and height in mm
export const AREA={esp:[0,0,18,51.5,28.3],pack:[0,514,16,58,13.4],shield:[931,0,10,68,54],lid:[1615,0,20,17,15.2],gyro:[1615,308,18,20,15.5],driver:[0,732,18,21,18],reg:[382,732,18,22.3,17.3],tof:[787,732,28,20,12],encoder:[1362,732,20,12,16.8],tb:[1615,592,20,8.4,5.4],mpu:[1790,592,28,4,4],coil:[1910,592,20,5.4,5.4],plain:[2032,1072,1,16,16]};
// A place on an area, from 0 to 1 across and down, as texture coordinates
export const uv=(name,x,y)=>{const [l,t,s,w,h]=AREA[name];return [(l+Math.min(1,Math.max(0,x))*(w*s-3)+1.5)/SHEET.w,1-(t+Math.min(1,Math.max(0,y))*(h*s-3)+1.5)/SHEET.h];};
// A short break, so the page stays quick to the touch while the robot is being prepared
export const rest=()=>new Promise(done=>setTimeout(done));
export async function sheet(){
 const cv=document.createElement('canvas');cv.width=SHEET.w;cv.height=SHEET.h;const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,SHEET.w,SHEET.h);
 const jobs=[],on=(name,draw)=>jobs.push(()=>{const [l,t,s,w,h]=AREA[name];c.save();c.beginPath();c.rect(l,t,w*s,h*s);c.clip();c.translate(l,t);
  const p={w,h,
   box:(x,y,a,b,color,r=0)=>{c.fillStyle=color;c.beginPath();c.roundRect?c.roundRect(x*s,y*s,a*s,b*s,r*s):c.rect(x*s,y*s,a*s,b*s);c.fill();},
   dot:(x,y,r,color)=>{c.fillStyle=color;c.beginPath();c.arc(x*s,y*s,r*s,0,7);c.fill();},
   ring:(x,y,r,wide,color)=>{c.strokeStyle=color;c.lineWidth=wide*s;c.beginPath();c.arc(x*s,y*s,r*s,0,7);c.stroke();},
   line:(pts,wide,color)=>{c.strokeStyle=color;c.lineWidth=wide*s;c.lineJoin=c.lineCap='round';c.beginPath();pts.forEach(([x,y],i)=>c[i?'lineTo':'moveTo'](x*s,y*s));c.stroke();},
   text:(t,x,y,size,color='#e9edf0',turn=0,font='600')=>{c.save();c.translate(x*s,y*s);c.rotate(turn*Math.PI/180);c.fillStyle=color;c.textAlign='center';c.textBaseline='middle';c.font=font+' '+size*s+'px Arial,sans-serif';c.fillText(t,0,0);c.restore();},
   // Solder: a bright dome with a dark hole or a shiny top
   joint:(x,y,r=.62)=>{const g=c.createRadialGradient((x-r*.3)*s,(y-r*.35)*s,0,x*s,y*s,r*s);g.addColorStop(0,'#ffffff');g.addColorStop(.45,'#c3c8cc');g.addColorStop(1,'#70767c');c.fillStyle=g;c.beginPath();c.arc(x*s,y*s,r*s,0,7);c.fill();},
   hole:(x,y,r=.72)=>{p.dot(x,y,r,'#d9b45b');p.dot(x,y,r*.5,'#2a2620');},
   // Small parts seen from above: silver ends with a tan (capacitor) or black (resistor) middle, and a soft shadow
   part:(x,y,a,b,kind,mark)=>{c.fillStyle='#0006';c.fillRect((x-a/2-.1)*s,(y-b/2+.06)*s,(a+.3)*s,(b+.22)*s);const tall=b>a,L=tall?b:a,W=tall?a:b,e=L*.24;c.save();c.translate(x*s,y*s);if(tall)c.rotate(Math.PI/2);c.fillStyle='#d5d9dc';c.fillRect(-L/2*s,-W/2*s,L*s,W*s);c.fillStyle=kind==='cap'?'#a9794f':'#1a1b1e';c.fillRect((-L/2+e)*s,-W/2*s,(L-2*e)*s,W*s);c.fillStyle='#fff5';c.fillRect(-L/2*s,-W/2*s,L*s,W*.22*s);c.restore();if(mark)p.text(mark,x,y,W*.62,'#e8e8e8',tall?90:0);},
   vias:(list,color='#0005')=>{for(const [x,y] of list)p.dot(x,y,.16,color);}};
  draw(p);c.restore();});
 const row=(n,mid,step=2.54)=>Array.from({length:n},(_,i)=>mid+(i-(n-1)/2)*step);

 on('esp',p=>{p.box(0,0,p.w,p.h,'#101318');for(let i=0;i<9;i++)p.line([[19+i*1.1,4+i*.2],[19+i*1.1,7+i*.5],[24+i*1.6,11+i*.4],[24+i*1.6,15]],.16,'#1c222a');for(let i=0;i<7;i++)p.line([[21+i*1.5,24.4],[21+i*1.5,21-i*.4],[27+i*1.3,18.6]],.16,'#1c222a');
  row(15,p.w/2).forEach((x,i)=>{for(const y of [1.45,p.h-1.45]){p.hole(x,y,.85);p.joint(x,y,.5);}p.text(['EN','36','39','34','35','32','33','25','26','27','14','12','13','G','VIN'][i],x,p.h-3.3,1.05);p.text(['23','22','TX','RX','21','19','18','5','17','16','4','2','15','G','3V3'][i],x,3.3,1.05);});
  p.text('ESP32 DevKit V1',32.5,19.6,1.3,'#e9edf0',0,'700');for(const [x,y,k,t] of [[28.2,6.4,'res','103'],[30.4,6.4,'cap'],[32.6,6.4,'res','102'],[30,22,'cap'],[32.2,22,'cap'],[40.5,17.6,'res','471'],[42.7,17.6,'cap'],[41.6,10.2,'cap'],[29,9.2,'cap']])p.part(x,y,1.7,.9,k,t);p.text('EN',46.4,7.2,.9);p.text('BOOT',46.3,21.2,.9);});

 on('pack',p=>{const {w,h}=p;p.box(0,0,w,h,'#f3f3f0');c.save();c.beginPath();c.rect(.7*16,0,(w-1.4)*16,h*16);c.clip();p.box(0,0,w,h,'#1c2836');const poly=(pts,color)=>{c.fillStyle=color;c.beginPath();pts.forEach(([x,y],i)=>c[i?'lineTo':'moveTo'](x*16,y*16));c.fill();};
  poly([[17,0],[34,0],[29,h],[13,h]],'#2b2740');poly([[29,0],[36.4,0],[31.6,h],[25,h]],'#4a2650');poly([[35.8,0],[36.8,0],[32,h],[31,h]],'#e0719b');poly([[36.8,0],[w,0],[w,h],[32,h]],'#e9a92b');
  p.text('2S LiPo',14.6,5.7,4.7,'#f2f0ea',0,'700');p.text('Lithium polymer battery',14.8,9.9,1.5,'#c9b27a');p.text('450',42.2,8.9,4.6,'#1c1408',0,'700');p.text('mAh',49.9,10.1,1.9,'#1c1408',0,'700');p.box(47.7,5.9,4.4,2.3,'#1c1408',.3);p.text('95C',49.9,7.1,1.8,'#e9a92b',0,'700');['2 CELLS','7.4 V','3.33 Wh'].forEach((t,i)=>{p.ring(47.7,1.4+i*1.4,.3,.12,'#1c1408');p.text(t,51,1.45+i*1.4,1.05,'#1c1408');});c.restore();c.fillStyle='#ffffff14';c.fillRect(0,1.2*16,w*16,1.6*16);});

 on('shield',p=>{p.box(0,0,p.w,p.h,'#12161b');for(let i=0;i<15;i++){const x=16.22+i*2.54;p.line([[x,8],[x,14]],.5,'#1b2128');p.line([[x,40],[x,46]],.5,'#1b2128');for(const y of [2.6,5.1,48.9,51.4])p.hole(x,y,.8);p.text(['3V3','G','15','2','4','16','17','5','18','19','21','RX','TX','22','23'][14-i],x,7.4,1.15);p.text(['VIN','G','13','12','14','27','26','25','33','32','35','34','39','36','EN'][14-i],x,46.7,1.15);}
  for(const [x,y] of [[4,4],[64,4],[4,50],[64,50]])p.ring(x,y,2.7,.5,'#d9b45b');p.text('ESP32 30-pin expansion board',34,27,2.1,'#dfe5ea');p.text('G',12.6,2.7,1.5);p.text('S',12.6,5.2,1.5);p.text('G',12.6,51.4,1.5);p.text('S',12.6,49,1.5);for(const [x,y,k] of [[57,24,'cap'],[57,26.4,'cap'],[57,29,'res'],[60.6,24,'res']])p.part(x,y,2.4,1.3,k);p.text('5V',63.8,36.4,1.5);p.text('PWR',60.6,31.4,1.3);});

 on('lid',p=>{const g=c.createLinearGradient(0,0,p.w*20,p.h*20);g.addColorStop(0,'#d6dade');g.addColorStop(.5,'#bcc2c8');g.addColorStop(1,'#d0d4d9');c.fillStyle=g;c.fillRect(0,0,p.w*20,p.h*20);p.dot(1.4,13.7,.45,'#6a7178');p.text('ESP32',5.6,4.6,3,'#4d545b',0,'700');p.text('WROOM-32',6.4,7.6,1.75,'#4d545b');p.text('Wi-Fi + Bluetooth',6.5,10,1.15,'#5e656c');p.text('T19',3.3,12.2,1.3,'#5e656c');for(let y=0;y<7;y++)for(let x=0;x<7;x++)if((x*5+y*3+x*y)%3)p.box(12.6+x*.42,10.6+y*.42,.42,.42,'#5e656c');});

 on('gyro',p=>{p.box(0,0,p.w,p.h,'#16307f');p.line([[3,9],[6,6],[13,6],[15,8]],.18,'#1e3b96');p.line([[4,3],[8,3],[9.4,4.6]],.18,'#1e3b96');row(8,10).forEach((x,i)=>{p.dot(x,14,1.02,'#b9bec4');p.joint(x,14,.7);p.text(['VCC','GND','SCL','SDA','XDA','XCL','AD0','INT'][i],x,11.4,1.25,'#fff',-90,'700');if(i<7&&i>1)p.line([[x,12.8],[x,12.4]],.2,'#1e3b96');});
  for(const x of [2.6,17.4]){p.dot(x,2.6,2.1,'#0e1f56');p.ring(x,2.6,1.8,.35,'#aeb6c4');}for(const [x,y,k,t] of [[4.6,6.6,'cap'],[4.6,8.4,'res','103'],[14.6,6.6,'cap'],[14.6,8.4,'res','103'],[16.6,6.6,'cap'],[7,2,'res','103']])p.part(x,y,1.7,.9,k,t);
  for(let i=0;i<6;i++)for(const [x,y,a,b] of [[8.75+i*.5,4.2,.26,.6],[8.75+i*.5,8.8,.26,.6],[7.7,5.25+i*.5,.6,.26],[12.3,5.25+i*.5,.6,.26]])p.box(x-a/2,y-b/2,a,b,'#ccd1d5');p.text('MPU-6050',10,1,1.3,'#fff',0,'700');});

 on('driver',p=>{p.box(0,0,p.w,p.h,'#c4161a');const dark='#9d0f13';for(let i=0;i<8;i++){const x=row(8,10.5)[i];p.line([[x,2],[x,3.6],[6+i*.7,5]],.4,dark);p.line([[x,16],[x,14.6],[5+i*.8,13]],.4,dark);}for(const y of [1.1,16.9])row(8,10.5).forEach(x=>p.joint(x,y,.86));
  for(let i=0;i<12;i++){const x=4.7+i*.65;p.box(x-.14,5,.28,1.4,'#cfd3d7');p.box(x-.14,11.6,.28,1.4,'#cfd3d7');}p.line([[13.1,4.9],[16.2,4.9],[16.2,8.4],[13.1,8.4],[13.1,4.9]],.18,'#fff');p.line([[13.1,9.6],[16.2,9.6],[16.2,13.1],[13.1,13.1],[13.1,9.6]],.18,'#fff');p.line([[17,4.5],[20.4,4.5],[20.4,13.3],[17,13.3],[17,4.5]],.2,'#fff');p.box(17.1,4.6,3.2,1.2,'#fff');p.text('177',1.4,9,1.2,'#fff',90);p.vias([[1,5],[1.7,5],[1,12.4],[1.7,12.4],[18,14.3],[18.7,14.3],[19.4,14.3],[12.4,14],[12,13.6]],'#5b0709');});

 on('reg',p=>{p.box(0,0,p.w,p.h,'#173a26');p.box(5.6,1.2,11,3.2,'#215237');p.box(1,5.2,3,7.2,'#215237');p.box(18.4,5.2,3,7.2,'#215237');for(const [x,y] of [[1.4,1.4],[20.9,1.4],[1.4,15.9],[20.9,15.9]]){p.box(x-1.2,y-1.2,2.4,2.4,'#d9b45b',.4);p.dot(x,y,.6,'#2a2620');}p.text('IN+',4.3,1.7,1.3);p.text('IN-',4.3,15.7,1.3);p.text('OUT+',17.6,1.7,1.3);p.text('OUT-',17.6,15.7,1.3);
  for(let i=0;i<4;i++)for(const x of [13.4,18.6])p.box(x-.5,6.5+i*1.27,1,.45,'#cfd3d7');for(const [x,y,k,t] of [[14,13.8,'res','104'],[11.6,13.8,'cap'],[3.4,5,'cap'],[3.4,12.6,'cap'],[14.6,3.4,'cap'],[11.8,3.4,'res','752']])p.part(x,y,1.9,1,k,t);p.text('MP1584',10.8,15.8,1.25);});

 on('tof',p=>{p.box(0,0,p.w,p.h,'#14181d');const X=x=>x+10,Y=h=>30.03-h;for(const [a,b] of [[[-6.3,28.2],[-3,27.4]],[[6,27.6],[3,26.6]],[[-5,22.4],[-2,23.8]],[[5,22.2],[2.6,23.6]]])p.line([a,b].map(([x,h])=>[X(x),Y(h)]),.18,'#1d232a');
  // White oval with a gap at the bottom, as on the TOF400C board
  c.strokeStyle='#f4f6f7';c.lineWidth=.2*28;c.lineCap='butt';c.beginPath();{const r=3.95*28,y=Y(25.7)*28,l=X(-2.3)*28,q=X(2.3)*28;c.moveTo(l+10,y+r);c.arc(l,y,r,Math.PI/2+.1,Math.PI*1.5);c.lineTo(q,y-r);c.arc(q,y,r,-Math.PI/2,Math.PI/2-.1);c.stroke();}
  for(const x of [-7.7,7.7])p.ring(X(x),Y(25.5),1.9,.5,'#c9a45a');p.text('400',X(3.9),Y(27.8),1.05,'#fff',0,'700');p.box(X(-1.9),Y(27.7),1.1,.2,'#fff');p.dot(X(1.2),Y(27.6),.16,'#fff');p.text('TOF400C-VL53L1X',X(0),Y(20.95),1.12,'#8f979e');for(let i=0;i<6;i++){const x=X((i-2.5)*2.54);p.dot(x,Y(19.2),.95,'#d9b45b');p.joint(x,Y(19.2),.66);}p.vias([[X(-4.4),Y(24)],[X(4.6),Y(24.4)],[X(-3.6),Y(28)],[X(0),Y(28.6)]],'#0a0c0f');});

 on('encoder',p=>{p.box(0,0,p.w,p.h,'#e6eae2');p.line([[2,5],[2,9],[4,11]],.3,'#d3d9cf');p.line([[10,5],[10,9],[8,11]],.3,'#d3d9cf');p.line([[6,5.4],[6,8.6]],.3,'#d3d9cf');['M1','GND','A','B','VCC','M2'].forEach((t,i)=>{const x=1.9+i*1.64;p.dot(x,1.2,.78,'#cdbf8b');p.joint(x,1.2,.58);p.text(t,x,3.7,1.42,'#17191c',-90,'700');});p.vias([[1.2,6.4],[10.8,6.4],[1.4,14.8],[10.6,14.8],[4.6,7],[7.4,7]],'#a9b0a5');p.ring(6,11.8,1.3,.5,'#b9a669');p.part(1.7,8.4,.9,1.7,'res');p.part(10.3,8.4,.9,1.7,'cap');});

 on('tb',p=>{p.box(0,0,p.w,p.h,'#17191d');p.dot(.8,4.6,.32,'#0c0d10');p.text('TB6612FNG',4.3,2.1,1.2,'#a4abb2');p.text('T19',4.3,3.6,.9,'#7e858c');});
 on('mpu',p=>{p.box(0,0,p.w,p.h,'#1b1d21');p.dot(.5,3.5,.2,'#8c939a');p.text('InvenSense',2,1,.58,'#a4abb2');p.text('MPU-6050',2,1.9,.72,'#a4abb2');p.text('T19',2,2.9,.6,'#a4abb2');});
 on('coil',p=>{p.box(0,0,p.w,p.h,'#53575c');p.box(.5,.5,4.4,4.4,'#474b50',1.2);p.text('4R7',2.7,2.7,1.8,'#e6e9eb',0,'700');});
 for(const job of jobs){job();await rest();}return cv;
}
