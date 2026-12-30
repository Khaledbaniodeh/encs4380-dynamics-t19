import test from 'node:test';import assert from 'node:assert/strict';import {frame} from '../maze3d.mjs';
const rad=Math.PI/180,seen=(p,c,yaw,pitch,aspect)=>{const y=yaw*rad,q=pitch*rad,f=[Math.sin(y)*Math.cos(q),-Math.sin(q),Math.cos(y)*Math.cos(q)],pos=c.at.map((v,i)=>v-f[i]*c.dist),r=[-f[2],0,f[0]],n=Math.hypot(...r),R=r.map(v=>v/n),U=[R[1]*f[2]-R[2]*f[1],R[2]*f[0]-R[0]*f[2],R[0]*f[1]-R[1]*f[0]],d=p.map((v,i)=>v-pos[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),z=dot(d,f),t=Math.tan(13*rad);return [dot(d,R)/z/t/aspect,dot(d,U)/z/t];};
test('every corner of a maze is inside the picture and one side touches the margin, from any direction',()=>{
 for(const n of [4,16])for(const yaw of [180,164,90,215])for(const pitch of [30,60,85])for(const aspect of [.8,1.4,2.2]){const pts=[0,n*182].flatMap(x=>[0,-n*182].flatMap(z=>[[x,0,z],[x,50,z]])),c=frame(pts,yaw,pitch,aspect),v=pts.map(p=>seen(p,c,yaw,pitch,aspect)).flat().map(Math.abs),m=Math.max(...v);assert.ok(m<=.9501&&m>.94,[n,yaw,pitch,aspect,m].join());}
});
test('the moving camera keeps the robot and its next cells, and fills the picture with maze instead of empty floor',async()=>{
 const {around}=await import('../maze3d.mjs'),legs=[[2,0],[3,0],[3,1],[3,2],[3,3]].map(to=>({to,phase:0})),run={w:4,h:4},pose={i:2,x:3,y:.9,phase:0,act:'drive'};
 const {lo,hi}=around(run,legs,pose,1.6);assert.ok(lo[0]>=0&&hi[0]<=3&&lo[1]>=0&&hi[1]<=3);assert.ok(lo[1]<=0&&hi[1]>=3,'the next cells are in it');assert.equal(lo[0],0,'room on the left is used');
 const big=around({w:16,h:16},legs.map(l=>({...l,to:[l.to[0]+6,l.to[1]+6]})),{...pose,x:9,y:6.9},1.6);assert.ok(big.lo[0]<=8&&big.hi[0]>=9&&big.lo[0]>3&&big.hi[0]<14,JSON.stringify(big));assert.ok(big.hi[0]-big.lo[0]>=big.hi[1]-big.lo[1]);
 assert.deepEqual(around(run,legs,{...pose,i:-1},1.6),{lo:[0,0],hi:[3,3],edge:46});
});
