// See-Saw: the 3D see-saw, its physics and the themed pieces (three.js r128 + cannon.js 0.6.2, loaded as globals).
// The game engine drives it: drop() a piece, and the scene reports landings and tips back through hooks.
//   hooks: { onLand({side, weight, info, load}), onTip(loser, load), onReset(), sound() -> {on, vol} }
export function createScene(container, hooks = {}, opts = {}) {
const RED='#e8384f',BLUE='#2f7ff0',GOLD='#ffc43d';
const TEAM={L:{name:'Red',col:RED},R:{name:'Blue',col:BLUE}};
const other=s=>s==='L'?'R':'L';
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix=(a,b,t)=>'#'+new THREE.Color(a).lerp(new THREE.Color(b),t).getHexString();
const rand=(a,b)=>a+Math.random()*(b-a);

/* ---------- renderer / scene ---------- */
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.outputEncoding=THREE.sRGBEncoding;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
container.prepend(renderer.domElement);renderer.domElement.style.cssText='display:block;width:100%;height:100%';
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(40,1,0.1,500);
const hemi=new THREE.HemisphereLight(0xffffff,0x667788,.7);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffffff,1.2);
sun.position.set(-9,20,13);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-18,right:18,top:18,bottom:-8,near:1,far:70});
sun.shadow.camera.updateProjectionMatrix();sun.shadow.bias=-0.0004;sun.shadow.normalBias=0.02;scene.add(sun);

function cv(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')]}
function tex(c){const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=4;return t}
function rr(x,a,b,w,h,r){x.beginPath();x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+h,r);x.arcTo(a+w,b+h,a,b+h,r);x.arcTo(a,b+h,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath()}
const mc={};
function M(c,o={}){const k=c+JSON.stringify(o);if(mc[k])return mc[k];const m=new THREE.MeshStandardMaterial({color:c,roughness:o.r??.6,metalness:o.m??0,flatShading:!!o.flat});if(o.e){m.emissive=new THREE.Color(o.e);m.emissiveIntensity=o.ei??.4}return mc[k]=m}
const GOLDO={r:.26,m:.7,e:'#7a4d00',ei:.35};
const SPH=new THREE.SphereGeometry(.5,28,20),BOX=new THREE.BoxGeometry(1,1,1),CONE=new THREE.ConeGeometry(.5,1,14),CYL=new THREE.CylinderGeometry(.5,.5,1,24,1,true),TOR=new THREE.TorusGeometry(1,.14,10,32),RING=new THREE.RingGeometry(.8,1.12,56);
const dotTex=(()=>{const[c,x]=cv(64,64);const g=x.createRadialGradient(32,32,0,32,32,32);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.5,'rgba(255,255,255,.6)');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(0,0,64,64);return tex(c)})();
const glowTex=(()=>{const[c,x]=cv(128,128);const g=x.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(255,230,140,1)');g.addColorStop(.35,'rgba(255,196,61,.55)');g.addColorStop(1,'rgba(255,196,61,0)');x.fillStyle=g;x.fillRect(0,0,128,128);return tex(c)})();
const glowMat=new THREE.SpriteMaterial({map:glowTex,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true});
function glow(sz){const s=new THREE.Sprite(glowMat);s.scale.set(sz,sz,1);return s}

/* ---------- physics ---------- */
const world=new CANNON.World();world.gravity.set(0,-22,0);
world.broadphase=new CANNON.SAPBroadphase(world);world.solver.iterations=12;
const mPlank=new CANNON.Material('plank'),mPiece=new CANNON.Material('piece'),mGround=new CANNON.Material('ground');
const cmPlank=new CANNON.ContactMaterial(mPlank,mPiece,{friction:.55,restitution:.32});
const cmPiece=new CANNON.ContactMaterial(mPiece,mPiece,{friction:.5,restitution:.22});
const cmGround=new CANNON.ContactMaterial(mGround,mPiece,{friction:.45,restitution:.3});
[cmPlank,cmPiece,cmGround].forEach(c=>world.addContactMaterial(c));
const G_PIECE=1,G_PLANK=2,G_GROUND=4;
const groundBody=new CANNON.Body({mass:0,material:mGround,collisionFilterGroup:G_GROUND,collisionFilterMask:G_PIECE});
groundBody.addShape(new CANNON.Plane());groundBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1,0,0),-Math.PI/2);world.addBody(groundBody);

const H=2.2,HALF=8.2,DEPTH=3.2,THICK=.36;
const MAX_PLAY=10*Math.PI/180,MAX_TIP=Math.asin((H-.06)/HALF);
const kin=()=>new CANNON.Body({mass:0,type:CANNON.Body.KINEMATIC,material:mPlank,collisionFilterGroup:G_PLANK,collisionFilterMask:G_PIECE});
const plank=kin();plank.position.set(0,H,0);
plank.addShape(new CANNON.Box(new CANNON.Vec3(HALF,THICK/2,DEPTH/2)),new CANNON.Vec3(0,THICK/2,0));
[-1,1].forEach(s=>plank.addShape(new CANNON.Box(new CANNON.Vec3(HALF,2,.12)),new CANNON.Vec3(0,THICK+2,s*(DEPTH/2+.12))));
world.addBody(plank);
function mkStop(lx,ly,hx,hy){const b=kin();b.addShape(new CANNON.Box(new CANNON.Vec3(hx,hy,DEPTH/2)));b.local=[lx,ly];b.gone=false;world.addBody(b);return b}
const stopL=mkStop(-HALF-.15,THICK+1.8,.15,1.8),stopR=mkStop(HALF+.15,THICK+1.8,.15,1.8),divider=mkStop(0,THICK+.32,.1,.32);
const stops=[stopL,stopR,divider];
let plankAngle=0,plankVel=0,targetAngle=0,slammed=false,tipDir=1;
const zAxis=new CANNON.Vec3(0,0,1);
function preStep(h){
  const tipping=state==='tip';
  const k=tipping?150:38,c=tipping?9:7.5;
  plankVel+=(k*(targetAngle-plankAngle)-c*plankVel)*h;
  plank.quaternion.setFromAxisAngle(zAxis,plankAngle);plank.angularVelocity.set(0,0,plankVel);plank.aabbNeedsUpdate=true;
  const co=Math.cos(plankAngle),si=Math.sin(plankAngle);
  for(const b of stops){const[lx,ly]=b.local;const rx=lx*co-ly*si,ry=lx*si+ly*co;b.position.set(rx,H+ry,0);b.quaternion.copy(plank.quaternion);b.velocity.set(-plankVel*ry,plankVel*rx,0);b.angularVelocity.set(0,0,plankVel);b.aabbNeedsUpdate=true}
}
function postStep(h){
  plankAngle+=plankVel*h;
  if(Math.abs(plankAngle)>MAX_TIP){plankAngle=Math.sign(plankAngle)*MAX_TIP;plankVel*=-.22;if(!slammed&&state==='tip'){slammed=true;shake+=reduce?0:1.1;SFX.slam();launch()}}
}

/* ---------- see-saw visuals ---------- */
const deckL=new THREE.MeshStandardMaterial(),deckR=new THREE.MeshStandardMaterial(),rimMat=new THREE.MeshStandardMaterial(),fulMat=new THREE.MeshStandardMaterial({roughness:.6});
const groundMat=new THREE.MeshStandardMaterial({roughness:1});
const ground=new THREE.Mesh(new THREE.CircleGeometry(170,64),groundMat);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);
const plankVis=new THREE.Group();plankVis.position.set(0,H,0);scene.add(plankVis);
function pm(geo,mat,x,y,z,parent=plankVis){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;parent.add(m);return m}
pm(new THREE.BoxGeometry(HALF,THICK,DEPTH),deckL,-HALF/2,THICK/2,0);
pm(new THREE.BoxGeometry(HALF,THICK,DEPTH),deckR,HALF/2,THICK/2,0);
[-1,1].forEach(s=>pm(new THREE.BoxGeometry(2*HALF,.22,.14),rimMat,0,THICK+.11,s*(DEPTH/2-.07)));
const divVis=pm(new THREE.BoxGeometry(.2,.64,DEPTH),M('#ffffff',{r:.45}),0,THICK+.32,0);
function post(side){const g=new THREE.Group();const col=TEAM[side].col;pm(new THREE.BoxGeometry(.32,1.6,DEPTH+.1),M(col,{r:.45}),0,.8,0,g);[-1,1].forEach(z=>{const k=pm(SPH,M(col,{r:.35}),0,1.75,z*(DEPTH/2-.2),g);k.scale.setScalar(.5)});g.position.set((side==='L'?-1:1)*(HALF+.16),0,0);g.userData.down=0;plankVis.add(g);return g}
const postL=post('L'),postR=post('R');
const tri=new THREE.Shape();tri.moveTo(-1.6,0);tri.lineTo(1.6,0);tri.lineTo(.2,H-.06);tri.lineTo(-.2,H-.06);tri.closePath();
const fg=new THREE.ExtrudeGeometry(tri,{depth:2,bevelEnabled:true,bevelSize:.08,bevelThickness:.08,bevelSegments:2});fg.translate(0,0,-1);
pm(fg,fulMat,0,0,0,scene);
const axle=pm(new THREE.CylinderGeometry(.24,.24,DEPTH+.6,24),M('#d6dbe2',{r:.3,m:.8}),0,H,0,scene);axle.rotation.x=Math.PI/2;

/* ---------- piece builders ---------- */
const texCache={};
function faceMat(kind,col,text,gold){
  const k=kind+col+text+gold;if(texCache[k])return texCache[k];
  const block=kind==='block';const[c,x]=block?cv(128,128):cv(256,192);const W=c.width,Hh=c.height;
  if(gold){const g=x.createLinearGradient(0,0,W,Hh);g.addColorStop(0,'#fff1a6');g.addColorStop(.5,GOLD);g.addColorStop(1,'#c88a00');x.fillStyle=g}else x.fillStyle=col;
  x.fillRect(0,0,W,Hh);
  x.strokeStyle=gold?'#7a4d00':'rgba(255,255,255,.9)';x.lineWidth=block?7:5;
  if(block){rr(x,12,12,104,104,14);x.stroke()}else x.strokeRect(14,14,228,164);
  x.fillStyle=gold?'#5c3a00':'#fff';x.textAlign='center';x.textBaseline='middle';
  let fs=block?78:44;x.font=`700 ${fs}px Fredoka, sans-serif`;
  while(x.measureText(text).width>W-56&&fs>16){fs-=2;x.font=`700 ${fs}px Fredoka, sans-serif`}
  x.fillText(text,W/2,Hh/2+(block?5:3));
  const m=new THREE.MeshStandardMaterial({map:tex(c),roughness:gold?.28:.55,metalness:gold?.55:0});
  if(gold){m.emissive=new THREE.Color('#5a3800');m.emissiveIntensity=.28}
  return texCache[k]=m;
}
function finish(g){g.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});return g}

function buildPenguin(t,gold,col){
  const s=[.66,.9,1.18][t],w=.82*s,h=1.12*s,d=.74*s;const o=new THREE.Group(),g=new THREE.Group();g.position.y=.2*h;o.add(g);
  const bodyCol=t===0?'#7f8a99':'#1e2534';
  const add=(geo,mat,x,y,z,sx,sy,sz)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);g.add(m);return m};
  add(SPH,M(bodyCol,{r:.55}),0,0,0,w,h,d);
  add(SPH,M('#f7f6f0',{r:.7}),0,-.06*h,.2*d,w*.74,h*.8,d*.62);
  const orange=M('#f39a2b',{r:.5});
  [-1,1].forEach(k=>{
    add(SPH,M('#ffffff',{r:.3}),k*.15*w,.25*h,.41*d,.17*s,.19*s,.1*s);
    add(SPH,M('#111111',{r:.2}),k*.15*w,.25*h,.46*d,.085*s,.1*s,.06*s);
    add(SPH,M(bodyCol,{r:.55}),k*.5*w,-.04*h,0,.15*s,.56*h,.42*d).rotation.z=k*.28;
    add(SPH,orange,k*.17*w,-.5*h,.2*d,.22*s,.07*s,.32*s);
    if(t===2)add(SPH,M('#f6b93b',{r:.5}),k*.32*w,.3*h,.25*d,.11*s,.17*s,.08*s);
  });
  add(CONE,orange,0,.13*h,.52*d,.09*s,.18*s,.09*s).rotation.x=Math.PI/2;
  const scarf=gold?M(GOLD,GOLDO):M(col,{r:.8});
  add(TOR,scarf,0,.05*h,0,w*.47,d*.5,s*.9).rotation.x=Math.PI/2;
  add(BOX,scarf,.22*w,-.12*h,.47*d,.11*s,.34*s,.05*s);
  if(gold){
    const cm=M(GOLD,GOLDO);add(CYL,cm,0,.5*h+.04*s,0,.34*s,.14*s,.34*s);
    for(let i=0;i<5;i++){const a=i*Math.PI*2/5;add(CONE,cm,Math.cos(a)*.17*s,.5*h+.15*s,Math.sin(a)*.17*s,.07*s,.12*s,.07*s)}
  }
  return{mesh:o,shape:new CANNON.Box(new CANNON.Vec3(w*.46,h/2,d*.46)),off:new CANNON.Vec3(0,.2*h,0),tagY:h*.7+.8,size:h,face:true,upright:true};
}
const BOOKS=['GRAMMAR','IDIOMS','VERBS','TENSES','PHRASAL VERBS','VOCABULARY','PREPOSITIONS','SPELLING','READING','IELTS','COLLOCATIONS','PRONUNCIATION'];
function buildBook(t,gold,col){
  const[w,h,d]=[[1,.22,.7],[1.2,.32,.88],[1.44,.5,1.06]][t];const g=new THREE.Group();
  const title=gold?'DICTIONARY':BOOKS[Math.random()*BOOKS.length|0];
  const cm=gold?M(GOLD,GOLDO):M(col,{r:.6});
  const add=(mat,sx,sy,sz,x,y,z)=>{const m=new THREE.Mesh(BOX,mat);m.scale.set(sx,sy,sz);m.position.set(x,y,z);g.add(m);return m};
  add(M('#f4ecd6',{r:.9}),w-.07,h-.07,d-.05,0,0,-.025);
  add([cm,cm,faceMat('book',col,title,gold),cm,cm,cm],w,.04,d,0,h/2-.02,0);
  add(cm,w,.04,d,0,-h/2+.02,0);
  add(cm,w,h,.05,0,0,d/2-.025);
  const band=M(gold?'#fff3b0':'#f2c14e',{r:.3,m:.6});
  [-.3,.3].forEach(x=>add(band,.06,h*.86,.02,x*w,0,d/2+.003));
  return{mesh:g,shape:new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2)),tagY:h/2+.8,size:w,face:true};
}
function rockGeo(r,seed){const g=new THREE.IcosahedronGeometry(r,1),p=g.attributes.position,v=new THREE.Vector3();for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).normalize();const f=1+.17*(Math.sin(v.x*5+seed)+Math.sin(v.y*6+seed*2)+Math.sin(v.z*7+seed*3))/3;v.multiplyScalar(r*f);p.setXYZ(i,v.x,v.y,v.z)}g.computeVertexNormals();return g}
function craterMat(col){const k='cr'+col;if(texCache[k])return texCache[k];const[c,x]=cv(256,128);x.fillStyle=mix('#c9ccd4',col,.28);x.fillRect(0,0,256,128);for(let i=0;i<26;i++){const r=rand(3,13),a=rand(0,256),b=rand(10,118);x.beginPath();x.arc(a,b,r,0,7);x.fillStyle='rgba(0,0,0,.16)';x.fill();x.lineWidth=2;x.strokeStyle='rgba(255,255,255,.22)';x.stroke()}return texCache[k]=new THREE.MeshStandardMaterial({map:tex(c),roughness:.9})}
function bandMat(col,extra={}){const k='bd'+col;if(texCache[k]&&!extra.own)return texCache[k];const[c,x]=cv(16,256);let y=0;while(y<256){const hh=rand(6,30);x.fillStyle=Math.random()<.5?mix(col,'#ffffff',rand(0,.4)):mix(col,'#000000',rand(0,.3));x.fillRect(0,y,16,hh);y+=hh}const m=new THREE.MeshStandardMaterial({map:tex(c),roughness:.5,...extra.p});if(extra.own)return m;return texCache[k]=m}
const STAR=(()=>{const s=new THREE.Shape();for(let i=0;i<10;i++){const a=Math.PI/2+i*Math.PI/5,r=i%2?.25:.58;i?s.lineTo(Math.cos(a)*r,Math.sin(a)*r):s.moveTo(Math.cos(a)*r,Math.sin(a)*r)}s.closePath();const g=new THREE.ExtrudeGeometry(s,{depth:.22,bevelEnabled:true,bevelThickness:.06,bevelSize:.05,bevelSegments:2});g.center();return g})();
function buildSpace(t,gold,col){
  const g=new THREE.Group();
  if(gold){const m=new THREE.Mesh(STAR,M(GOLD,{r:.25,m:.6,e:'#ffb300',ei:.65}));g.add(m);return{mesh:g,shape:new CANNON.Sphere(.46),tagY:1.2,size:1.2,round:true}}
  if(t===0){const r=.38,m=new THREE.Mesh(rockGeo(r,rand(0,20)),M(mix('#8a7f70',col,.38),{r:.95,flat:true}));m.userData.own=true;g.add(m);return{mesh:g,shape:new CANNON.Sphere(r*.95),tagY:r+.75,size:r*2,round:true}}
  if(t===1){const r=.5,m=new THREE.Mesh(SPH,craterMat(col));m.scale.setScalar(r*2);g.add(m);return{mesh:g,shape:new CANNON.Sphere(r),tagY:r+.75,size:r*2,round:true}}
  const r=.64,m=new THREE.Mesh(SPH,bandMat(col));m.scale.setScalar(r*2);g.add(m);
  const ringKey='rg'+col;const rm=texCache[ringKey]||(texCache[ringKey]=new THREE.MeshStandardMaterial({color:mix(col,'#ffffff',.5),side:THREE.DoubleSide,transparent:true,opacity:.85,roughness:.5}));
  const ring=new THREE.Mesh(RING,rm);ring.scale.setScalar(r*1.35);ring.rotation.x=-Math.PI/2+.38;g.add(ring);
  return{mesh:g,shape:new CANNON.Sphere(r),tagY:r+.85,size:r*2,round:true};
}

/* ---------- decor ---------- */
function decorShelves(){
  const g=new THREE.Group(),bx=new THREE.BoxGeometry(1,1,1);
  const wood=new THREE.MeshStandardMaterial({color:'#4a2c1a',roughness:.85}),board=new THREE.MeshStandardMaterial({color:'#7a4a2b',roughness:.7});
  const back=new THREE.Mesh(bx,wood);back.scale.set(110,34,1);back.position.set(0,17,-14.5);g.add(back);
  const rows=[.2,4.4,8.6,12.8,17,21.2,25.4];
  rows.forEach(y=>{const s=new THREE.Mesh(bx,board);s.scale.set(110,.35,1.8);s.position.set(0,y,-13.3);g.add(s)});
  const pal=['#8c2f39','#2d4a7a','#3e6b48','#c48a2c','#6a3d6e','#a8552d','#284d57','#b9a37a','#5a2a1e','#36454f'];
  const list=[];rows.slice(0,-1).forEach(y=>{let x=-54;while(x<54){const w=rand(.35,.85),h=rand(2.4,3.7);list.push([x+w/2,y+.18+h/2,w,h]);x+=w+rand(0,.06)}});
  const inst=new THREE.InstancedMesh(bx,new THREE.MeshStandardMaterial({roughness:.75}),list.length);const dm=new THREE.Object3D(),cc=new THREE.Color();
  list.forEach(([x,y,w,h],i)=>{dm.position.set(x,y,-13.4);dm.scale.set(w,h,1.4);dm.rotation.set(0,0,Math.random()<.04?.18:0);dm.updateMatrix();inst.setMatrixAt(i,dm.matrix);inst.setColorAt(i,cc.set(pal[i%pal.length]).offsetHSL(0,0,rand(-.06,.06)))});
  g.add(inst);
  const rug=new THREE.Mesh(new THREE.CircleGeometry(13,64),new THREE.MeshStandardMaterial({color:'#8c2f39',roughness:1}));rug.rotation.x=-Math.PI/2;rug.position.y=.02;g.add(rug);
  const rug2=new THREE.Mesh(new THREE.RingGeometry(11.6,12.2,64),new THREE.MeshStandardMaterial({color:'#e2b25a',roughness:1}));rug2.rotation.x=-Math.PI/2;rug2.position.y=.03;g.add(rug2);
  return finish(g);
}
function decorSpace(){
  const g=new THREE.Group(),N=1700,pos=new Float32Array(N*3);
  for(let i=0;i<N;i++){const th=rand(0,Math.PI*2),ph=rand(-.15,1.4),r=180;pos[i*3]=Math.cos(th)*Math.cos(ph)*r;pos[i*3+1]=Math.sin(ph)*r;pos[i*3+2]=Math.sin(th)*Math.cos(ph)*r}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));
  const stars=new THREE.Points(pg,new THREE.PointsMaterial({color:'#ffffff',size:2.2,sizeAttenuation:false,map:dotTex,transparent:true,depthWrite:false,fog:false}));g.add(stars);
  const pl=new THREE.Mesh(new THREE.SphereGeometry(26,48,32),bandMat('#7d5cff',{own:true,p:{fog:false,emissive:new THREE.Color('#2a1a66'),emissiveIntensity:.5}}));pl.position.set(-75,48,-160);g.add(pl);
  const ring=new THREE.Mesh(new THREE.RingGeometry(34,46,80),new THREE.MeshStandardMaterial({color:'#c9b8ff',side:THREE.DoubleSide,transparent:true,opacity:.6,fog:false,emissive:new THREE.Color('#3a2a80'),emissiveIntensity:.6}));ring.position.copy(pl.position);ring.rotation.set(-1.2,.3,0);g.add(ring);
  const mo=new THREE.Mesh(new THREE.SphereGeometry(7,40,24),new THREE.MeshStandardMaterial({color:'#d9dce6',roughness:.9,fog:false,emissive:new THREE.Color('#40435a'),emissiveIntensity:.5}));mo.position.set(70,32,-130);g.add(mo);
  const rg=new THREE.IcosahedronGeometry(1,1),rm=new THREE.MeshStandardMaterial({color:'#5a5277',roughness:.95,flatShading:true});
  [[-13,-6,1.5],[-17,-1,.9],[14,-7,2],[18,-3,1.1],[-11,-13,2.6],[12,-14,3],[-20,-10,1.7],[21,-12,2.2]].forEach(([x,z,s],i)=>{const m=new THREE.Mesh(rg,rm);m.position.set(x,s*.25,z);m.scale.set(s,s*.6,s);m.rotation.y=i;g.add(m)});
  g.userData.update=dt=>{stars.rotation.y+=dt*.004};
  return finish(g);
}

/* ---------- shared helpers for the extra themes ---------- */
const CYLC=new THREE.CylinderGeometry(.5,.5,1,28),OCT=new THREE.OctahedronGeometry(.5,0),DOD=new THREE.DodecahedronGeometry(.5,0);
const CUP=new THREE.CylinderGeometry(.5,.38,1,24),LID=new THREE.CylinderGeometry(.5,.5,1,22,1,false,0,Math.PI);
const GBAR=(()=>{const g=new THREE.CylinderGeometry(.36,.5,1,4,1);g.rotateY(Math.PI/4);return g})();
const WEDGE=(()=>{const s=new THREE.Shape();s.moveTo(0,0);s.lineTo(1,-.42);s.quadraticCurveTo(1.08,0,1,.42);s.closePath();const g=new THREE.ExtrudeGeometry(s,{depth:1,bevelEnabled:false,curveSegments:6});g.rotateX(-Math.PI/2);g.translate(-.5,0,0);return g})();
const rbCache={};
function rbox(w,h,d,r){const k=[w,h,d,r].join();if(rbCache[k])return rbCache[k];const s=new THREE.Shape(),a=w/2,b=h/2;
  s.moveTo(-a+r,-b);s.lineTo(a-r,-b);s.quadraticCurveTo(a,-b,a,-b+r);s.lineTo(a,b-r);s.quadraticCurveTo(a,b,a-r,b);s.lineTo(-a+r,b);s.quadraticCurveTo(-a,b,-a,b-r);s.lineTo(-a,-b+r);s.quadraticCurveTo(-a,-b,-a+r,-b);
  const g=new THREE.ExtrudeGeometry(s,{depth:Math.max(.01,d-2*r),bevelEnabled:true,bevelSize:r,bevelThickness:r,bevelOffset:-r,bevelSegments:3,curveSegments:5});g.center();return rbCache[k]=g}
const gearCache={};
function gearGeo(n,R,d){const k=[n,R,d].join();if(gearCache[k])return gearCache[k];const s=new THREE.Shape(),ri=R*.8,st=n*4;
  for(let i=0;i<st;i++){const a0=i/st*Math.PI*2,rad=(i%4===1||i%4===2)?R:ri,x=Math.cos(a0)*rad,y=Math.sin(a0)*rad;i?s.lineTo(x,y):s.moveTo(x,y)}s.closePath();
  const h=new THREE.Path();h.absarc(0,0,R*.22,0,Math.PI*2,true);s.holes.push(h);
  for(let i=0;i<5;i++){const p=new THREE.Path(),a0=i/5*Math.PI*2;p.absarc(Math.cos(a0)*R*.52,Math.sin(a0)*R*.52,R*.13,0,Math.PI*2,true);s.holes.push(p)}
  const g=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSize:d*.12,bevelThickness:d*.12,bevelSegments:1,curveSegments:14});g.center();return gearCache[k]=g}
function adder(g){return(geo,mat,x=0,y=0,z=0,sx=1,sy=sx,sz=sx,rx=0,ry=0,rz=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.rotation.set(rx,ry,rz);g.add(m);return m}}
function fit(g,o={}){const out=new THREE.Group();out.add(g);out.updateMatrixWorld(true);
  const bb=new THREE.Box3().setFromObject(g),c=bb.getCenter(new THREE.Vector3()),z=bb.getSize(new THREE.Vector3());
  const sh=o.shrink??.94,hy=z.y/2,lift=0;g.position.set(-c.x,-c.y+lift,-c.z);
  const shape=o.round?new CANNON.Sphere(Math.min(z.x,z.y,z.z)/2*.98):new CANNON.Box(new CANNON.Vec3(z.x/2*sh,hy,z.z/2*sh));
  return{mesh:out,shape,off:new CANNON.Vec3(0,lift,0),tagY:hy+lift+.7,size:Math.max(z.x,z.y),upright:!!o.upright,face:o.face??!!o.upright,round:!!o.round}}
const GM=()=>M(GOLD,GOLDO),SHINY=()=>M(GOLD,{r:.18,m:.9,e:'#6b4300',ei:.3});

/* ---------- blocks: satin studio cubes ---------- */
function buildBlock(t,gold,col){
  const s=[.66,.9,1.16][t],g=new THREE.Group();
  g.add(new THREE.Mesh(rbox(s,s,s,s*.12),gold?SHINY():M(col,{r:.3,m:.15})));
  g.add(new THREE.Mesh(rbox(s*1.01,s*.07,s*1.01,s*.03),gold?M('#fff2b8',{r:.2,m:.9}):M(mix(col,'#ffffff',.6),{r:.3,m:.3})));
  return{mesh:g,shape:new CANNON.Box(new CANNON.Vec3(s/2,s/2,s/2)),tagY:s/2+.75,size:s};
}
function buildTeddy(t,gold,col){
  const s=[.62,.86,1.15][t],fur=['#d6a46c','#a8703f','#7b4b2a'][t],g=new THREE.Group(),a=adder(g);
  const F=M(fur,{r:.95}),L=M(mix(fur,'#fff4e0',.45),{r:.95}),D=M('#1a1414',{r:.3}),B=gold?GM():M(col,{r:.5});
  a(SPH,F,0,-.12*s,0,.7*s,.72*s,.6*s);a(SPH,L,0,-.14*s,.2*s,.44*s,.46*s,.28*s);
  a(SPH,F,0,.38*s,.02*s,.54*s);a(SPH,L,0,.32*s,.25*s,.24*s,.18*s,.16*s);a(SPH,D,0,.35*s,.33*s,.08*s,.06*s,.05*s);
  [-1,1].forEach(k=>{a(SPH,D,k*.11*s,.46*s,.22*s,.065*s);a(SPH,F,k*.2*s,.6*s,0,.2*s,.2*s,.1*s);a(SPH,L,k*.2*s,.6*s,.03*s,.11*s,.11*s,.05*s);
    a(SPH,F,k*.37*s,-.06*s,.08*s,.2*s,.38*s,.2*s,0,0,k*.5);a(SPH,F,k*.19*s,-.44*s,.18*s,.25*s,.2*s,.32*s);a(SPH,L,k*.19*s,-.44*s,.33*s,.15*s,.13*s,.04*s);
    a(CONE,B,k*.08*s,.12*s,.27*s,.13*s,.14*s,.08*s,0,0,k*Math.PI/2)});
  a(SPH,B,0,.12*s,.28*s,.07*s);
  return fit(g,{upright:true});
}
function buildDuck(t,gold,col){
  const s=[.6,.85,1.15][t],g=new THREE.Group(),a=adder(g),B=gold?GM():M(mix(col,'#ffffff',.08),{r:.32}),O=M('#ff9f1c',{r:.4}),D=M('#111111',{r:.2});
  a(SPH,B,0,-.1*s,-.05*s,.95*s,.62*s,.82*s);a(CONE,B,0,.08*s,-.45*s,.22*s,.3*s,.18*s,-.9);a(SPH,B,0,.32*s,.15*s,.52*s);
  a(SPH,O,0,.27*s,.43*s,.26*s,.08*s,.22*s);a(SPH,O,0,.23*s,.41*s,.2*s,.05*s,.18*s);
  [-1,1].forEach(k=>{a(SPH,M('#ffffff',{r:.2}),k*.12*s,.4*s,.34*s,.1*s);a(SPH,D,k*.12*s,.41*s,.38*s,.055*s);a(SPH,B,k*.42*s,-.05*s,-.05*s,.14*s,.3*s,.48*s,0,0,k*.3)});
  return fit(g,{upright:true});
}
function buildAnimal(t,gold,col){
  const g=new THREE.Group(),a=adder(g),C=M(col,{r:.5}),D=M('#151515',{r:.3});
  if(gold||t===2){
    const s=gold?[.8,1,1.2][t]:1.2,G=gold?GM():M('#8f959c',{r:.85}),W=M('#f4efe2',{r:.4});
    a(SPH,G,0,0,0,.85*s,.62*s,.62*s);a(SPH,G,0,.22*s,.3*s,.5*s,.48*s,.44*s);
    [-1,1].forEach(k=>{a(SPH,G,k*.3*s,.26*s,.22*s,.4*s,.44*s,.07*s,0,k*.5,0);a(SPH,D,k*.12*s,.32*s,.5*s,.05*s);a(CONE,W,k*.1*s,.05*s,.5*s,.05*s,.2*s,.05*s,1.9);
      [-1,1].forEach(j=>a(CYLC,G,k*.24*s,-.33*s,j*.17*s,.18*s,.3*s,.18*s))});
    a(CYLC,G,0,-.02*s,.56*s,.13*s,.42*s,.13*s,.35);a(CYLC,G,0,-.2*s,.63*s,.1*s,.12*s,.1*s,.9);
    a(BOX,gold?M('#b8121f',{r:.6}):C,0,.3*s,-.08*s,.6*s,.05*s,.5*s);a(BOX,M(GOLD,{r:.3,m:.6}),0,.28*s,-.08*s,.64*s,.03*s,.54*s);
  }else if(t===0){
    const s=.72,G=M('#a7adb5',{r:.85}),P=M('#f2a7b5',{r:.6});
    a(SPH,G,0,-.05*s,0,.55*s,.62*s,.5*s);a(SPH,G,0,.36*s,.06*s,.4*s);a(SPH,P,0,.32*s,.27*s,.07*s);
    [-1,1].forEach(k=>{a(SPH,G,k*.2*s,.6*s,0,.26*s,.26*s,.05*s);a(SPH,P,k*.2*s,.6*s,.02*s,.16*s,.16*s,.03*s);a(SPH,D,k*.09*s,.42*s,.22*s,.06*s);a(SPH,G,k*.15*s,-.33*s,.18*s,.16*s,.1*s,.24*s)});
    a(CYLC,G,.15*s,-.22*s,-.3*s,.04*s,.55*s,.04*s,1.1,0,-.4);a(TOR,C,0,.14*s,.02*s,.21*s,.21*s,.5*s,Math.PI/2);
  }else{
    const O=M('#e39249',{r:.85}),W=M('#fbf3e6',{r:.85});
    a(SPH,O,0,-.05,0,.55,.7,.5);a(SPH,W,0,-.1,.17,.3,.45,.2);a(SPH,O,0,.42,.05,.44,.38,.38);a(SPH,W,0,.35,.2,.2,.13,.12);a(SPH,M('#e57373',{r:.5}),0,.39,.25,.045);
    [-1,1].forEach(k=>{a(CONE,O,k*.13,.63,.04,.14,.18,.1,0,0,-k*.25);a(SPH,M('#2e7d32',{r:.2}),k*.09,.46,.21,.06);a(SPH,W,k*.12,-.38,.19,.14,.1,.2)});
    a(CYLC,O,.32,-.25,-.05,.07,.55,.07,0,0,-.9);a(TOR,C,0,.2,.04,.22,.22,.45,Math.PI/2);a(SPH,M(GOLD,{r:.3,m:.7}),0,.17,.26,.07);
  }
  return fit(g,{upright:true});
}
function buildPresent(t,gold,col){
  const[w,h,d]=[[.62,.52,.62],[.86,.7,.86],[1.15,.9,1.1]][t],g=new THREE.Group(),a=adder(g);
  const W=gold?GM():M(col,{r:.45}),R=gold?M('#c0182b',{r:.35}):M('#f5f1e8',{r:.35,m:.1}),rb=.18*Math.min(w,d);
  a(rbox(w,h,d,.03),W);a(BOX,R,0,0,0,rb,h+.012,d+.012);a(BOX,R,0,0,0,w+.012,h+.012,rb);
  [-1,1].forEach(k=>a(TOR,R,k*.11*w,h/2+.09*w,0,.12*w,.1*w,.5*w,0,k*.6,0));
  a(SPH,R,0,h/2+.03,0,.09*w);
  return fit(g,{face:true});
}
function buildSnow(t,gold,col){
  const g=new THREE.Group(),a=adder(g),S=M('#f7fafd',{r:.9}),D=M('#1b1b1b',{r:.4}),O=M('#ff8a2a',{r:.5}),C=M(col,{r:.7});
  if(t===0&&!gold){a(SPH,M(mix('#ffffff',col,.2),{r:.9}),0,0,0,.68);a(TOR,C,0,0,0,.33,.33,.45,Math.PI/2);return{mesh:g,shape:new CANNON.Sphere(.34),tagY:1.05,size:.7,round:true}}
  const s=gold?[.8,.95,1.2][t]:[0,.9,1.25][t];
  a(SPH,S,0,0,0,.72*s);a(SPH,S,0,.5*s,0,.54*s);a(SPH,S,0,.88*s,0,.4*s);
  a(CONE,O,0,.88*s,.27*s,.06*s,.22*s,.06*s,Math.PI/2);
  [-1,1].forEach(k=>{a(SPH,D,k*.07*s,.95*s,.17*s,.045*s);a(CYLC,M('#6b4226',{r:.8}),k*.42*s,.64*s,0,.03*s,.5*s,.03*s,0,0,-k*1.0)});
  [0,1,2].forEach(i=>a(SPH,D,0,(.38+i*.11)*s,.255*s,.045*s));
  a(TOR,C,0,.7*s,0,.2*s,.2*s,.6*s,Math.PI/2);a(BOX,C,.1*s,.6*s,.17*s,.07*s,.2*s,.03*s);
  if(t===2||gold){const Hm=gold?GM():M('#1d1d22',{r:.4});a(CYLC,Hm,0,1.07*s,0,.42*s,.04*s,.42*s);a(CYLC,Hm,0,1.21*s,0,.28*s,.26*s,.28*s);a(CYLC,gold?M('#c0182b',{r:.5}):C,0,1.12*s,0,.29*s,.06*s,.29*s)}
  else{a(SPH,C,0,1.03*s,0,.36*s,.22*s,.36*s);a(SPH,M('#ffffff',{r:.9}),0,1.15*s,0,.12*s)}
  return fit(g,{upright:true});
}
function buildBauble(t,gold,col){
  const r=[.3,.44,.6][t],g=new THREE.Group(),a=adder(g),Gc=M('#d9b44a',{r:.25,m:.85});
  a(SPH,gold?SHINY():M(col,{r:.12,m:.45}),0,0,0,2*r);a(TOR,M('#ffffff',{r:.3,m:.3}),0,0,0,r,r,r*.5,Math.PI/2);
  a(CYLC,Gc,0,r*.98,0,r*.36,r*.2,r*.36);a(TOR,Gc,0,r*1.18,0,r*.12,r*.12,r*.5);
  return{mesh:g,shape:new CANNON.Sphere(r),tagY:r+.9,size:2*r,round:true};
}
function melonMat(){if(texCache.melon)return texCache.melon;const[c,x]=cv(256,32);x.fillStyle='#86c25e';x.fillRect(0,0,256,32);x.fillStyle='#2f6b2f';for(let i=0;i<16;i++){x.beginPath();const b=i*16;x.moveTo(b,0);for(let y=0;y<=32;y+=4)x.lineTo(b+4+Math.sin(y+i)*2,y);for(let y=32;y>=0;y-=4)x.lineTo(b+11+Math.cos(y+i)*2,y);x.fill()}return texCache.melon=new THREE.MeshStandardMaterial({map:tex(c),roughness:.4})}
function buildFruit(t,gold,col){
  const g=new THREE.Group(),a=adder(g),C=M(col,{r:.5}),St=M('#5b3a1e',{r:.8}),Lf=M('#3f8f3a',{r:.6});
  const sticker=(x,y,z,s)=>a(CYLC,C,x,y,z,s,.02,s,Math.PI/2);
  if(gold){const s=[.75,.9,1.1][t],G=GM();a(SPH,G,0,0,0,.62*s,.85*s,.62*s);
    for(let i=0;i<7;i++){const an=i/7*Math.PI*2;a(CONE,i%2?M('#4c9a3a',{r:.5}):G,Math.cos(an)*.08*s,.52*s,Math.sin(an)*.08*s,.12*s,.42*s,.08*s,Math.sin(an)*.35,0,-Math.cos(an)*.35)}
    return fit(g,{upright:true})}
  if(t===0){const R=M('#9e1030',{r:.25});[-1,1].forEach(k=>{a(SPH,R,k*.15,0,0,.36);a(CYLC,M('#4e7a2a',{r:.7}),k*.08,.25,0,.025,.45,.025,0,0,k*.35)});a(SPH,Lf,.08,.48,0,.18,.04,.1,0,0,.4);a(BOX,C,0,.46,0,.13,.08,.08);return fit(g,{face:true})}
  if(t===1){const r=.45;a(SPH,M('#86c440',{r:.35}),0,0,0,2*r,1.8*r,2*r);a(CYLC,St,0,r*.95,0,.05,.22,.05,0,0,.2);a(SPH,Lf,.1,r*1.05,0,.22,.04,.11,0,0,-.4);sticker(0,.05,r*.97,.26);sticker(0,.05,-r*.97,.26);return{mesh:g,shape:new CANNON.Sphere(r*.95),tagY:r+.8,size:2*r,round:true}}
  a(SPH,melonMat(),0,0,0,.9,1.5,.9,0,0,Math.PI/2);sticker(0,.1,.44,.32);sticker(0,.1,-.44,.32);
  return fit(g,{face:true});
}
function buildCake(t,gold,col){
  const g=new THREE.Group(),a=adder(g),C=gold?GM():M(col,{r:.5}),Cr=M('#fbf4ea',{r:.6}),Sp=M('#e9c68f',{r:.85}),Ch=M('#c2122f',{r:.25});
  if(t===0&&!gold){a(CUP,C,0,0,0,.6,.42,.6);a(SPH,Cr,0,.3,0,.62,.34,.62);a(SPH,Cr,0,.45,0,.42,.26,.42);a(SPH,Ch,0,.6,0,.16);return fit(g,{upright:true})}
  if(t===1&&!gold){a(WEDGE,Sp,0,0,0,1.1,.22,1);a(WEDGE,C,0,.22,0,1.1,.06,1);a(WEDGE,Sp,0,.28,0,1.1,.22,1);a(WEDGE,Cr,0,.5,0,1.12,.07,1.02);a(SPH,Ch,.25,.62,0,.14);return fit(g,{face:true})}
  const s=gold?[.75,.9,1.05][t]:1.05,Tr=gold?GM():Cr;
  [[.62,0],[.46,.34],[.32,.62]].forEach(([r,y])=>{a(CYLC,Tr,0,y*s+.15*s,0,2*r*s,.32*s,2*r*s);a(TOR,gold?M('#ffffff',{r:.3}):C,0,y*s,0,r*s,r*s,.5*s,Math.PI/2)});
  if(gold){a(CYLC,M('#cccccc',{r:.3,m:.8}),0,.98*s,0,.02*s,.4*s,.02*s);const sp=glow(.7*s);sp.position.set(0,1.2*s,0);g.add(sp)}
  else a(SPH,C,0,.86*s,0,.18*s);
  return fit(g,{upright:true});
}
function buildLuggage(t,gold,col){
  const g=new THREE.Group(),a=adder(g),C=M(col,{r:.5}),Dk=M(mix(col,'#000000',.35),{r:.6}),Bl=M('#222222',{r:.5}),St=M('#c9ced6',{r:.3,m:.8});
  if(t===0&&!gold){a(rbox(.6,.75,.36,.12),C);a(rbox(.42,.32,.12,.05),Dk,0,-.12,.2);a(TOR,Bl,0,.4,0,.08,.08,.3);[-1,1].forEach(k=>a(BOX,Bl,k*.17,0,-.19,.06,.7,.03));return fit(g,{upright:true})}
  if(t===1&&!gold){a(rbox(.78,1,.38,.08),C);[-.2,0,.2].forEach(x=>a(BOX,Dk,x,0,.19,.05,.9,.02));a(TOR,Bl,0,.52,0,.12,.08,.4);
    [-1,1].forEach(k=>{a(CYLC,Bl,k*.3,-.52,.1,.09,.06,.09,0,0,Math.PI/2);a(BOX,St,k*.36,.46,.17,.06,.06,.06)});a(BOX,M('#f2e6c8',{r:.7}),.3,.3,.2,.12,.18,.02);return fit(g,{upright:true})}
  const s=gold?[.75,.9,1.05][t]:1.05,body=gold?M('#3a2416',{r:.7}):C,Tm=gold?GM():M('#7a4a2b',{r:.7}),Cn=gold?GM():St;
  a(rbox(1.25*s,.7*s,.72*s,.05*s),body);[-.32,.32].forEach(x=>a(BOX,Tm,x*s,0,0,.1*s,.72*s,.74*s));
  [-1,1].forEach(i=>[-1,1].forEach(j=>a(BOX,Cn,i*.6*s,j*.33*s,.35*s,.1*s,.1*s,.04*s)));a(BOX,Cn,0,.12*s,.37*s,.14*s,.16*s,.03*s);
  return fit(g,{face:true});
}
function buildGym(t,gold,col){
  const g=new THREE.Group(),a=adder(g),C=gold?GM():M(col,{r:.45,m:.15}),S=M('#c9ced6',{r:.25,m:.9}),Bk=M('#1c1c1f',{r:.5}),Z=Math.PI/2;
  if(t===0&&!gold){a(CYLC,S,0,0,0,.08,.9,.08,0,0,Z);[-1,1].forEach(k=>{a(CYLC,C,k*.3,0,0,.42,.1,.42,0,0,Z);a(CYLC,C,k*.38,0,0,.34,.06,.34,0,0,Z)});return fit(g,{face:true})}
  if(t===1&&!gold){a(SPH,C,0,0,0,.78,.72,.78);a(CYLC,C,0,-.33,0,.42,.06,.42);a(TOR,Bk,0,.45,0,.22,.2,.4);return fit(g,{upright:true})}
  const s=gold?[.75,.88,1][t]:1;
  a(CYLC,S,0,0,0,.08*s,1.9*s,.08*s,0,0,Z);
  [-1,1].forEach(k=>{a(CYLC,C,k*.58*s,0,0,.95*s,.14*s,.95*s,0,0,Z);a(CYLC,C,k*.74*s,0,0,.75*s,.12*s,.75*s,0,0,Z);a(CYLC,Bk,k*.86*s,0,0,.18*s,.08*s,.18*s,0,0,Z)});
  return fit(g,{face:true});
}
function buildTreasure(t,gold,col){
  const g=new THREE.Group(),a=adder(g),C=M(col,{r:.55}),W=M('#7a4a2b',{r:.8}),Gd=GM(),Z=Math.PI/2;
  if(gold){const s=[.7,.85,1][t];a(GBAR,SHINY(),0,0,0,1.15*s,.32*s,.55*s);return fit(g,{face:true})}
  if(t===0){a(SPH,C,0,0,0,.62,.56,.62);a(CYLC,C,0,.33,0,.24,.18,.24);a(TOR,Gd,0,.28,0,.14,.14,.4,Z);a(SPH,C,0,.45,0,.26,.12,.26);
    [[-.28,-.27,.22],[.25,-.28,.25],[0,-.29,.33]].forEach(([x,y,z])=>a(CYLC,Gd,x,y,z,.16,.03,.16));return fit(g,{upright:true})}
  const s=t===1?.85:1.15;
  a(BOX,W,0,0,0,1*s,.5*s,.62*s);a(LID,W,0,.25*s,0,.62*s,1*s,.62*s,0,0,Z);
  [-.33,0,.33].forEach(x=>{a(BOX,C,x*s,0,0,.08*s,.52*s,.64*s);a(LID,C,x*s,.25*s,0,.65*s,.08*s,.65*s,0,0,Z)});
  a(BOX,Gd,0,.2*s,.32*s,.14*s,.18*s,.04*s);
  return fit(g,{face:true});
}
function buildGem(t,gold,col){
  const g=new THREE.Group(),a=adder(g),Gm=M(col,{r:.08,m:.25,e:col,ei:.2,flat:true});
  if(gold){const m=a(rockGeo([.32,.4,.5][t],rand(0,20)),M(GOLD,{r:.3,m:.85,e:'#6b4300',ei:.3,flat:true}));m.userData.own=true;return fit(g,{shrink:.85})}
  if(t===0){a(OCT,Gm,0,0,0,.6,.78,.6);return fit(g,{shrink:.8})}
  if(t===1){a(DOD,Gm,0,0,0,.95);return fit(g,{shrink:.85})}
  a(rockGeo(.5,3),M('#4a4352',{r:.9,flat:true}),0,-.15,0,1.2,.6,1).userData.own=true;
  [[0,.35,0,.5,1.3,0,0],[-.3,.22,.1,.35,.9,0,.5],[.3,.2,-.05,.38,.95,0,-.45],[.05,.18,.3,.3,.75,.5,0]].forEach(([x,y,z,w,h,rx,rz])=>a(OCT,Gm,x,y,z,w,h,w,rx,0,rz));
  return fit(g,{face:true,shrink:.85});
}
function ballMat(kind,col,gold){const k='ball'+kind+col+gold;if(texCache[k])return texCache[k];const[c,x]=cv(512,256);
  if(kind==='foot'){x.fillStyle=gold?'#fff3c4':'#ffffff';x.fillRect(0,0,512,256);x.fillStyle=gold?'#d9a100':col;
    for(let r=0;r<5;r++)for(let i=0;i<9;i++){const cx=i*64+(r%2)*32,cy=8+r*60;x.beginPath();for(let j=0;j<5;j++){const an=-Math.PI/2+j*Math.PI*2/5;x[j?'lineTo':'moveTo'](cx+Math.cos(an)*20,cy+Math.sin(an)*20)}x.fill()}}
  else{x.fillStyle=col;x.fillRect(0,0,512,256);for(let i=0;i<50;i++){x.strokeStyle=Math.random()<.5?'rgba(255,255,255,.14)':'rgba(0,0,0,.16)';x.lineWidth=rand(4,16);x.beginPath();x.moveTo(rand(0,512),rand(0,256));x.bezierCurveTo(rand(0,512),rand(0,256),rand(0,512),rand(0,256),rand(0,512),rand(0,256));x.stroke()}}
  const m=new THREE.MeshStandardMaterial({map:tex(c),roughness:kind==='foot'?.45:.12,metalness:gold?.6:kind==='foot'?0:.2});if(gold){m.emissive=new THREE.Color('#5a3800');m.emissiveIntensity=.25}return texCache[k]=m}
function buildBall(t,gold,col){
  const g=new THREE.Group(),a=adder(g);let r;
  if(gold||t===1){r=gold?[.32,.46,.58][t]:.46;a(SPH,ballMat('foot',col,gold),0,0,0,2*r)}
  else if(t===0){r=.25;a(SPH,M(mix(col,'#ffffff',.12),{r:.35}),0,0,0,2*r)}
  else{r=.62;a(SPH,ballMat('bowl',col,false),0,0,0,2*r);const H=M('#0d0d0d',{r:.6});[[-.16,.5],[.16,.5],[0,.28]].forEach(([x,y])=>{const v=new THREE.Vector3(x,y,.8).normalize().multiplyScalar(r*.97);a(SPH,H,v.x,v.y,v.z,.15,.15,.15)})}
  return{mesh:g,shape:new CANNON.Sphere(r),tagY:r+.8,size:2*r,round:true};
}
function buildCog(t,gold,col){
  const R=gold?[.42,.52,.66][t]:[.38,.52,.7][t],n=[10,14,18][t],g=new THREE.Group(),inner=new THREE.Group();g.add(inner);
  inner.add(new THREE.Mesh(gearGeo(n,R,.24),gold?SHINY():M(col,{r:.35,m:.55})));
  const hub=new THREE.Mesh(CYLC,M('#c9ced6',{r:.25,m:.9}));hub.scale.set(R*.42,.34,R*.42);hub.rotation.x=Math.PI/2;inner.add(hub);
  const f=fit(g,{upright:true,shrink:1});f.spin=inner;f.spinRate=(gold?.9:.45)/R*(Math.random()<.5?-1:1);return f;
}

/* ---------- extra scenery ---------- */
function snowfall(g,N=1100,col='#ffffff'){const pos=new Float32Array(N*3);for(let i=0;i<N;i++){pos[i*3]=rand(-45,45);pos[i*3+1]=rand(0,32);pos[i*3+2]=rand(-45,18)}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));
  g.add(new THREE.Points(pg,new THREE.PointsMaterial({color:col,size:.28,map:dotTex,transparent:true,depthWrite:false})));
  let tt=0;return dt=>{tt+=dt;for(let i=0;i<N;i++){let y=pos[i*3+1]-dt*(1.3+(i%5)*.2);if(y<0)y+=32;pos[i*3+1]=y;pos[i*3]+=Math.sin(tt+i)*dt*.3}pg.attributes.position.needsUpdate=true}}
function pines(g,list){const tr=new THREE.MeshStandardMaterial({color:'#2f5d46',roughness:.8,flatShading:true}),sn=new THREE.MeshStandardMaterial({color:'#f4f8fc',roughness:.9,flatShading:true}),cg=new THREE.ConeGeometry(1,1,7),tk=new THREE.MeshStandardMaterial({color:'#5a3d2b',roughness:.9});
  list.forEach(([x,z,s])=>{[0,1,2].forEach(i=>{const r=(2.2-i*.6)*s,h=(2.6-i*.5)*s,y=(1.4+i*1.5)*s;const m=new THREE.Mesh(cg,tr);m.position.set(x,y,z);m.scale.set(r,h,r);g.add(m);const c=new THREE.Mesh(cg,sn);c.position.set(x,y+h*.3,z);c.scale.set(r*.6,h*.42,r*.6);g.add(c)});
    const t=new THREE.Mesh(new THREE.CylinderGeometry(.25*s,.3*s,1.2*s,8),tk);t.position.set(x,.6*s,z);g.add(t)})}
function decorIce(withPines){
  const g=new THREE.Group(),ig=new THREE.IcosahedronGeometry(1,0),im=new THREE.MeshStandardMaterial({color:'#e9f6ff',roughness:.3,flatShading:true}),im2=new THREE.MeshStandardMaterial({color:'#bfe3f7',roughness:.3,flatShading:true});
  [[-62,-85,20,17],[-22,-100,26,24],[30,-90,22,15],[72,-78,17,13],[0,-120,30,20]].forEach(([x,z,s,h],i)=>{const m=new THREE.Mesh(ig,i%2?im2:im);m.position.set(x,0,z);m.scale.set(s,h,s*.8);m.rotation.y=i;g.add(m)});
  if(withPines)pines(g,[[-14,-9,1],[-18,-14,1.3],[-11,-18,1.1],[15,-10,1.2],[19,-15,1],[12,-19,1.4],[-26,-22,1.6],[27,-24,1.5]]);
  else [[-13,-6,1.6],[-16,-2,1],[14,-7,2],[17,-2.5,1.2],[-11,-13,2.4],[12,-14,2.8],[-19,-9,1.8],[20,-11,2]].forEach(([x,z,s],i)=>{const m=new THREE.Mesh(ig,i%2?im:im2);m.position.set(x,s*.3,z);m.scale.set(s,s*.75,s);m.rotation.set(i,i*2,0);g.add(m)});
  g.userData.update=snowfall(g);
  return finish(g);
}
function decorStudio(o){
  const g=new THREE.Group(),R=34;
  const wall=new THREE.Mesh(new THREE.CylinderGeometry(R,R,30,64,1,true,Math.PI-1.15,2.3),new THREE.MeshBasicMaterial({color:o.wall,side:THREE.DoubleSide}));wall.position.set(0,15,8);g.add(wall);
  for(let i=-9;i<=9;i++){if(!i)continue;const th=Math.PI+i*.115,col=o.strip||(i<0?RED:BLUE);const s=new THREE.Mesh(new THREE.BoxGeometry(.3,22,.2),new THREE.MeshBasicMaterial({color:mix(col,'#ffffff',.15)}));s.position.set(Math.sin(th)*(R-.4),13,Math.cos(th)*(R-.4)+8);s.rotation.y=th;g.add(s)}
  const ringM=new THREE.MeshBasicMaterial({color:o.ring||'#ffffff'});[9,9.5].forEach((r,i)=>{const t=new THREE.Mesh(new THREE.TorusGeometry(r,i?.03:.06,6,120),ringM);t.rotation.x=Math.PI/2;t.position.y=.03;g.add(t)});
  const beamM=new THREE.MeshBasicMaterial({color:'#fff6e0',transparent:true,opacity:.07,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
  [-1,1].forEach(k=>{const c=new THREE.Mesh(new THREE.ConeGeometry(4.5,24,40,1,true),beamM);c.position.set(k*8,12,-3);c.rotation.z=-k*.28;g.add(c);
    const l=new THREE.Mesh(new THREE.CylinderGeometry(.5,.7,1,20),new THREE.MeshStandardMaterial({color:'#222222',roughness:.4,metalness:.6}));l.position.set(k*11.3,23.6,-3);g.add(l)});
  if(o.board){const[c,x]=cv(1024,512);x.fillStyle='#0b0d10';x.fillRect(0,0,1024,512);x.fillStyle='#ffcc33';x.font='600 56px Fredoka, sans-serif';x.fillText('DEPARTURES',44,84);x.font='500 42px Fredoka, sans-serif';
    [['DUBLIN','10:15','BOARDING'],['LISBON','10:40','ON TIME'],['SÃO PAULO','11:05','DELAYED'],['PARIS','11:30','GATE 12'],['BOGOTÁ','12:10','ON TIME'],['HELSINKI','12:45','ON TIME']].forEach((r,i)=>{const y=168+i*58;x.fillStyle='#f2f2f2';x.fillText(r[0],44,y);x.fillText(r[1],520,y);x.fillStyle=r[2]==='DELAYED'?'#ff6b6b':'#7dd87d';x.fillText(r[2],720,y)});
    const b=new THREE.Mesh(new THREE.PlaneGeometry(14,7),new THREE.MeshBasicMaterial({map:tex(c)}));b.position.set(0,7.6,-24);g.add(b)}
  if(o.mirror){const mm=new THREE.MeshStandardMaterial({color:'#9fb3c4',roughness:.05,metalness:.9});[-1,1].forEach(k=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(14,8),mm);m.position.set(k*13,6,-24);g.add(m)});
}
  return g;
}
function decorFestive(){
  const g=new THREE.Group(),tm=new THREE.MeshStandardMaterial({color:'#1f5a3a',roughness:.8,flatShading:true}),cg=new THREE.ConeGeometry(1,1,9),lights=[];
  const tree=(x,z,s)=>{for(let i=0;i<5;i++){const r=(4-i*.7)*s,h=(4-i*.5)*s,y=(2.4+i*2.2)*s;const m=new THREE.Mesh(cg,tm);m.position.set(x,y,z);m.scale.set(r,h,r);g.add(m)}
    const st=new THREE.Mesh(STAR,new THREE.MeshStandardMaterial({color:GOLD,emissive:new THREE.Color('#ffb300'),emissiveIntensity:.9,roughness:.3,metalness:.5}));st.position.set(x,(2.4+4*2.2)*s+1.6*s,z);st.scale.setScalar(2.2*s);g.add(st);
    const bc=['#d62839','#ffc43d','#f1f1f1','#2f7ff0'];for(let i=0;i<34;i++){const f=Math.random(),y=(1+f*9.5)*s,rr2=(4.1*(1-f*.85))*s*.9,an=rand(0,Math.PI*2);const b=new THREE.Mesh(SPH,new THREE.MeshStandardMaterial({color:bc[i%4],roughness:.15,metalness:.5,emissive:new THREE.Color(bc[i%4]),emissiveIntensity:.25}));b.scale.setScalar(.45*s);b.position.set(x+Math.cos(an)*rr2,y+1.4*s,z+Math.sin(an)*rr2);g.add(b)}
    for(let i=0;i<160;i++){const f=i/160,an=f*Math.PI*14,rr2=(4.3*(1-f*.85))*s;lights.push(x+Math.cos(an)*rr2,(1.5+f*10.5)*s,z+Math.sin(an)*rr2)}};
  tree(-14,-11,1);tree(15,-14,.75);
  const lg=new THREE.BufferGeometry();lg.setAttribute('position',new THREE.BufferAttribute(new Float32Array(lights),3));
  const lm=new THREE.PointsMaterial({color:'#ffd27a',size:.5,map:dotTex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});g.add(new THREE.Points(lg,lm));
  const hm=new THREE.MeshStandardMaterial({color:'#3b3f55',roughness:.9}),rf=new THREE.MeshStandardMaterial({color:'#f2f5fa',roughness:.9}),wm=new THREE.MeshBasicMaterial({color:'#ffcf6b'});
  [[-38,-48],[-20,-55],[6,-52],[28,-50],[46,-56]].forEach(([x,z],i)=>{const w=rand(7,10),h=rand(5,7);const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,6),hm);b.position.set(x,h/2,z);g.add(b);const r=new THREE.Mesh(new THREE.CylinderGeometry(.01,w*.62,3,4),rf);r.rotation.y=Math.PI/4;r.position.set(x,h+1.5,z);r.scale.z=.7;g.add(r);
    for(let j=0;j<3;j++){const wn=new THREE.Mesh(new THREE.PlaneGeometry(1.2,1.4),wm);wn.position.set(x-w/2+1.6+j*(w-3.2)/2,h*.55,z+3.01);g.add(wn)}});
  const pc=['#d62839','#2f7ff0','#ffc43d','#f1f1f1'];[[-11,-7,1],[-12.5,-6,.8],[-16.5,-7.2,1.1],[13,-10,.9],[17,-10.5,.8]].forEach(([x,z,s],i)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(s,s*.8,s),new THREE.MeshStandardMaterial({color:pc[i%4],roughness:.5}));b.position.set(x,s*.4,z);b.rotation.y=i;g.add(b)});
  const snow=snowfall(g,900);let tt=0;
  g.userData.update=dt=>{snow(dt);tt+=dt;lm.size=.45+.12*Math.sin(tt*3)};
  return finish(g);
}
function decorLand(v){
  const g=new THREE.Group(),ig=new THREE.IcosahedronGeometry(1,1),ic=new THREE.IcosahedronGeometry(1,0);
  const cfg={meadow:{hill:['#78a957','#6a9c4c','#86b565'],crown:['#4f8a3c','#5e9a45','#3f7a34']},orchard:{hill:['#86b55c','#78a957','#93bf68'],crown:['#4f8a3c','#5b9443'],fruit:'#d0312d'},savanna:{hill:['#c79c55','#b98d4a','#d3ab66'],crown:['#6b7d3a','#7a8a40']}}[v];
  [[-55,-80,40,12],[10,-95,55,16],[65,-78,38,11],[-15,-65,28,7]].forEach(([x,z,r,h],i)=>{const m=new THREE.Mesh(ig,new THREE.MeshStandardMaterial({color:cfg.hill[i%3],roughness:1,flatShading:true}));m.position.set(x,-2,z);m.scale.set(r,h,r*.6);g.add(m)});
  const tk=new THREE.MeshStandardMaterial({color:'#6b4a2f',roughness:.9}),fm=cfg.fruit&&new THREE.MeshStandardMaterial({color:cfg.fruit,roughness:.4});
  [[-13,-8],[-17,-13],[-23,-6],[14,-9],[18,-15],[24,-7],[-9,-20],[9,-22],[-32,-18],[33,-20],[-45,-30],[44,-32]].forEach(([x,z],i)=>{
    const s=rand(.85,1.25),cm=new THREE.MeshStandardMaterial({color:cfg.crown[i%cfg.crown.length],roughness:.85,flatShading:true});
    const t=new THREE.Mesh(new THREE.CylinderGeometry(.25*s,.35*s,(v==='savanna'?4:2.6)*s,7),tk);t.position.set(x,(v==='savanna'?2:1.3)*s,z);g.add(t);
    if(v==='savanna'){const c=new THREE.Mesh(ig,cm);c.position.set(x,4.2*s,z);c.scale.set(3.6*s,.7*s,3*s);g.add(c)}
    else{const c=new THREE.Mesh(ic,cm);c.position.set(x,3.6*s,z);c.scale.setScalar(2.2*s);g.add(c);const c2=new THREE.Mesh(ic,cm);c2.position.set(x+.9*s,4.6*s,z-.3*s);c2.scale.setScalar(1.4*s);g.add(c2);
      if(fm)for(let j=0;j<9;j++){const an=rand(0,Math.PI*2),el=rand(-.3,.8);const f=new THREE.Mesh(SPH,fm);f.scale.setScalar(.38*s);f.position.set(x+Math.cos(an)*Math.cos(el)*2.1*s,3.6*s+Math.sin(el)*2.1*s,z+Math.sin(an)*Math.cos(el)*2.1*s);g.add(f)}}});
  if(v==='savanna'){const sn=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:'#ffb36b',blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:false}));sn.position.set(35,12,-150);sn.scale.set(60,60,1);g.add(sn)}
  return finish(g);
}
function decorPool(){
  const g=new THREE.Group();
  const tt=(()=>{const[c,x]=cv(128,128);x.fillStyle='#f4f6f8';x.fillRect(0,0,128,128);x.strokeStyle='#c9d3db';x.lineWidth=3;for(let i=0;i<=128;i+=32){x.beginPath();x.moveTo(i,0);x.lineTo(i,128);x.stroke();x.beginPath();x.moveTo(0,i);x.lineTo(128,i);x.stroke()}const t=tex(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(10,5);return t})();
  const deck=new THREE.Mesh(new THREE.BoxGeometry(34,.6,17),new THREE.MeshStandardMaterial({map:tt,roughness:.5}));deck.position.set(0,-.29,-1);g.add(deck);
  const edge=new THREE.Mesh(new THREE.BoxGeometry(34.4,.14,17.4),new THREE.MeshStandardMaterial({color:'#dfe6ec',roughness:.6}));edge.position.set(0,.02,-1);g.add(edge);
  const ball=new THREE.SphereGeometry(.22,12,8),rows=[-14,-19,-24,-29,-34],per=120,inst=new THREE.InstancedMesh(ball,new THREE.MeshStandardMaterial({roughness:.4}),rows.length*per),dm=new THREE.Object3D(),cc=new THREE.Color();
  rows.forEach((z,r)=>{for(let i=0;i<per;i++){const k=r*per+i;dm.position.set(-60+i,.05,z);dm.updateMatrix();inst.setMatrixAt(k,dm.matrix);inst.setColorAt(k,cc.set(i%6<3?(r%2?'#2f7ff0':'#e8384f'):'#ffffff'))}});
  g.add(inst);
  [[-14,-6],[15,-7]].forEach(([x,z],i)=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,6,8),new THREE.MeshStandardMaterial({color:'#dddddd',metalness:.6,roughness:.3}));p.position.set(x,3,z);g.add(p);
    const um=new THREE.Mesh(new THREE.ConeGeometry(3.4,1.3,10,1,true),new THREE.MeshStandardMaterial({color:i?'#2f7ff0':'#e8384f',roughness:.6,side:THREE.DoubleSide}));um.position.set(x,6,z);g.add(um);
    const l=new THREE.Mesh(new THREE.BoxGeometry(1.3,.3,3.6),new THREE.MeshStandardMaterial({color:'#ffffff',roughness:.5}));l.position.set(x+(i?-2.5:2.5),.25,z+1);l.rotation.y=i?.3:-.3;g.add(l)});
  const out=finish(g);inst.castShadow=false;return out;
}
function decorIsland(){
  const g=new THREE.Group();
  const sand=new THREE.Mesh(new THREE.CircleGeometry(26,64),new THREE.MeshStandardMaterial({color:'#ecd7a6',roughness:1}));sand.rotation.x=-Math.PI/2;sand.position.y=.02;g.add(sand);
  const sh=new THREE.Mesh(new THREE.CircleGeometry(31,64),new THREE.MeshStandardMaterial({color:'#5fd0d6',roughness:.2,transparent:true,opacity:.85}));sh.rotation.x=-Math.PI/2;sh.position.y=.01;g.add(sh);
  const tm=new THREE.MeshStandardMaterial({color:'#8a6a45',roughness:.9,flatShading:true}),lm=new THREE.MeshStandardMaterial({color:'#2f8a3e',roughness:.7,flatShading:true,side:THREE.DoubleSide}),nm=new THREE.MeshStandardMaterial({color:'#5a3b22',roughness:.8});
  const palm=(x,z,s,lean)=>{let px=x,py=0;for(let i=0;i<7;i++){const seg=new THREE.Mesh(new THREE.CylinderGeometry(.28*s*(1-i*.07),.34*s*(1-i*.07),1.3*s,7),tm);px+=Math.sin(lean)*1.1*s*(i/6);py+=1.25*s;seg.position.set(px,py-.6*s,z);seg.rotation.z=-lean*(i/6);g.add(seg)}
    for(let i=0;i<8;i++){const pv=new THREE.Group();pv.position.set(px,py,z);pv.rotation.set(.45,i*Math.PI/4,0,'YXZ');const lf=new THREE.Mesh(SPH,lm);lf.scale.set(.7*s,.06*s,3.4*s);lf.position.z=1.6*s;pv.add(lf);g.add(pv)}
    for(let i=0;i<3;i++){const c=new THREE.Mesh(SPH,nm);c.scale.setScalar(.42*s);c.position.set(px+Math.cos(i*2)*.35*s,py-.35*s,z+Math.sin(i*2)*.35*s);g.add(c)}};
  [[-15,-8,1,.25],[-19,-15,1.2,-.2],[16,-9,1.1,-.3],[21,-17,1.3,.2],[-27,-5,1,.3],[27,-6,1,-.2]].forEach(p=>palm(...p));
  const rk=new THREE.MeshStandardMaterial({color:'#8d8579',roughness:.9,flatShading:true}),ig=new THREE.IcosahedronGeometry(1,0);[[-10,-14,1.4],[11,-15,1.8],[-22,-12,1],[23,-11,1.2]].forEach(([x,z,s])=>{const m=new THREE.Mesh(ig,rk);m.position.set(x,s*.3,z);m.scale.set(s,s*.7,s);g.add(m)});
  const im=new THREE.MeshStandardMaterial({color:'#3f8a4a',roughness:1,flatShading:true}),ig2=new THREE.IcosahedronGeometry(1,1);[[-70,-140,22,7],[60,-150,30,9],[0,-175,18,5]].forEach(([x,z,r,h])=>{const m=new THREE.Mesh(ig2,im);m.position.set(x,-1,z);m.scale.set(r,h,r*.6);g.add(m)});
  return finish(g);
}
function decorCave(){
  const g=new THREE.Group(),rg=new THREE.IcosahedronGeometry(1,1),rm=new THREE.MeshStandardMaterial({color:'#3a3344',roughness:.95,flatShading:true});
  for(let i=0;i<22;i++){const a=Math.PI*(.05+i/21*.9),r=rand(26,34),m=new THREE.Mesh(rg,rm);m.position.set(-Math.cos(a)*r,rand(2,10),-Math.sin(a)*r+4);m.scale.set(rand(5,9),rand(8,16),rand(5,8));m.rotation.set(rand(0,3),rand(0,3),0);g.add(m)}
  const og=new THREE.OctahedronGeometry(.5,0),cols=['#38e1d0','#9b6bff','#ff5fa2'];
  [[-14,-8],[-18,-14],[15,-9],[19,-14],[-9,-16],[10,-18],[-24,-4],[25,-5],[-4,-21],[5,-20]].forEach(([x,z],i)=>{const c=cols[i%3],mm=new THREE.MeshStandardMaterial({color:c,emissive:new THREE.Color(c),emissiveIntensity:.85,roughness:.1,flatShading:true});
    for(let j=0;j<5;j++){const m=new THREE.Mesh(og,mm),h=rand(1.5,4);m.scale.set(h*.35,h,h*.35);m.position.set(x+rand(-1,1),h*.4,z+rand(-1,1));m.rotation.set(rand(-.4,.4),0,rand(-.4,.4));g.add(m)}});
  const N=400,pos=new Float32Array(N*3);for(let i=0;i<N;i++){pos[i*3]=rand(-30,30);pos[i*3+1]=rand(0,18);pos[i*3+2]=rand(-28,10)}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));const pts=new THREE.Points(pg,new THREE.PointsMaterial({color:'#b9a8ff',size:.14,map:dotTex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));g.add(pts);
  g.userData.update=dt=>{pts.rotation.y+=dt*.01};
  return finish(g);
}
function decorWorkshop(){
  const g=new THREE.Group();
  const bt=(()=>{const[c,x]=cv(256,128);x.fillStyle='#5a3a2c';x.fillRect(0,0,256,128);for(let r=0;r<8;r++)for(let i=0;i<9;i++){x.fillStyle=`hsl(${12+rand(-4,4)},${35+rand(-8,8)}%,${30+rand(-5,5)}%)`;x.fillRect(i*32-(r%2)*16+1,r*16+1,30,14)}const t=tex(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(10,3);return t})();
  const wall=new THREE.Mesh(new THREE.PlaneGeometry(110,34),new THREE.MeshStandardMaterial({map:bt,roughness:.95}));wall.position.set(0,17,-20);g.add(wall);
  const gm=new THREE.MeshStandardMaterial({color:'#3c4148',roughness:.4,metalness:.7}),cogs=[];
  [[20,6,-17,11,.12],[14,4.2,-8.6,16.3,-.17],[16,5,16,9,.15],[10,3,9.4,14.5,-.25]].forEach(([n,R,x,y,sp])=>{const m=new THREE.Mesh(new THREE.ExtrudeGeometry((()=>{const s=new THREE.Shape(),ri=R*.86,st=n*4;for(let i=0;i<st;i++){const a0=i/st*Math.PI*2,rad=(i%4===1||i%4===2)?R:ri;i?s.lineTo(Math.cos(a0)*rad,Math.sin(a0)*rad):s.moveTo(Math.cos(a0)*rad,Math.sin(a0)*rad)}s.closePath();const h=new THREE.Path();h.absarc(0,0,R*.25,0,Math.PI*2,true);s.holes.push(h);return s})(),{depth:.8,bevelEnabled:false}),gm);m.position.set(x,y,-19.5);g.add(m);cogs.push([m,sp])});
  const cu=new THREE.MeshStandardMaterial({color:'#b87333',roughness:.35,metalness:.8});[[23,.5],[25.5,.4]].forEach(([y,r])=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(r,r,110,14),cu);p.rotation.z=Math.PI/2;p.position.set(0,y,-19.3);g.add(p)});
  [-30,30].forEach(x=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(.45,.45,26,14),cu);p.position.set(x,13,-19.3);g.add(p)});
  const beamM=new THREE.MeshBasicMaterial({color:'#ffd9a0',transparent:true,opacity:.06,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
  [-10,0,10].forEach(x=>{const sh=new THREE.Mesh(new THREE.ConeGeometry(1.3,1,24,1,true),new THREE.MeshStandardMaterial({color:'#2b2b2b',roughness:.5,metalness:.5,side:THREE.DoubleSide}));sh.position.set(x,16,-6);g.add(sh);
    const b=new THREE.Mesh(SPH,new THREE.MeshBasicMaterial({color:'#ffd27a'}));b.scale.setScalar(.7);b.position.set(x,15.5,-6);g.add(b);
    const c=new THREE.Mesh(new THREE.ConeGeometry(4,15,32,1,true),beamM);c.position.set(x,8,-6);g.add(c);
    const w=new THREE.Mesh(new THREE.CylinderGeometry(.03,.03,8,4),new THREE.MeshBasicMaterial({color:'#111111'}));w.position.set(x,20.5,-6);g.add(w)});
  const cr=new THREE.MeshStandardMaterial({color:'#9a7048',roughness:.85});[[-15,-9,2],[-17.5,-10,1.5],[-15.2,-9.2,1.3,2],[16,-10,2.2],[18.5,-8,1.4]].forEach(([x,z,s,y=0],i)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(s,s,s),cr);b.position.set(x,y+s/2,z);b.rotation.y=i*.6;g.add(b)});
  g.userData.update=dt=>cogs.forEach(([m,sp])=>m.rotation.z+=dt*sp);
  return finish(g);
}
function decorStadium(){
  const g=new THREE.Group();
  const pt=(()=>{const[c,x]=cv(700,440);for(let i=0;i<14;i++){x.fillStyle=i%2?'#3a9441':'#34893b';x.fillRect(i*50,0,50,440)}x.strokeStyle='rgba(255,255,255,.9)';x.lineWidth=5;x.strokeRect(20,20,660,400);x.beginPath();x.moveTo(350,20);x.lineTo(350,420);x.stroke();x.beginPath();x.arc(350,220,70,0,7);x.stroke();x.strokeRect(20,120,90,200);x.strokeRect(590,120,90,200);return tex(c)})();
  const p=new THREE.Mesh(new THREE.PlaneGeometry(70,44),new THREE.MeshStandardMaterial({map:pt,roughness:.95}));p.rotation.x=-Math.PI/2;p.position.set(0,.015,-6);g.add(p);
  const sm=new THREE.MeshStandardMaterial({color:'#4a5260',roughness:.8}),rows=8,per=175,inst=new THREE.InstancedMesh(new THREE.BoxGeometry(.45,.6,.4),new THREE.MeshStandardMaterial({roughness:.8}),rows*per),dm=new THREE.Object3D(),cc=new THREE.Color();
  for(let r=0;r<rows;r++){const st=new THREE.Mesh(new THREE.BoxGeometry(112,.8,1.6),sm);st.position.set(0,.4+r*.8,-30-r*1.6);g.add(st);
    for(let i=0;i<per;i++){const k=r*per+i,x=-54+i*.62;dm.position.set(x+rand(-.08,.08),1.1+r*.8,-30-r*1.6);dm.updateMatrix();inst.setMatrixAt(k,dm.matrix);
      inst.setColorAt(k,cc.set(Math.random()<.15?'#f2f2f2':x<0?RED:BLUE).offsetHSL(0,0,rand(-.1,.08)))}}
  g.add(inst);
  const beamM=new THREE.MeshBasicMaterial({color:'#eef4ff',transparent:true,opacity:.05,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
  [-1,1].forEach(k=>{const pole=new THREE.Mesh(new THREE.CylinderGeometry(.4,.6,30,10),new THREE.MeshStandardMaterial({color:'#7a828f',roughness:.5,metalness:.6}));pole.position.set(k*42,15,-34);g.add(pole);
    const pan=new THREE.Mesh(new THREE.BoxGeometry(8,4,.6),new THREE.MeshBasicMaterial({color:'#ffffff'}));pan.position.set(k*42,31,-34);pan.rotation.y=-k*.5;g.add(pan);
    const c=new THREE.Mesh(new THREE.ConeGeometry(10,44,40,1,true),beamM);c.position.set(k*24,15,-20);c.rotation.set(-.5,0,-k*.75);g.add(c)});
  const out=finish(g);inst.castShadow=false;inst.receiveShadow=false;return out;
}

/* ---------- themes ---------- */
const THEMES={
  penguins:{label:'Penguins',sky:['#6dbdf0','#eef8ff'],fog:'#e6f4fd',ground:'#f3f8fc',plank:'#bfe8fb',po:{r:.12,m:.05},ful:'#6db6de',sun:['#ffffff',1.15],hemi:['#e8f6ff','#8fb3c8',.8],exp:.98,near:60,far:220,build:buildPenguin,decor:()=>decorIce(false),sfx:'squawk'},
  teddies:{label:'Teddies',sky:['#7ab8e6','#f4e9d8'],fog:'#e9e4d6',ground:'#7fae5a',plank:'#c9945e',po:{r:.7},ful:'#8a5a3a',sun:['#fff1d6',1.25],hemi:['#ffffff','#6b7a4a',.7],exp:1,near:60,far:220,build:buildTeddy,decor:()=>decorLand('meadow'),sfx:'soft'},
  ducks:{label:'Rubber ducks',sky:['#4fb0ee','#e8f6ff'],fog:'#dff1fb',ground:'#2fa3cf',go:{r:.12,m:.1},plank:'#ffffff',po:{r:.4},ful:'#ffd23f',sun:['#ffffff',1.25],hemi:['#e8f6ff','#5a9ab8',.75],exp:1,near:60,far:220,build:buildDuck,decor:decorPool,sfx:'squeak'},
  animals:{label:'Animals',sky:['#ef9a55','#fbe3b4'],fog:'#f1d7a8',ground:'#c9a45c',plank:'#a8743f',po:{r:.7},ful:'#6b4a2b',sun:['#ffd8a8',1.3],hemi:['#ffe6c4','#7a5a30',.65],exp:1,near:60,far:220,build:buildAnimal,decor:()=>decorLand('savanna'),sfx:'animal'},
  presents:{label:'Christmas presents',sky:['#141b3d','#5e4a7e'],fog:'#3a3560',ground:'#eef3fa',plank:'#8a5a3a',po:{r:.7},ful:'#2f5d46',sun:['#ffe4c0',1.1],hemi:['#b9c6ff','#3a3560',.6],exp:1.05,near:60,far:200,build:buildPresent,decor:decorFestive,sfx:'paper'},
  snowmen:{label:'Snowmen',sky:['#8fbfe0','#eef5fb'],fog:'#e3edf5',ground:'#f4f8fc',plank:'#c7dbe8',po:{r:.2},ful:'#5d7f99',sun:['#ffffff',1.15],hemi:['#eef6ff','#99aabb',.8],exp:.98,near:60,far:220,build:buildSnow,decor:()=>decorIce(true),sfx:'snow'},
  baubles:{label:'Baubles',sky:['#141b3d','#5e4a7e'],fog:'#3a3560',ground:'#eef3fa',plank:'#d8c9a3',po:{r:.3,m:.3},ful:'#2f5d46',sun:['#ffe4c0',1.1],hemi:['#b9c6ff','#3a3560',.6],exp:1.05,near:60,far:200,build:buildBauble,decor:decorFestive,sfx:'glass'},
  blocks:{label:'Blocks',sky:['#0e1016','#2a2f3a'],fog:'#1a1d24',ground:'#23262e',go:{r:.28,m:.5},plank:'#d8dde5',po:{r:.35,m:.4},ful:'#3a3f4a',sun:['#ffffff',1.2],hemi:['#c9d4ff','#1a1d24',.55],exp:1.05,near:60,far:200,build:buildBlock,decor:()=>decorStudio({wall:'#1d2028'}),sfx:'wood'},
  books:{label:'Books',sky:['#24160f','#6e4329'],fog:'#4a2d1c',ground:'#7a4a2b',plank:'#b47843',po:{r:.7},ful:'#6b4128',sun:['#ffd6a0',1.2],hemi:['#ffe2bd','#3b2414',.5],exp:.98,near:55,far:170,build:buildBook,decor:decorShelves,sfx:'slap'},
  fruit:{label:'Fruit',sky:['#79b9e8','#f3f0dc'],fog:'#e8ecd8',ground:'#8bbf5a',plank:'#b07a48',po:{r:.7},ful:'#6e4a2c',sun:['#fff3d6',1.25],hemi:['#ffffff','#6b8a4a',.7],exp:1,near:60,far:220,build:buildFruit,decor:()=>decorLand('orchard'),sfx:'fruit'},
  cakes:{label:'Cakes',sky:['#1d1216','#4a2a34'],fog:'#2d1d22',ground:'#2d1d22',go:{r:.3,m:.4},plank:'#f3e6d8',po:{r:.4},ful:'#c58b9a',sun:['#fff0e0',1.2],hemi:['#ffd9e0','#2d1d22',.55],exp:1.05,near:60,far:200,build:buildCake,decor:()=>decorStudio({wall:'#5a3340',strip:'#ffd9c2',ring:'#ffd9c2'}),sfx:'cake'},
  luggage:{label:'Luggage',sky:['#0f141a','#2c3a46'],fog:'#1c252d',ground:'#2a3138',go:{r:.25,m:.5},plank:'#c3ccd5',po:{r:.3,m:.5},ful:'#444d57',sun:['#ffffff',1.2],hemi:['#cfe0ff','#1c252d',.55],exp:1.05,near:60,far:200,build:buildLuggage,decor:()=>decorStudio({wall:'#1f2a33',board:true}),sfx:'luggage'},
  gym:{label:'Gym weights',sky:['#0b0b0c','#262629'],fog:'#161618',ground:'#262626',go:{r:.85},plank:'#4a4f57',po:{r:.35,m:.6},ful:'#2a2a2e',sun:['#ffffff',1.25],hemi:['#dde4ff','#161618',.55],exp:1.08,near:60,far:200,build:buildGym,decor:()=>decorStudio({wall:'#19191b',mirror:true}),sfx:'metal'},
  treasure:{label:'Treasure',sky:['#3aa5e0','#e9f7ff'],fog:'#d8eef8',ground:'#1f8fb5',go:{r:.15,m:.15},plank:'#8a5a35',po:{r:.75},ful:'#5a3a22',sun:['#fff6e0',1.3],hemi:['#eaf8ff','#4a8aa0',.7],exp:.92,near:60,far:240,build:buildTreasure,decor:decorIsland,sfx:'coin'},
  space:{label:'Space',sky:['#04060f','#2b1c5a'],fog:'#1a1438',ground:'#15112a',plank:'#b4bfd2',po:{r:.32,m:.7},ful:'#5b6683',sun:['#e3e9ff',1.1],hemi:['#9fb0ff','#1d1538',.45],exp:1.02,near:70,far:240,build:buildSpace,decor:decorSpace,sfx:'bloop'},
  gems:{label:'Gems',sky:['#07050b','#22162c'],fog:'#160f1e',ground:'#2b2533',plank:'#8d8898',po:{r:.5,m:.3},ful:'#3e3848',sun:['#d9d4ff',.85],hemi:['#9a8cff','#120c18',.35],exp:1.05,near:40,far:140,build:buildGem,decor:decorCave,sfx:'gem'},
  sports:{label:'Sports balls',sky:['#0c1a33','#3d5a85'],fog:'#2a3c5a',ground:'#2f7a36',plank:'#e6e9ee',po:{r:.4,m:.2},ful:'#5a6470',sun:['#ffffff',1.35],hemi:['#dfe8ff','#1f3a24',.65],exp:1,near:60,far:220,build:buildBall,decor:decorStadium,sfx:'ball'},
  cogs:{label:'Cogs',sky:['#1e1a17','#4a3c30'],fog:'#2e2620',ground:'#5a5a5c',go:{r:.8},plank:'#8a8f96',po:{r:.35,m:.6},ful:'#3d3a37',sun:['#ffd9a8',1.25],hemi:['#ffe0b8','#2a2420',.55],exp:1.05,near:50,far:150,build:buildCog,decor:decorWorkshop,sfx:'clank'}
};
const GROUPS=[['Animals and toys',['penguins','teddies','ducks','animals']],['Seasonal',['presents','snowmen','baubles']],['Everyday',['blocks','books','fruit','cakes','luggage','gym']],['Adventure',['treasure','space','gems','sports','cogs']]];
const ORDER=GROUPS.flatMap(g=>g[1]);
let theme,themeId,decor=null;const skyCache={};
function sky(id){if(skyCache[id])return skyCache[id];const[c,x]=cv(4,256);const g=x.createLinearGradient(0,0,0,256);g.addColorStop(0,THEMES[id].sky[0]);g.addColorStop(1,THEMES[id].sky[1]);x.fillStyle=g;x.fillRect(0,0,4,256);return skyCache[id]=tex(c)}
const KEEP=new Set([SPH,BOX,CONE,CYL,TOR,RING,STAR,CYLC,OCT,DOD,CUP,LID,GBAR,WEDGE,dotTex,glowTex]);
function disposeTree(o){o.traverse(n=>{if(n.geometry&&!KEEP.has(n.geometry))n.geometry.dispose();if(n.material&&!Array.isArray(n.material)){if(n.material.map&&!KEEP.has(n.material.map))n.material.map.dispose();n.material.dispose()}})}
function applyTheme(id){
  themeId=id;theme=THEMES[id];
  scene.background=sky(id);scene.fog=new THREE.Fog(theme.fog,theme.near,theme.far);container.style.background=theme.sky[1];
  groundMat.color.set(theme.ground);groundMat.roughness=theme.go?.r??1;groundMat.metalness=theme.go?.m??0;
  [deckL,deckR].forEach((m,i)=>{m.color.set(mix(theme.plank,i?BLUE:RED,.22));m.roughness=theme.po.r;m.metalness=theme.po.m||0});
  rimMat.color.set(mix(theme.plank,'#000000',.25));rimMat.roughness=theme.po.r;rimMat.metalness=theme.po.m||0;
  fulMat.color.set(theme.ful);
  sun.color.set(theme.sun[0]);sun.intensity=theme.sun[1];hemi.color.set(theme.hemi[0]);hemi.groundColor.set(theme.hemi[1]);hemi.intensity=theme.hemi[2];
  renderer.toneMappingExposure=theme.exp;
  if(decor){scene.remove(decor);disposeTree(decor)}decor=theme.decor();scene.add(decor);
}

/* ================================================================ game-facing part of the scene */
const pieces=[],landQ=[],jobs=[];
let state='play',load={L:0,R:0},threshold=12,tipPending=false,hold=false,lastTip=null;
let timeScale=1,timeTarget=1,camX=0,camXT=0,camZoom=1,camZoomT=1,shake=0,insets={top:0,bottom:0};
function later(s,fn){jobs.push({t:s,fn})}
function makeTag(text,bg,fg){
  const[c,x]=cv(8,8);const f='600 60px Fredoka, Nunito, sans-serif';x.font=f;const tw=Math.ceil(x.measureText(text).width);
  c.width=tw+64;c.height=96;x.font=f;x.fillStyle=bg;rr(x,4,4,c.width-8,88,44);x.fill();
  x.fillStyle=fg;x.textAlign='center';x.textBaseline='middle';x.fillText(text,c.width/2,52);
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:tex(c),transparent:true,depthTest:false}));
  const hh=.62;sp.scale.set(hh*c.width/c.height,hh,1);sp.renderOrder=10;return sp;
}
function mesh_sync(p){p.mesh.position.copy(p.body.position);p.mesh.quaternion.copy(p.body.quaternion)}
// side: the side the piece lands on ('L' = Team Red's side, so it was sent by Blue).
function dropPiece(side,tier,o={}){
  if(state!=='play')return false;
  const sender=other(side),col=TEAM[sender].col,gold=!!o.golden;
  const weight=o.weight!=null?o.weight:[1,2,3][tier]*(gold?3:1)*(o.mult||1);
  const def=theme.build(tier,gold,col);
  if(gold)def.mesh.add(glow(def.size*2.6));
  finish(def.mesh);
  const body=new CANNON.Body({mass:[1,1.6,2.4][tier],material:mPiece,linearDamping:.05,angularDamping:def.round?.45:.1,collisionFilterGroup:G_PIECE,collisionFilterMask:G_PIECE|G_PLANK|G_GROUND});
  body.addShape(def.shape,def.off);
  const sg=side==='L'?-1:1;
  body.position.set(sg*rand(1,HALF-1.1),rand(10.5,12.5),rand(-1,1)*(DEPTH/2-.75));
  const yaw=def.face?rand(-.6,.6):rand(-3,3);
  body.quaternion.setFromEuler(rand(-.5,.5),yaw,rand(-.5,.5));
  body.velocity.set(rand(-.6,.6),-7,rand(-.4,.4));
  body.angularVelocity.set(rand(-2.5,2.5),rand(-1.5,1.5),rand(-2.5,2.5));
  world.addBody(body);scene.add(def.mesh);
  const p={spin:def.spin,spinRate:def.spinRate,body,mesh:def.mesh,side,tier,weight,golden:gold,landed:false,born:performance.now(),tagY:def.tagY,dying:-1,info:o};
  if(o.name){const base=[1,2,3][tier]*(gold?3:1),label=(gold?'★ ':'')+(o.dbl?'⚡ ':'')+o.name+(weight>base?'  ×'+Math.round(weight/base):'');
    p.tag=gold?makeTag(label,GOLD,'#3d2a00'):makeTag(label,col,'#ffffff');scene.add(p.tag)}
  body.addEventListener('collide',()=>{if(!p.landed){p.landed=true;landQ.push(p)}});
  pieces.push(p);mesh_sync(p);
  return true;
}
function aim(){targetAngle=Math.max(-1,Math.min(1,(load.L-load.R)/threshold))*MAX_PLAY}
function onLand(p){
  if(state==='play'){load[p.side]+=p.weight;aim();hooks.onLand&&hooks.onLand({side:p.side,weight:p.weight,info:p.info,load:{...load}});checkTip()}
  SFX.land(p.weight,p.tier,p.golden);
  if(!reduce)shake=Math.min(1.1,shake+.05+p.weight*.045);
}
function checkTip(){const d=load.L-load.R;if(state==='play'&&!tipPending&&Math.abs(d)>=threshold){tipPending=true;later(.28,()=>tip(d>0?'L':'R'))}}
function disposeTag(p){if(p.tag){scene.remove(p.tag);p.tag.material.map.dispose();p.tag.material.dispose();p.tag=null}}
function removePiece(p){world.removeBody(p.body);scene.remove(p.mesh);p.mesh.traverse(o=>{if(o.isMesh&&o.userData.own)o.geometry.dispose()});disposeTag(p)}
function launch(){for(const p of pieces){if(p.dying>=0)continue;const b=p.body,low=(b.position.x*tipDir)<0;b.velocity.set(b.velocity.x-tipDir*rand(low?4:2,low?8:5),b.velocity.y+rand(low?3:5,low?7:10),b.velocity.z+rand(-1.5,1.5));b.angularVelocity.set(rand(-6,6),rand(-4,4),rand(-6,6))}}
function clearPieces(anim){for(const p of pieces){if(p.dying>=0)continue;world.removeBody(p.body);disposeTag(p);if(anim)p.dying=0;else{scene.remove(p.mesh);p.dead=true}}for(let i=pieces.length-1;i>=0;i--)if(pieces[i].dead)pieces.splice(i,1)}
function tip(loser){
  tipPending=false;if(state!=='play')return;state='tip';lastTip=loser;
  const win=other(loser),dir=loser==='L'?1:-1;tipDir=dir;
  targetAngle=dir*MAX_TIP*1.05;slammed=false;
  cmPlank.friction=.03;cmPiece.friction=.15;cmGround.friction=.18;
  for(const p of pieces)if(p.body.fixedRotation){p.body.fixedRotation=false;p.body.updateMassProperties()}
  const st=loser==='L'?stopL:stopR;[st,divider].forEach(b=>{if(!b.gone){world.removeBody(b);b.gone=true}});
  (loser==='L'?postL:postR).userData.down=1;divVis.userData.down=1;
  for(const p of pieces){const v=p.body.velocity,w=p.body.angularVelocity;v.set(v.x-dir*1.6,v.y+1.4,v.z);w.set(w.x,w.y,w.z+dir*2)}
  if(!reduce){timeTarget=.35;later(1.5,()=>timeTarget=1);camXT=-dir*4.5;camZoomT=.82}
  SFX.tip();
  hooks.onTip&&hooks.onTip(loser,{...load});
  later(1.5,()=>confetti(TEAM[win].col));
  later(4.8,()=>{if(!hold)resetBout()});
}
function resetBout(){
  clearPieces(true);load.L=load.R=0;targetAngle=0;tipPending=false;
  cmPlank.friction=.55;cmPiece.friction=.5;cmGround.friction=.45;
  stops.forEach(b=>{if(b.gone){world.addBody(b);b.gone=false}});
  postL.userData.down=postR.userData.down=divVis.userData.down=0;
  camXT=0;camZoomT=1;timeTarget=1;
  const was=state;state='play';
  if(was==='tip')hooks.onReset&&hooks.onReset();
}

/* ---------- confetti ---------- */
const CN=260,conf=new THREE.InstancedMesh(new THREE.PlaneGeometry(.2,.3),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),CN);
conf.instanceMatrix.setUsage(THREE.DynamicDrawUsage);conf.visible=false;conf.frustumCulled=false;scene.add(conf);
const cp=[],cdm=new THREE.Object3D(),ccol=new THREE.Color();let confT=0;
for(let i=0;i<CN;i++)cp.push({p:new THREE.Vector3(),v:new THREE.Vector3(),r:new THREE.Vector3(),w:new THREE.Vector3()});
function confetti(col){if(reduce)return;const cs=[col,'#ffffff',GOLD,col];cp.forEach((c,i)=>{c.p.set(rand(-12,12),rand(11,16),rand(-4,4));c.v.set(rand(-3,3),rand(1,6),rand(-2,2));c.r.set(rand(0,6),rand(0,6),rand(0,6));c.w.set(rand(-8,8),rand(-8,8),rand(-8,8));conf.setColorAt(i,ccol.set(cs[i%4]))});conf.instanceColor.needsUpdate=true;conf.visible=true;confT=4}
function updConf(dt){if(!conf.visible)return;confT-=dt;if(confT<=0){conf.visible=false;return}cp.forEach((c,i)=>{c.v.y-=7*dt;c.v.multiplyScalar(.985);c.p.addScaledVector(c.v,dt);c.r.addScaledVector(c.w,dt);cdm.position.copy(c.p);cdm.rotation.set(c.r.x,c.r.y,c.r.z);cdm.updateMatrix();conf.setMatrixAt(i,cdm.matrix)});conf.instanceMatrix.needsUpdate=true}

/* ---------- sound (follows the game's sound-effects switch and volume) ---------- */
let ac=null,master=null,nbuf=null,lastLand=0;
function au(){if(!ac){try{ac=new(window.AudioContext||window.webkitAudioContext)();master=ac.createGain();master.gain.value=.7;master.connect(ac.destination);nbuf=ac.createBuffer(1,ac.sampleRate,ac.sampleRate);const d=nbuf.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1}catch(e){ac=null}}if(ac&&ac.state==='suspended')ac.resume().catch(()=>{})}
addEventListener('pointerdown',au);addEventListener('keydown',au);
const soundOn=()=>{if(!ac)return false;const s=hooks.sound?hooks.sound():{on:true,vol:.8};master.gain.value=.85*(s.vol??.8);return s.on!==false};
function env(g,t,v,d){g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v,t+.008);g.gain.exponentialRampToValueAtTime(.0001,t+d)}
function tone(type,f0,f1,dur,vol,dl=0){if(!soundOn())return;const t=ac.currentTime+dl,o=ac.createOscillator(),g=ac.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);if(f1)o.frequency.exponentialRampToValueAtTime(f1,t+dur);env(g,t,vol,dur);o.connect(g);g.connect(master);o.start(t);o.stop(t+dur+.05)}
function hiss(dur,vol,f,ft='lowpass',dl=0,f1){if(!soundOn())return;const t=ac.currentTime+dl,s=ac.createBufferSource(),fl=ac.createBiquadFilter(),g=ac.createGain();s.buffer=nbuf;fl.type=ft;fl.frequency.setValueAtTime(f,t);if(f1)fl.frequency.exponentialRampToValueAtTime(f1,t+dur);env(g,t,vol,dur);s.connect(fl);fl.connect(g);g.connect(master);s.start(t);s.stop(t+dur+.05)}
const SFX={
  land(w,t,gold){const now=performance.now();if(now-lastLand<40&&!gold)return;lastLand=now;const v=Math.min(1,.4+w*.06);
    tone('sine',150-t*30,42,.32,.45*v);hiss(.12,.22*v,700);
    const k=theme.sfx;
    if(k==='wood')tone('triangle',640-t*140,380-t*90,.1,.22);
    else if(k==='squawk'){tone('square',1250-t*300,700-t*150,.12,.05,.02);tone('square',1100-t*300,640-t*150,.1,.04,.14)}
    else if(k==='slap')hiss(.09,.5,1700-t*350,'bandpass');
    else if(k==='soft')hiss(.16,.3,450);
    else if(k==='squeak'){tone('sine',1400-t*250,1900-t*300,.12,.1);tone('sine',1700-t*250,1200-t*200,.1,.08,.1)}
    else if(k==='animal'){if(t===0)tone('sine',2600,3200,.09,.06);else if(t===1)tone('triangle',720,460,.35,.08);else tone('sawtooth',260,520,.45,.05)}
    else if(k==='paper')hiss(.14,.35,3000,'highpass');
    else if(k==='snow')hiss(.2,.35,1800,'bandpass');
    else if(k==='glass'){tone('sine',2200-t*300,0,.35,.08);tone('sine',3300-t*400,0,.25,.05)}
    else if(k==='fruit')tone('sine',300-t*60,120,.12,.2);
    else if(k==='cake')hiss(.12,.3,600);
    else if(k==='luggage')tone('triangle',200,120,.12,.15);
    else if(k==='metal'){tone('triangle',420-t*80,0,.5,.12);tone('square',1250-t*150,0,.25,.035)}
    else if(k==='coin')[2600,3100,2900].forEach((f,i)=>tone('triangle',f-t*200,0,.15,.06,i*.05));
    else if(k==='gem'){tone('sine',2600-t*350,0,.5,.08);tone('sine',3900-t*400,0,.4,.05,.03)}
    else if(k==='ball'){if(t===2)hiss(.2,.4,250);else tone('sine',700-t*250,350-t*120,.12,.12)}
    else if(k==='clank'){tone('square',300-t*60,200,.1,.06);hiss(.06,.25,2500,'bandpass')}
    else tone('sine',260-t*60,820-t*150,.28,.12);
    if(gold)[1047,1319,1568,2093].forEach((f,i)=>tone('triangle',f,0,.5,.13,i*.07))},
  tip(){hiss(1.6,.45,900,'lowpass',0,120);tone('sawtooth',220,48,1.3,.08)},
  slam(){tone('sine',95,30,.6,.75);hiss(.35,.5,400)},
};

/* ---------- camera / loop ---------- */
let baseDist=22,curDist=0,viewDy=0,curDy=0,vw=1,vh=1,lite=false;const camDir=new THREE.Vector3(0,.24,1).normalize(),camTarget=new THREE.Vector3(0,3.3,0);
function resize(){const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;vw=w;vh=h;
  // Frame the see-saw tightly in the space between the scoreboard and the question panel.
  const top=Math.min(insets.top,h*.45),bot=Math.min(insets.bottom,h*.5),avail=Math.max(.3,(h-top-bot)/h);
  viewDy=(bot-top)/2;
  const vf=camera.fov*Math.PI/180,hf=2*Math.atan(Math.tan(vf/2)*camera.aspect);
  baseDist=Math.max(9.4/Math.tan(hf/2),4.3/(Math.tan(vf/2)*avail));
  if(!curDist){curDist=baseDist;curDy=viewDy}
  applyView()}
function applyView(){if(Math.abs(curDy)>1)camera.setViewOffset(vw,vh,0,curDy,vw,vh);else camera.clearViewOffset();camera.updateProjectionMatrix()}
const ro=new ResizeObserver(resize);ro.observe(container);resize();

let last=performance.now(),acc=0,clock=0,raf=0,alive=true;const STEP=1/120;
function frame(now){
  if(!alive)return;raf=requestAnimationFrame(frame);
  const dt=Math.min(.05,(now-last)/1000);last=now;clock+=dt;
  timeScale+=(timeTarget-timeScale)*Math.min(1,dt*6);
  acc+=dt*timeScale;let n=0;
  while(acc>=STEP&&n<10){preStep(STEP);world.step(STEP);postStep(STEP);acc-=STEP;n++}
  if(n===10)acc=0;
  while(landQ.length)onLand(landQ.shift());
  for(let i=jobs.length-1;i>=0;i--){const j=jobs[i];j.t-=dt;if(j.t<=0){jobs.splice(i,1);j.fn()}}
  plankVis.rotation.z=plankAngle;
  for(const g of [postL,postR,divVis]){const u=g.userData;u.k=(u.k||0)+((u.down?1:0)-(u.k||0))*Math.min(1,dt*6);g.scale.y=Math.max(.001,1-u.k);}
  for(let i=pieces.length-1;i>=0;i--){const p=pieces[i];
    if(p.dying>=0){p.dying+=dt;const s=Math.max(.001,1-p.dying/.4);p.mesh.scale.setScalar(s);if(p.dying>=.4){scene.remove(p.mesh);p.mesh.traverse(o=>{if(o.isMesh&&o.userData.own)o.geometry.dispose()});pieces.splice(i,1)}continue}
    mesh_sync(p);if(p.spin)p.spin.rotation.z+=dt*p.spinRate;
    if(p.tag){const age=(now-p.born)/1000;p.tag.position.set(p.body.position.x,p.body.position.y+p.tagY,p.body.position.z);if(age>3){p.tag.material.opacity=Math.max(0,1-(age-3)/.6);if(age>3.6)disposeTag(p)}}
    if(p.body.position.y<-8){removePiece(p);pieces.splice(i,1)}
  }
  updConf(dt*Math.max(.5,timeScale));
  if(decor&&decor.userData.update)decor.userData.update(dt);
  camX+=(camXT-camX)*Math.min(1,dt*2.2);camZoom+=(camZoomT-camZoom)*Math.min(1,dt*2.2);
  shake*=Math.pow(.015,dt);
  const ease=Math.min(1,dt*3);if(Math.abs(curDist-baseDist)>.01||Math.abs(curDy-viewDy)>.5){curDist+=(baseDist-curDist)*ease;curDy+=(viewDy-curDy)*ease;applyView()}
  const d=curDist*camZoom,sx=(Math.random()-.5)*shake*.5,sy=(Math.random()-.5)*shake*.5,sway=reduce?0:Math.sin(clock*.25)*.8;
  camera.position.set(camX+sway+sx,camTarget.y+camDir.y*d+sy,camDir.z*d);
  camera.lookAt(camX*.6+sx*.3,camTarget.y,0);
  renderer.render(scene,camera);
}
applyTheme(opts.theme&&THEMES[opts.theme]?opts.theme:'penguins');
raf=requestAnimationFrame(frame);

return {
  THEMES,ORDER,GROUPS,
  theme:()=>themeId,
  setTheme(id){if(!THEMES[id]||id===themeId)return;applyTheme(id)},
  drop:dropPiece,
  loads:()=>({...load}),
  state:()=>state,
  setThreshold(n){threshold=Math.max(2,n);if(state==='play'){aim();checkTip()}},
  threshold:()=>threshold,
  setHold(b){hold=!!b},
  reset(){resetBout()},
  clear(){clearPieces(true);load.L=load.R=0;targetAngle=0},
  setInsets(top,bottom){insets={top:top||0,bottom:bottom||0};resize()},
  setLite(b){lite=!!b;renderer.setPixelRatio(lite?1:Math.min(devicePixelRatio,2));sun.castShadow=!lite;resize()},
  confetti,
  resize,
  pieceCount:()=>pieces.filter(p=>p.dying<0).length,
  settled:()=>pieces.every(p=>p.dying>=0||p.landed),
  destroy(){alive=false;cancelAnimationFrame(raf);ro.disconnect();renderer.dispose();renderer.domElement.remove()},
};
}
