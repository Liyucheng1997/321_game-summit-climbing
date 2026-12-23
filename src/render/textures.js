/* 程序化材质：GPU 上生成可平铺的反照率/高度与法线/粗糙度/遮蔽贴图数组，以及噪声与体积噪声 */
import * as THREE from 'three';
const PN = /* glsl */`varying vec2 vUv;
#define sat(x) clamp(x,0.,1.)
uint hu(uvec3 p){p=p*uvec3(1597334673u,3812015801u,2798796415u);uint n=(p.x^p.y^p.z)*1597334673u;n^=n>>15;return n*2246822519u;}
float hp(vec2 i,float per,float s){i=mod(i,per);uint n=hu(uvec3(uint(i.x),uint(i.y),uint(s*17.+3.)));return float((n^(n>>13))&0xffffffu)/16777215.;}
vec2 hp2(vec2 i,float per,float s){return vec2(hp(i,per,s),hp(i,per,s+31.));}
float vn(vec2 p,float per,float s){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(hp(i,per,s),hp(i+vec2(1,0),per,s),f.x),mix(hp(i+vec2(0,1),per,s),hp(i+vec2(1,1),per,s),f.x),f.y);}
float gn(vec2 p,float per,float s){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);vec2 a=hp2(i,per,s)*2.-1.,b=hp2(i+vec2(1,0),per,s)*2.-1.,c=hp2(i+vec2(0,1),per,s)*2.-1.,d=hp2(i+vec2(1,1),per,s)*2.-1.;return mix(mix(dot(a,f),dot(b,f-vec2(1,0)),u.x),mix(dot(c,f-vec2(0,1)),dot(d,f-vec2(1,1)),u.x),u.y);}
float fb(vec2 p,float per,float s,int o){float r=0.,a=.5;for(int i=0;i<o;i++){r+=a*gn(p*per,per,s+float(i));per*=2.;a*=.5;}return r;}
float rf(vec2 p,float per,float s,int o){float r=0.,a=.5;for(int i=0;i<o;i++){float n=1.-abs(gn(p*per,per,s+float(i))*1.6);r+=a*n*n;per*=2.;a*=.5;}return r;}
vec3 vo(vec2 p,float per,float s){p*=per;vec2 i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec2 o=hp2(i+g,per,s);float d=length(g+o-f);if(d<a){b=a;a=d;id=hp(i+g,per,s+77.);}else if(d<b)b=d;}return vec3(a,b-a,id);}
`;
const ALB = PN + /* glsl */`uniform int uL;
void main(){vec2 p=vUv;vec3 c=vec3(.5);float h=.5;
if(uL==0){ // 花岗岩
  vec2 w=p+vec2(fb(p,4.,1.,2),fb(p,4.,5.,2))*.03;float big=fb(w,3.,9.,6);h=.5+big*.5;float ed=1.;
  float pers[4]=float[4](4.,9.,21.,47.);float am=.46;for(int k=0;k<4;k++){float per=pers[k];vec2 q=w+vec2(fb(p,per*2.,12.+float(k),2),fb(p,per*2.,17.+float(k),2))*.16/per;vec2 sq=vec2(1.);vec3 v=vo(q,per,20.+float(k)*3.);vec2 dr=vec2(cos(v.z*39.),sin(v.z*39.));vec2 f=fract(q*per);h+=am*((v.z-.5)*.7+dot(vec2(v.x)*dr,vec2(.6)));ed=min(ed,mix(1.,smoothstep(0.,.05,v.y),.32));am*=.5;}
  float fine=fb(p,40.,21.,5),grit=vn(p*256.,256.,2.);h+=fine*.3+(grit-.5)*.05;h=h*.62+.17;h-=(1.-ed)*.06;
  float fr=smoothstep(.012,.0,abs(gn(vec2(p.x*6.+fb(p,24.,51.,3)*.06,p.y*3.),6.,52.)))*smoothstep(.5,.65,vn(p*5.,5.,57.))*.22;h-=fr*.03;
  float cr=vn(p*180.,180.,7.),cr2=vn(p*220.,220.,9.);c=mix(vec3(.135,.13,.122),vec3(.255,.243,.225),sat(.45+big*1.2+(h-.5)*.9));c=mix(c,vec3(.06,.058,.056),smoothstep(.70,.84,cr)*.5);c=mix(c,vec3(.38,.36,.33),smoothstep(.72,.86,cr2)*.45);c*=mix(.72,1.,ed)*(1.-fr*.35)*(.85+fine*.7);c=mix(c,c*vec3(1.25,.98,.72),smoothstep(.05,.35,fb(p,5.,33.,4))*.55);}
else if(uL==1){ // 碎石
  h=0.;c=vec3(.16,.15,.135);for(int k=0;k<3;k++){float per=k==0?9.:k==1?21.:47.;vec3 v=vo(p+vec2(fb(p,per,40.+float(k),2))*.35/per,per,50.+float(k)*7.);float d=sat(1.-v.x*1.35)*smoothstep(0.,.14,v.y);float hh=sqrt(d)*(.55+.45*v.z)/(1.+float(k)*.75);if(hh>h){h=hh;vec3 t=mix(vec3(.13,.124,.115),vec3(.28,.265,.245),v.z);t=mix(t,t*vec3(1.2,.98,.78),step(.7,fract(v.z*7.)));c=t*(.45+.75*sqrt(d));}}
  c*=.85+.5*fb(p,40.,61.,4);h=h*.85+.1+fb(p,30.,63.,4)*.1;}
else if(uL==2){ // 草地
  float n=fb(p,6.,70.,5),f=0.;vec2 q=p;for(int k=0;k<4;k++){float a=float(k)*.9+.4;vec2 r=q*mat2(cos(a),-sin(a),sin(a),cos(a));float per=k<2?64.:96.;f=max(f,vn(p*vec2(per,per*.25)+fb(p,8.,71.+float(k),2)*3.,k<2?64.:96.,72.+float(k))*(.6+.4*vn(p*20.,20.,79.)));}
  float t=vn(p*110.,110.,80.);h=.3+f*.45+n*.35+t*.12;c=mix(vec3(.036,.046,.017),vec3(.108,.118,.046),sat(f*1.1-.15+n*.5));c=mix(c,vec3(.19,.155,.075),smoothstep(.12,.4,fb(p,11.,81.,4))*.6);c*=.7+t*.55;}
else if(uL==3){ // 林地：针叶、落枝
  float n=fb(p,7.,90.,5);h=.35+n*.4;c=mix(vec3(.052,.036,.021),vec3(.10,.07,.04),sat(.5+n));for(int k=0;k<7;k++){float a=hp(vec2(k,3.),64.,91.)*6.28;float per=26.+float(k)*4.;vec2 r=p*per;vec2 i=floor(r);vec2 f=fract(r)-.5;float an=hp(i,per,92.+float(k))*6.28;vec2 dr=vec2(cos(an),sin(an));vec2 o=(hp2(i,per,99.+float(k))-.5)*.5;f-=o;float u=dot(f,dr),v=dot(f,vec2(-dr.y,dr.x));float m=smoothstep(.045,.0,abs(v))*smoothstep(.42,.36,abs(u));float hh=.5+float(k)*.05;if(m>.1){h=mix(h,hh,m);c=mix(c,mix(vec3(.17,.10,.045),vec3(.09,.075,.03),hp(i,per,120.)),m*.85);}}
  c=mix(c,vec3(.045,.065,.018),smoothstep(.08,.3,fb(p,5.,95.,4))*.7);c*=.75+.5*vn(p*150.,150.,96.);}
else if(uL==4){ // 雪
  float n=fb(p,4.,130.,5),r=rf(p*vec2(1.,1.),6.,133.,3);h=.5+n*.5+(vn(p*300.,300.,135.)-.5)*.05+fb(p*vec2(1.,2.),14.,137.,3)*.22;c=vec3(.80,.83,.87)*(.95+n*.08);}
else if(uL==5){ // 冰
  float n=fb(p,4.,140.,5);vec3 v=vo(p+vec2(fb(p,5.,141.,3),fb(p,5.,146.,3))*.12,6.,142.),v2=vo(p+vec2(fb(p,9.,143.,3))*.05,17.,144.);float cr=1.-smoothstep(0.,.05,v.y),cr2=(1.-smoothstep(0.,.05,v2.y))*.5;float bub=smoothstep(.72,.95,vn(p*90.,90.,145.));h=.5+n*.7+(v.z-.5)*.2-cr*.03;c=mix(vec3(.17,.40,.52),vec3(.42,.66,.76),sat(.45+n*1.2+(v.z-.5)*.5));c=mix(c,vec3(.78,.88,.93),sat(cr*.22+cr2*.18+bub*.3));}
else if(uL==6){ // 踩实的土路
  float n=fb(p,5.,150.,5);vec3 v=vo(p,24.,151.),v2=vo(p,60.,152.);float st=sat(1.-v.x*1.9)*step(.62,v.z),st2=sat(1.-v2.x*1.8)*step(.55,v2.z);h=.4+n*.35+st*.35+st2*.16;c=mix(vec3(.105,.078,.052),vec3(.20,.155,.11),sat(.5+n*1.2));c=mix(c,vec3(.20,.18,.158),smoothstep(.1,.45,st));c=mix(c,vec3(.17,.15,.13),smoothstep(.15,.5,st2)*.8);c*=.75+.5*vn(p*170.,170.,153.);}
else if(uL==7){ // 树皮
  vec2 q=vec2(p.x+fb(p,4.,160.,3)*.06,p.y);float r=1.-abs(gn(q*vec2(16.,4.),16.,161.)*2.);r=min(r,1.-abs(gn(q*vec2(32.,8.)+.5,32.,164.)*1.6)*.7);vec3 v=vo(q*vec2(1.,1.)+vec2(0.,fb(p,8.,162.,3)*.05),12.,163.);h=sat(1.-r*r)*.7+v.y*.35+fb(p,32.,165.,4)*.2;c=mix(vec3(.045,.034,.026),vec3(.135,.108,.084),sat(h));c=mix(c,vec3(.17,.18,.12),smoothstep(.1,.35,fb(p,6.,166.,4))*.5);}
else if(uL==8){ // 织物（防撕裂格纹尼龙）
  vec2 q=p*128.;float wv=sin(q.x*6.2832)*sin(q.y*6.2832);vec2 g=abs(fract(p*16.)-.5);float rip=max(smoothstep(.44,.49,g.x),smoothstep(.44,.49,g.y));float n=fb(p,6.,170.,5);h=.45+wv*.05+rip*.22+n*.35;c=vec3(.92+wv*.05+n*.12-rip*.05);}
else { // 旧木板
  float b=floor(p.x*5.);vec2 q=vec2(p.x*5.-b,p.y);float gr=fb(vec2(p.x*1.,p.y*.125+hp(vec2(b,0.),8.,180.)),48.,181.,3);float ring=vn(vec2(p.x*90.+gn(vec2(p.x*5.,p.y*2.),10.,182.)*4.,p.y*4.),90.,183.);float gap=smoothstep(0.,.035,min(q.x,1.-q.x));h=(.55+ring*.22+gr*.3)*gap;c=mix(vec3(.13,.095,.065),vec3(.30,.235,.17),sat(ring*.7+gr+.2))*(.75+.5*hp(vec2(b,1.),8.,184.))*mix(.3,1.,gap);c=mix(c,vec3(dot(c,vec3(.33))),.35);}
gl_FragColor=vec4(sqrt(sat(c)),sat(h));}`;
const NRM = PN + /* glsl */`uniform highp sampler2DArray tA;uniform int uL;uniform float uN;void main(){float e=1./uN,l=float(uL);
#define H(o) textureLod(tA,vec3(vUv+o*e,l),0.).a
float st[10]=float[10](9.,11.,6.,6.,3.4,3.,6.,6.,3.5,6.);float s=st[uL]*uN/1024.;float dx=(H(vec2(1,0))-H(vec2(-1,0)))*.7+(H(vec2(1,1))-H(vec2(-1,1)))*.15+(H(vec2(1,-1))-H(vec2(-1,-1)))*.15,dy=(H(vec2(0,1))-H(vec2(0,-1)))*.7+(H(vec2(1,1))-H(vec2(1,-1)))*.15+(H(vec2(-1,1))-H(vec2(-1,-1)))*.15;vec3 n=normalize(vec3(-dx*s,-dy*s,1.));
float h=H(vec2(0.)),o=0.;for(int i=0;i<16;i++){float a=float(i)*2.39996,r=2.+float(i)*1.6;o+=max(0.,H(vec2(cos(a),sin(a))*r)-h);}float ao=1.-sat(o/16.*3.6);
float ro=uL==0?.82:uL==1?.88:uL==2?.86:uL==3?.92:uL==4?.62:uL==5?.16+.3*h:uL==6?.92:uL==7?.94:uL==8?.62:.82;ro+=(h-.5)*.12;
gl_FragColor=vec4(n.xy*.5+.5,sat(ro),ao);}`;
const NOI = PN + /* glsl */`void main(){vec2 p=vUv;gl_FragColor=vec4(sat(.5+fb(p,4.,1.,7)*1.25),sat(.5+fb(p,5.,20.,7)*1.25),sat(.5+fb(p,8.,40.,6)*1.3),sat(.5+fb(p,16.,60.,5)*1.4));}`;
const VOLN = /* glsl */`varying vec2 vUv;uniform float uZ;
vec3 h3(vec3 i,float per){i=mod(i,per);uvec3 q=uvec3(i)*uvec3(1597334673u,3812015801u,2798796415u);q=(q.x^q.y^q.z)*uvec3(1597334673u,3812015801u,2798796415u);q^=q>>15;q*=2246822519u;return vec3(q&0xffffffu)/16777215.;}
float wo(vec3 p,float per){p*=per;vec3 i=floor(p),f=fract(p);float d=9.;for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec3 g=vec3(x,y,z);vec3 r=g+h3(i+g,per)-f;d=min(d,dot(r,r));}return 1.-min(1.,sqrt(d));}
float pe(vec3 p,float per){p*=per;vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);float r=0.;float v[8];for(int k=0;k<8;k++){vec3 o=vec3(k&1,(k>>1)&1,k>>2);v[k]=dot(h3(i+o,per)*2.-1.,f-o);}return mix(mix(mix(v[0],v[1],u.x),mix(v[2],v[3],u.x),u.y),mix(mix(v[4],v[5],u.x),mix(v[6],v[7],u.x),u.y),u.z);}
void main(){vec3 p=vec3(vUv,uZ);float pf=0.,a=.5,fr=4.;for(int i=0;i<5;i++){pf+=a*pe(p,fr);a*=.5;fr*=2.;}pf=clamp(.5+pf*.95,0.,1.);float w=wo(p,4.)*.625+wo(p,8.)*.25+wo(p,16.)*.125;float pw=clamp((pf-(1.-w)*.55)/(1.-(1.-w)*.55)+.18,0.,1.);float w2=wo(p,5.)*.6+wo(p,10.)*.28+wo(p,20.)*.12;gl_FragColor=vec4(pw,1.-w2,pf,1.);}`;

export async function makeTextures(gfx, size, tick) {
  const U = gfx.U, r = gfx.r, opt = { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: Math.min(8, r.capabilities.getMaxAnisotropy()) };
  const A = new THREE.WebGLArrayRenderTarget(size, size, 10, opt), N = new THREE.WebGLArrayRenderTarget(size, size, 10, opt);
  const l = { value: 0 }, mA = gfx.pass(ALB, { uL: l }), mN = gfx.pass(NRM, { uL: l, tA: { value: A.texture }, uN: { value: size } });
  for (const rt of [A, N]) rt.texture.generateMipmaps = false;
  for (let i = 0; i < 10; i++) { l.value = i; if (i === 9) A.texture.generateMipmaps = true; gfx.draw(mA, A, i); await tick(); }
  for (let i = 0; i < 10; i++) { l.value = i; if (i === 9) N.texture.generateMipmaps = true; gfx.draw(mN, N, i); } await tick();
  U.tAlb.value = A.texture; U.tNrm.value = N.texture;
  const n = new THREE.WebGLRenderTarget(512, 512, opt); gfx.draw(gfx.pass(NOI), n); U.tNoise.value = n.texture;
  const V = 96, v = new THREE.WebGL3DRenderTarget(V, V, V, { ...opt, minFilter: THREE.LinearFilter, generateMipmaps: false }); v.texture.wrapR = THREE.RepeatWrapping; const z = { value: 0 }, mV = gfx.pass(VOLN, { uZ: z });
  for (let i = 0; i < V; i++) { z.value = (i + 0.5) / V; gfx.draw(mV, v, i); if (i % 16 === 0) await tick(); } U.tVol.value = v.texture;
}
