# Packs the team's M2 assembly (3MF) into one small file for the page. Three.js axes: x right, y up, z backwards; floor at y=0.
# python export_model.py <WALL-E_M2_Assembly_V2.3mf> <walle.bin>
import sys,json,gzip,struct,zipfile,xml.etree.ElementTree as ET,numpy as np
N='{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}'
def load(p):
    r=ET.parse(p).getroot();o={}
    for x in r.iter(N+'object'):
        m=x.find(N+'mesh');v=np.array([[float(a.get(k)) for k in 'xyz'] for a in m.find(N+'vertices')]);t=np.array([[int(a.get(k)) for k in('v1','v2','v3')] for a in m.find(N+'triangles')])
        o[x.get('id')]=(x.get('name'),v,t)
    out=[]
    for i in r.find(N+'build'):
        T=np.array([float(q) for q in i.get('transform','1 0 0 0 1 0 0 0 1 0 0 0').split()]).reshape(4,3);n,v,t=o[i.get('objectid')]
        out.append((n,v@T[:3]+T[3],t))
    return out
def comps(v,t):
    p=list(range(len(v)))
    def f(a):
        while p[a]!=a: p[a]=p[p[a]];a=p[a]
        return a
    for a,b,c in t: p[f(a)]=f(b);p[f(b)]=f(c)
    r=np.array([f(i) for i in range(len(v))]);return [np.where(r==k)[0] for k in np.unique(r)]
P={n:(v,t) for n,v,t in load(zipfile.ZipFile(sys.argv[1]).open('3D/3dmodel.model'))}
out={}
def add(g,v,t):
    w=np.stack([v[:,0],v[:,2]+4,-v[:,1]],1);o=out.setdefault(g,[[],[],0]);o[0].append(w);o[1].append(t+o[2]);o[2]+=len(w)
def split(n,rule):
    v,t=P[n]
    for c in comps(v,t):
        a,b=v[c].min(0),v[c].max(0);g=rule(len(c),a,b,b-a)
        if not g: continue
        m=np.full(len(v),-1);m[c]=np.arange(len(c));tt=t[np.isin(t[:,0],c)];add(g,v[c],m[tt])
# The recessed WALL-E letters on the deck get their own name, so the page can colour them.
v,t=P['Upper_Deck'];low=(abs(v[t][:,:,2]-52.4)<.02).all(1);add('mark',v,t[low]);add('deck',v,t[~low])
# One drive side; the page turns it round for the other side. The page draws its own plate, brackets, tyre and gearbox.
split('Left_N20_motor',lambda n,a,b,s:'magnet' if n==120 else 'shaft' if n==80 else 'can' if n==78 else None if s[0]>8 else 'encoder' if s[0]<1.5 and s[1]>17 else 'plug' if s[1]>9 else 'pads')
split('Left_wheel',lambda n,*_:None if n==516 else 'hub')
split('Left_motor_bracket',lambda n,*_:'mount' if n==104 else None)
# One distance sensor; used three times.
split('Front_TOF400C',lambda n,a,b,s:'tofboard' if n==316 else 'tofplug' if n==340 else 'tofscrew' if n>70 and a[2]>9 else None if n>70 else 'tofpin' if s[1]>10 else 'tofchip' if s[0]>4.5 else 'toflens' if s[0]>3.5 else 'tofpart')
split('MPU6050',lambda n,a,b,s:'gyroboard' if n==396 else 'gyrostand' if n==200 else 'gyrostand' if n==118 else None if n>70 or s[1]>7 else 'gyrochip')
split('TB6612FNG',lambda n,a,b,s:'driverboard' if n==584 else 'driverpin' if s[2]>5 else 'driverchip' if a[2]>7 and s[0]<9 else 'driverbase')
split('MP1584',lambda n,a,b,s:'regboard' if s[0]>21 else 'regcoil' if abs(s[2]-3)<.05 else 'regpad' if s[2]<.3 else 'regpart')
head=[];bufs=[]
zz=lambda a:np.where(a>=0,a*2,-a*2-1).astype('<u4')
for g,(v,t,_) in out.items():
    v=np.concatenate(v);t=np.concatenate(t);u,i=np.unique(t,return_inverse=True);v=np.round(v[u]*100).astype(int);t=i.reshape(-1,3)
    # drop unused/duplicate triangles, then store differences: small numbers compress well
    d=np.diff(v,axis=0,prepend=0);i=np.diff(t.reshape(-1),prepend=0)
    assert abs(d).max()<32768 and abs(i).max()<32768
    bufs+=[d.T.astype('<i2').tobytes(),i.astype('<i2').tobytes()];head.append([g,len(v),len(t)])
    print(f'{g:12s} v{len(v):5d} t{len(t):5d}')
h=json.dumps(head,separators=(',',':')).encode();h+=b' '*(-(len(h)+4)%4)
raw=struct.pack('<I',len(h))+h+b''.join(bufs);z=gzip.compress(raw,9,mtime=0);open(sys.argv[2],'wb').write(z);print(sum(x[2] for x in head),'triangles',len(raw),'->',len(z))
