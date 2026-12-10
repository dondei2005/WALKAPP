'use strict';
/* ================= 🎮 3D 第一人稱街景 =================
   路：用 data/ 裡的道路點鋪路面（名稱含「路」寬、「街」中、「巷/弄/無名」窄）
   樓：沿路兩側隨機生成，種子取自路段編號 → 同一條巷子每次長得一樣
   位置：GPS 吸附到最近道路並平滑移動；面向用移動方向，站著時可用指南針
*/
let T3=null;
const V3={on:false,ready:false,building:false,origin:null,group:null,cx:0,cz:0,tx:0,tz:0,yaw:0,tyaw:0,yawOff:0,pitch:-.04,hp:null,lastPos:null,lastMove:0,compass:null,useCompass:false,keys:{},simAcc:0};
const R3=360;                         // 街景半徑（公尺）
const RW=[4.5,7,12];                  // 巷、街、路 的路寬
const FW=[[4,6],[5,9],[7,16]];        // 建築面寬
const DP=[[9,14],[10,16],[12,22]];    // 建築深度
const PAL=['#ebe5d8','#d9d2c3','#f2efe7','#c8c2b4','#ded7cb','#bcc7cc','#e5d6c0','#d0d9dd','#efe5d2','#d8cbc5','#c9d3c0','#e8dcd6'];
function rclass(n){if(!n||/巷|弄/.test(n))return 0;if(/街/.test(n))return 1;if(/路|大道|橋/.test(n))return 2;return 1}
function floors(c,r){const x=r();if(c===0)return 2+Math.floor(r()*4);if(c===1)return x<.7?3+Math.floor(r()*5):6+Math.floor(r()*8);return x<.5?4+Math.floor(r()*6):x<.9?8+Math.floor(r()*10):15+Math.floor(r()*20)}
function toLocal(lat,lng){const o=V3.origin;return[(lng-o.lng)*111320*Math.cos(o.lat*Math.PI/180),-(lat-o.lat)*110574]}
function toLatLng(x,z){const o=V3.origin;return{lat:o.lat-z/110574,lng:o.lng+x/(111320*Math.cos(o.lat*Math.PI/180))}}
function bearing(a,b){const r=Math.PI/180,y=Math.sin((b.lng-a.lng)*r)*Math.cos(b.lat*r),x=Math.cos(a.lat*r)*Math.sin(b.lat*r)-Math.sin(a.lat*r)*Math.cos(b.lat*r)*Math.cos((b.lng-a.lng)*r);return Math.atan2(y,x)}

async function init3D(){
  if(V3.ready)return true;
  $('#load3d').textContent='🏗️ 載入 3D 引擎…';$('#load3d').classList.remove('hidden');
  try{T3=await import('https://unpkg.com/three@0.160.0/build/three.module.js')}catch(e){$('#load3d').textContent='⚠️ 3D 引擎載入失敗，請檢查網路';return false}
  const r=new T3.WebGLRenderer({canvas:$('#c3d'),antialias:true});
  r.setPixelRatio(Math.min(devicePixelRatio,1.5));
  const sc=new T3.Scene(),sky=new T3.Color('#c4e4fb');sc.background=sky;sc.fog=new T3.Fog(sky,50,R3-20);
  const cam=new T3.PerspectiveCamera(70,1,.3,R3+50);
  sc.add(new T3.HemisphereLight('#ffffff','#8d917f',1.0));
  const dl=new T3.DirectionalLight('#fff4dc',1.2);dl.position.set(90,160,50);sc.add(dl);
  const ground=new T3.Mesh(new T3.PlaneGeometry(4000,4000),new T3.MeshLambertMaterial({color:'#cfcbbd'}));ground.rotation.x=-Math.PI/2;sc.add(ground);
  // 窗戶貼圖：白底（乘上頂點顏色）＋一扇窗
  const tc=document.createElement('canvas');tc.width=tc.height=64;const g=tc.getContext('2d');
  g.fillStyle='#fff';g.fillRect(0,0,64,64);g.fillStyle='#e2e2e2';g.fillRect(0,59,64,5);
  g.fillStyle='#d4d4d4';g.fillRect(13,13,38,36);g.fillStyle='#6d88a3';g.fillRect(16,16,32,30);g.fillStyle='#a3bbd1';g.fillRect(16,16,32,7);g.fillStyle='#d4d4d4';g.fillRect(31,16,2,30);
  const tex=new T3.CanvasTexture(tc);tex.wrapS=tex.wrapT=T3.RepeatWrapping;tex.colorSpace=T3.SRGBColorSpace;tex.anisotropy=4;
  Object.assign(V3,{r,sc,cam,tex,monG:new T3.Group(),ready:true,emojiTex:{}});
  sc.add(V3.monG);
  addEventListener('resize',resize3D);
  setupLook();
  return true;
}
function resize3D(){if(!V3.ready)return;const c=$('#c3d'),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;V3.r.setSize(w,h,false);V3.cam.aspect=w/h;V3.cam.updateProjectionMatrix()}

/* ---------- 建街景 ---------- */
async function buildScene(lat,lng){
  if(V3.building)return;V3.building=true;$('#load3d').textContent='🏗️ 建造街景中…';$('#load3d').classList.remove('hidden');
  await new Promise(r=>setTimeout(r,30));
  V3.origin={lat,lng};
  const near=DIST.filter(d=>lat>d.bb[0]-.004&&lat<d.bb[2]+.004&&lng>d.bb[1]-.004&&lng<d.bb[3]+.004);
  for(const d of near)await loadDist(d.id);
  if(V3.group){V3.sc.remove(V3.group);V3.group.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material&&o.material!==V3.bMat&&o.material!==V3.rMat)o.material.dispose()})}
  const grp=new T3.Group(),segs=[];
  for(const id in dists){const d=dists[id];
    for(const w of d.ways){const cls=rclass(w.n),hw=RW[cls]/2;
      w.s.forEach((seg,si)=>{for(let pi=0;pi<seg.length-1;pi++){
        const p=seg[pi],q=seg[pi+1],[ax,az]=toLocal(p[0],p[1]);if(ax*ax+az*az>R3*R3)continue;
        const [bx,bz]=toLocal(q[0],q[1]);
        segs.push({ax,az,bx,bz,hw,cls,n:w.n,vis:d.vis.has(w.id+'.'+si+'.'+pi)&&d.vis.has(w.id+'.'+si+'.'+(pi+1)),seed:w.id+':'+si+':'+pi});
      }});
    }}
  V3.segs=segs;
  // 佔用格（1m）：路面＋人行道不能蓋樓
  const OFF=R3+40,N=OFF*2,occ=new Uint8Array(N*N);
  const ci=(x,z)=>{const i=Math.floor(x+OFF),j=Math.floor(z+OFF);return(i<0||j<0||i>=N||j>=N)?-1:j*N+i};
  for(const s of segs){
    const rr=s.hw+1.0,minx=Math.floor(Math.min(s.ax,s.bx)-rr+OFF),maxx=Math.ceil(Math.max(s.ax,s.bx)+rr+OFF),minz=Math.floor(Math.min(s.az,s.bz)-rr+OFF),maxz=Math.ceil(Math.max(s.az,s.bz)+rr+OFF);
    const vx=s.bx-s.ax,vz=s.bz-s.az,L2=vx*vx+vz*vz||1e-9;
    for(let j=Math.max(0,minz);j<=Math.min(N-1,maxz);j++)for(let i=Math.max(0,minx);i<=Math.min(N-1,maxx);i++){
      const x=i+.5-OFF,z=j+.5-OFF;let t=((x-s.ax)*vx+(z-s.az)*vz)/L2;t=t<0?0:t>1?1:t;
      const dx=x-(s.ax+vx*t),dz=z-(s.az+vz*t);if(dx*dx+dz*dz<=rr*rr)occ[j*N+i]=1;
    }
  }
  // 路面
  const rp=[],rc=[];
  const lin=h=>{const c=new T3.Color(h);return[c.r,c.g,c.b]},ASP=[lin('#6b6f73'),lin('#5d6166'),lin('#4f5358')],GRN=lin('#43a862'),LINE=lin('#f1f1e8');
  const pushTri=(arr,a,b,c)=>arr.push(...a,...b,...c);
  for(const s of segs){
    const L=Math.hypot(s.bx-s.ax,s.bz-s.az)||1e-6,nx=-(s.bz-s.az)/L*s.hw,nz=(s.bx-s.ax)/L*s.hw,y=.02+s.cls*.008+(s.vis?.03:0);
    const c=s.vis?GRN:ASP[s.cls];
    const A=[s.ax+nx,y,s.az+nz],B=[s.ax-nx,y,s.az-nz],C=[s.bx-nx,y,s.bz-nz],D=[s.bx+nx,y,s.bz+nz];
    pushTri(rp,A,B,C);pushTri(rp,A,C,D);
    // 接頭的圓
    for(let k=0;k<8;k++){const a1=k/8*Math.PI*2,a2=(k+1)/8*Math.PI*2;pushTri(rp,[s.bx,y,s.bz],[s.bx+Math.cos(a1)*s.hw,y,s.bz+Math.sin(a1)*s.hw],[s.bx+Math.cos(a2)*s.hw,y,s.bz+Math.sin(a2)*s.hw])}
    for(let k=0;k<30;k++)rc.push(...c);
    // 主要道路的中線
    if(s.cls===2&&L>6){const ux=(s.bx-s.ax)/L,uz=(s.bz-s.az)/L,px=-uz*.12,pz=ux*.12,y2=y+.006;
      for(let t=1;t+3<L;t+=7){const a=[s.ax+ux*t+px,y2,s.az+uz*t+pz],b=[s.ax+ux*t-px,y2,s.az+uz*t-pz],cc=[s.ax+ux*(t+3)-px,y2,s.az+uz*(t+3)-pz],d=[s.ax+ux*(t+3)+px,y2,s.az+uz*(t+3)+pz];
        pushTri(rp,a,b,cc);pushTri(rp,a,cc,d);for(let k=0;k<6;k++)rc.push(...LINE)}}
  }
  const rg=new T3.BufferGeometry();rg.setAttribute('position',new T3.Float32BufferAttribute(rp,3));rg.setAttribute('color',new T3.Float32BufferAttribute(rc,3));
  V3.rMat=V3.rMat||new T3.MeshBasicMaterial({vertexColors:true,side:T3.DoubleSide,fog:true});
  grp.add(new T3.Mesh(rg,V3.rMat));
  // 建築
  const bp=[],bu=[],bc=[];
  const col=new T3.Color();
  function addBox(cs,h,hex,shade){
    col.set(hex);const cr=col.r,cg=col.g,cb=col.b;
    for(let k=0;k<4;k++){
      const a=cs[k],b=cs[(k+1)%4],len=Math.hypot(b[0]-a[0],b[1]-a[1]),U=Math.max(1,Math.round(len/3)),Vv=h/3.2,f=k%2?shade:1;
      bp.push(a[0],0,a[1], b[0],0,b[1], b[0],h,b[1],  a[0],0,a[1], b[0],h,b[1], a[0],h,a[1]);
      bu.push(0,0, U,0, U,Vv,  0,0, U,Vv, 0,Vv);
      for(let q=0;q<6;q++)bc.push(cr*f,cg*f,cb*f);
    }
    bp.push(cs[0][0],h,cs[0][1], cs[1][0],h,cs[1][1], cs[2][0],h,cs[2][1],  cs[0][0],h,cs[0][1], cs[2][0],h,cs[2][1], cs[3][0],h,cs[3][1]);
    for(let q=0;q<6;q++){bu.push(.08,.08);bc.push(cr*.78,cg*.78,cb*.78)}
  }
  let nb=0;
  for(const s of segs){
    const L=Math.hypot(s.bx-s.ax,s.bz-s.az);if(L<2)continue;
    const dx=(s.bx-s.ax)/L,dz=(s.bz-s.az)/L;
    for(const side of [1,-1]){
      const nx=-dz*side,nz=dx*side,r=rng(hstr(s.seed+':'+side)),set=s.hw+1.8;let t=r()*1.2;
      while(t<L){
        const w=FW[s.cls][0]+r()*(FW[s.cls][1]-FW[s.cls][0]);if(t+w>L+2.5)break;
        let dep=DP[s.cls][0]+r()*(DP[s.cls][1]-DP[s.cls][0]);const fl=floors(s.cls,r),pick=r(),gap=r();
        const cx=s.ax+dx*(t+w/2),cz=s.az+dz*(t+w/2);
        const fits=dd=>{for(let u=-w/2+.4;u<=w/2-.4;u+=.9)for(let v=set+.4;v<=set+dd;v+=.9){const c=ci(cx+dx*u+nx*v,cz+dz*u+nz*v);if(c<0||occ[c])return false}return true};
        let ok=false;for(const dd of [dep,dep*.6,dep*.35]){if(dd>=4&&fits(dd)){dep=dd;ok=true;break}}
        if(ok){
          for(let u=-w/2;u<=w/2;u+=.7)for(let v=set;v<=set+dep;v+=.7){const c=ci(cx+dx*u+nx*v,cz+dz*u+nz*v);if(c>=0)occ[c]=2}
          const p=(u,v)=>[cx+dx*u+nx*v,cz+dz*u+nz*v];
          const h=fl*3.2,hex=fl>=15?(pick<.5?'#8fa8c0':'#a9b8c6'):PAL[Math.floor(pick*PAL.length)];
          addBox([p(-w/2,set),p(w/2,set),p(w/2,set+dep),p(-w/2,set+dep)],h,hex,.86);nb++;
        }
        t+=w+(gap<.15?1.5+gap*20:.05);
      }
    }
  }
  if(bp.length){
    const bg=new T3.BufferGeometry();bg.setAttribute('position',new T3.Float32BufferAttribute(bp,3));bg.setAttribute('uv',new T3.Float32BufferAttribute(bu,2));bg.setAttribute('color',new T3.Float32BufferAttribute(bc,3));bg.computeVertexNormals();
    V3.bMat=V3.bMat||new T3.MeshLambertMaterial({map:V3.tex,vertexColors:true,side:T3.DoubleSide});
    grp.add(new T3.Mesh(bg,V3.bMat));
  }
  V3.sc.add(grp);V3.group=grp;
  // 相機座標換到新原點
  if(V3.hp){const [x,z]=toLocal(V3.hp.lat,V3.hp.lng);V3.cx=V3.tx=x;V3.cz=V3.tz=z}
  V3.building=false;$('#load3d').classList.add('hidden');
  sync3DMons();
  return nb;
}

/* ---------- 吸附到道路 ---------- */
function snap(lat,lng){
  let best=null,bd=35;
  for(const id in dists){const d=dists[id],bb=d.bb;
    if(lat<bb[0]-.0005||lat>bb[2]+.0005||lng<bb[1]-.0005||lng>bb[3]+.0005)continue;
    const by=Math.floor(lat/BK),bx=Math.floor(lng/BK);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){const Lst=d.idx.get((by+i)+','+(bx+j));if(!Lst)continue;
      for(const [w,si,pi] of Lst){const seg=w.s[si];
        for(const k of [pi-1,pi]){if(k<0||k+1>=seg.length)continue;const a=seg[k],b=seg[k+1];
          const kx=Math.cos(lat*Math.PI/180),vx=(b[1]-a[1])*kx,vy=b[0]-a[0],L2=vx*vx+vy*vy||1e-12;
          let t=(((lng-a[1])*kx)*vx+(lat-a[0])*vy)/L2;t=t<0?0:t>1?1:t;
          const pl=a[0]+vy*t,pg=a[1]+(b[1]-a[1])*t,dd=dist(lat,lng,pl,pg);
          if(dd<bd){bd=dd;best={lat:pl,lng:pg,n:w.n}}
        }}}
  }
  return best;
}

/* ---------- 怪獸（看板） ---------- */
function emojiTex(e){
  if(V3.emojiTex[e])return V3.emojiTex[e];
  const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  g.font='96px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(e,64,70);
  const t=new T3.CanvasTexture(c);t.colorSpace=T3.SRGBColorSpace;return V3.emojiTex[e]=t;
}
function sync3DMons(){
  if(!V3.ready||!V3.origin||!pos)return;
  while(V3.monG.children.length){const o=V3.monG.children.pop();o.material.dispose()}
  for(const m of spawnsNear(pos.lat,pos.lng)){
    const s=SPM[m.sp],sp=new T3.Sprite(new T3.SpriteMaterial({map:emojiTex(s.e),fog:true}));
    const [x,z]=toLocal(m.lat,m.lng);const sz=s.r>=4?4:s.r>=3?3.2:2.4;
    sp.scale.set(sz,sz,1);sp.position.set(x,sz*.6,z);sp.userData={m,y:sz*.6,ph:Math.random()*6};
    // 腳下的光圈（顏色＝稀有度）
    V3.monG.add(sp);
  }
}
const _refreshMons2D=refreshMons;
refreshMons=function(){_refreshMons2D();if(V3.on)sync3DMons()};

/* ---------- 視角操作 ---------- */
function setupLook(){
  const c=$('#c3d');let down=null,moved=false;
  c.addEventListener('pointerdown',e=>{down={x:e.clientX,y:e.clientY,yo:V3.yawOff,p:V3.pitch};moved=false;c.setPointerCapture(e.pointerId)});
  c.addEventListener('pointermove',e=>{if(!down)return;const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.abs(dx)+Math.abs(dy)>6)moved=true;
    V3.yawOff=down.yo-dx*.006;V3.pitch=Math.max(-.7,Math.min(.5,down.p-dy*.004))});
  c.addEventListener('pointerup',e=>{if(!moved)tap3D(e);down=null});
  addEventListener('keydown',e=>{if(!V3.on)return;const k={ArrowUp:'f',ArrowDown:'b',ArrowLeft:'l',ArrowRight:'r',w:'f',s:'b',a:'l',d:'r'}[e.key];if(k){V3.keys[k]=1;e.preventDefault()}});
  addEventListener('keyup',e=>{const k={ArrowUp:'f',ArrowDown:'b',ArrowLeft:'l',ArrowRight:'r',w:'f',s:'b',a:'l',d:'r'}[e.key];if(k)V3.keys[k]=0});
  document.querySelectorAll('#pad button').forEach(b=>{const k=b.dataset.k;
    b.addEventListener('pointerdown',e=>{e.preventDefault();V3.keys[k]=1});
    ['pointerup','pointerleave','pointercancel'].forEach(ev=>b.addEventListener(ev,()=>V3.keys[k]=0));
  });
}
function tap3D(e){
  const rc=new T3.Raycaster(),c=$('#c3d').getBoundingClientRect();
  rc.setFromCamera(new T3.Vector2((e.clientX-c.left)/c.width*2-1,-(e.clientY-c.top)/c.height*2+1),V3.cam);
  const hit=rc.intersectObjects(V3.monG.children)[0];if(!hit)return;
  const m=hit.object.userData.m,d=dist(pos.lat,pos.lng,m.lat,m.lng);
  if(d>CATCH_R)toast(`${SPM[m.sp].e} 太遠了，再走近 ${Math.ceil(d-CATCH_R)} 公尺`);else openCatch(m);
}
$('#b3Reset').onclick=()=>{V3.yawOff=0;V3.pitch=-.04};
$('#b3Compass').onclick=async()=>{
  if(V3.useCompass){V3.useCompass=false;$('#b3Compass').classList.remove('on');toast('🧭 指南針關閉');return}
  try{if(typeof DeviceOrientationEvent!=='undefined'&&DeviceOrientationEvent.requestPermission){const p=await DeviceOrientationEvent.requestPermission();if(p!=='granted')throw 0}}catch(e){toast('沒有取得指南針權限');return}
  const h=ev=>{let hd=null;if(ev.webkitCompassHeading!=null)hd=ev.webkitCompassHeading;else if(ev.absolute&&ev.alpha!=null)hd=360-ev.alpha;if(hd!=null)V3.compass=hd*Math.PI/180};
  addEventListener('deviceorientationabsolute',h);addEventListener('deviceorientation',h);
  V3.useCompass=true;$('#b3Compass').classList.add('on');toast('🧭 站著不動時，用指南針決定面向');
};

/* ---------- 主迴圈 ---------- */
function on3DPos(){
  const raw={lat:pos.lat,lng:pos.lng},sn=settings.sim?null:snap(raw.lat,raw.lng),p=sn||raw;
  if(Object.keys(dists).length){const name=(sn&&sn.n)||(snap(raw.lat,raw.lng)||{}).n;
    $('#h3d').textContent=`📍 ${name||'（無名巷道）'}｜${$('#zonechip').textContent.replace('🗺️ ','')}`}
  if(!V3.origin||dist(V3.origin.lat,V3.origin.lng,p.lat,p.lng)>R3*.55){V3.hp=p;buildScene(p.lat,p.lng);}
  if(!V3.origin)return;
  if(V3.hp&&!settings.sim){const d=dist(V3.hp.lat,V3.hp.lng,p.lat,p.lng);if(d>4){V3.tyaw=bearing(V3.hp,p);V3.hp=p;V3.lastMove=Date.now()}}
  else V3.hp=p;
  const [x,z]=toLocal(p.lat,p.lng);V3.tx=x;V3.tz=z;
}
function loop(t){
  if(!V3.on)return;requestAnimationFrame(loop);
  const dt=Math.min(.1,(t-(V3.lt||t))/1000);V3.lt=t;
  if(!V3.building&&pos&&(!V3.lastPos||pos.lat!==V3.lastPos.lat||pos.lng!==V3.lastPos.lng||!V3.origin)){V3.lastPos={...pos};on3DPos()}
  if(!V3.origin||V3.building){V3.r.render(V3.sc,V3.cam);return}
  // 模擬模式：方向鍵走路
  if(settings.sim){
    if(V3.keys.l)V3.tyaw-=1.6*dt;if(V3.keys.r)V3.tyaw+=1.6*dt;
    const mv=(V3.keys.f?1:0)-(V3.keys.b?1:0);
    if(mv){const sp=4*mv*dt;V3.tx+=Math.sin(V3.tyaw)*sp;V3.tz-=Math.cos(V3.tyaw)*sp;V3.simAcc+=dt;
      if(V3.simAcc>.35){V3.simAcc=0;const ll=toLatLng(V3.tx,V3.tz);follow=true;onPos(ll.lat,ll.lng,5,true)}}
  }
  if(pos&&(pos.lat!==V3.lastPos.lat||pos.lng!==V3.lastPos.lng)){V3.lastPos={...pos};on3DPos()}
  if(V3.useCompass&&V3.compass!=null&&!settings.sim&&Date.now()-V3.lastMove>3000)V3.tyaw=V3.compass;
  const k=1-Math.exp(-dt*(settings.sim?12:3));V3.cx+=(V3.tx-V3.cx)*k;V3.cz+=(V3.tz-V3.cz)*k;
  let dy=V3.tyaw-V3.yaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));V3.yaw+=dy*(1-Math.exp(-dt*(settings.sim?14:4)));
  const yw=V3.yaw+V3.yawOff,bob=settings.sim&&(V3.keys.f||V3.keys.b)?Math.sin(t/140)*.05:0;
  V3.cam.position.set(V3.cx,1.6+bob,V3.cz);
  V3.cam.lookAt(V3.cx+Math.sin(yw)*Math.cos(V3.pitch),1.6+bob+Math.sin(V3.pitch),V3.cz-Math.cos(yw)*Math.cos(V3.pitch));
  for(const s of V3.monG.children)s.position.y=s.userData.y+Math.sin(t/400+s.userData.ph)*.25;
  V3.r.render(V3.sc,V3.cam);
}
async function enter3D(){
  if(!(await init3D()))return;
  V3.on=true;resize3D();
  $('#pad').classList.toggle('hidden',!settings.sim);
  if(!pos){$('#load3d').textContent='📍 等待定位中…';$('#load3d').classList.remove('hidden')}
  else if(!V3.origin){$('#load3d').classList.remove('hidden')}else $('#load3d').classList.add('hidden');
  V3.lastPos=null;V3.lt=0;requestAnimationFrame(loop);
}
function exit3D(){V3.on=false;V3.keys={}}
