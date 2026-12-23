/* 渲染管线：前向 HDR → AO → 天空/大气合成 → 水与透明 → 体积云雾 → TAAU → 景深 → 泛光/曝光 → AgX 输出 */
import * as THREE from 'three';
import { NOISE, TERRAIN, LIGHT } from './glsl.js';
import { Sky, VS, SKYFN } from './sky.js';
import { clamp, lerp } from '../core/math.js';

export const AERIAL = /* glsl */`
uniform vec4 uFog;uniform vec4 uAer; // fog: 密度,基准高度,衰减高度,太阳雾; aer: 强度,暴风雪密度,-,-
vec3 fogCol(float mu){return shIrr(vec3(0.,.6,0.))/PI*.8+uSunCol*.045*(.35+uFog.w*pow(sat(mu*.5+.5),8.)*3.);}
vec3 aerial(vec3 c,vec3 P,vec3 d,float dist){
  float h0=uCam.y,h1=P.y;float hm=max(0.,min(h0,h1)+200.);float dens=exp(-hm/3200.)*uAer.x;
  vec3 br=vec3(5.8,13.5,33.1)*1e-6*1.55;vec3 bm=vec3(4.4e-6)*4.5;vec3 T=exp(-(br+bm)*dist*dens);
  vec3 hd=normalize(vec3(d.x,max(d.y,0.)*.35+.035,d.z));vec3 sky=skyLut(hd);
  float mu=dot(d,uSunDir);sky*=.82+.25*pow(sat(mu*.5+.5),6.);
  c=c*T+sky*(1.-T);
  // 高度雾
  float k=1./uFog.z,dy=(h1-h0);float a=uFog.x*exp(-max(h0-uFog.y,-200.)*k);float o=a*dist*(abs(dy*k)>1e-3?(1.-exp(-dy*k))/(dy*k):1.);o=max(o,0.);
  o+=uAer.y*max(0.,dist-1.);
  float tf=exp(-o);vec3 fc=fogCol(mu);
  return c*tf+fc*(1.-tf);}
`;
export const CLOUDFN = /* glsl */`
uniform highp sampler3D tVol;uniform vec4 uCl,uCl2;uniform vec3 uWindO;uniform sampler2D tNoise;
float cloudCov(vec2 p){vec2 q=(p+uWindO.xz)*.000092;float n=textureLod(tNoise,q,0.).r*.62+textureLod(tNoise,q*3.1+.3,0.).g*.38;return n;}
float cloudD(vec3 p,bool hi){float h=(p.y-uCl.x)/(uCl.y-uCl.x);if(h<0.||h>1.)return 0.;float cov=cloudCov(p.xz);float c=smoothstep(1.-uCl.z-.22,1.-uCl.z+.22,cov);
  if(c<=.01&&uCl2.z<.5)return 0.;float top=mix(mix(.22,1.,uCl2.x*.6+.4*c),.26+.80*cov,uCl2.z);c=mix(c,1.,uCl2.z);float prof=smoothstep(0.,.18,h)*smoothstep(top,top*mix(.35,.62,uCl2.z),h);vec3 q=(p+uWindO)*vec3(1.,1.6,1.);
  float s=textureLod(tVol,q/uCl2.y,0.).r;float k=1.-c*prof;float d=sat((s-k)/max(1.-k,.08));d*=smoothstep(0.,.25,c);
  if(d<=0.)return 0.;if(hi){float e=textureLod(tVol,(q+uWindO*.4)/(uCl2.y*.21),0.).g*.7+textureLod(tVol,q/(uCl2.y*.071),0.).g*.3;d=sat(d-(1.-d)*e*.75-e*.05);}
  return d*uCl.w;}
`;

const COMP_FS = NOISE + LIGHT + SKYFN + AERIAL + /* glsl */`
varying vec2 vUv;uniform sampler2D tCol,tAO;uniform highp sampler2D tDep;uniform mat4 uInvVP;uniform vec3 uDisk,uDiskCol;uniform vec4 uStar;uniform float uAur;uniform sampler2D tNoise;uniform vec3 uWindO;uniform float uCirrus,uAOk;
vec3 stars(vec3 d){float a=uStar.x;d.yz=mat2(cos(a),-sin(a),sin(a),cos(a))*d.yz;vec3 c=vec3(0.);
  for(int L=0;L<2;L++){float sc=L==0?190.:340.;vec3 p=d*sc;vec3 i=floor(p);float h=h13(i+float(L)*71.);if(h>(L==0?.991:.987)){vec3 o=(vec3(h13(i+3.),h13(i+7.),h13(i+11.))-.5)*.6;float r=length(fract(p)-.5-o);float b=pow(h13(i+19.),6.)*2.6+.12;float tw=.75+.25*sin(uTime*(3.+h*9.)+h*900.);c+=b*tw*smoothstep(.16,.0,r)*mix(vec3(.7,.8,1.2),vec3(1.2,.95,.75),h13(i+23.));}}
  float g=dot(d,normalize(vec3(.35,.5,.78)));float band=exp(-g*g*16.);vec3 q=d*3.5;float n=vn3(q*2.)*.5+vn3(q*5.)*.3+vn3(q*13.)*.2;float dust=smoothstep(.42,.7,vn3(q*2.6+9.)*.6+vn3(q*7.)*.4)*exp(-g*g*70.);
  c+=band*pow(n,2.2)*(1.-dust*.85)*vec3(.62,.66,.92)*.34+exp(-g*g*60.)*n*n*vec3(.5,.36,.28)*.16*(1.-dust);return c*.05;}
vec3 aurora(vec3 d,float dn){vec3 c=vec3(0.);if(d.y<.04)return c;for(int i=0;i<22;i++){float t=(.75+pow(float(i)+dn,1.35)*.045)/(d.y*1.6+.35);vec2 p=(d*t).xz*1.15+vec2(3.,uTime*.006);float n=0.,z=1.;vec2 q=p;for(int k=0;k<3;k++){q+=vec2(vn2(q*1.3+uTime*.03),vn2(q*1.3+5.))*.7;n+=abs(vn2(q*1.7)-.5)*z;z*=.55;q=q*1.6+2.3;}float r=pow(sat(1.-n*3.6),5.)*exp(-float(i)*.115)*smoothstep(0.,4.,float(i));c+=r*mix(vec3(.12,1.,.5),vec3(.65,.2,.95),sat(float(i)/15.));}return c*smoothstep(.04,.3,d.y)*.045*smoothstep(-.9,.4,-d.z+.4);}
vec3 skyBg(vec3 d){vec3 c=skyLut(d);float mu=dot(d,uDisk);float hz=smoothstep(-.012,.01,d.y);
  c+=uDiskCol*2200.*smoothstep(.999955,.99998,mu)*hz*(1.-uAer.z)+uDiskCol*(.9*pow(sat(mu),1800.)+.09*pow(sat(mu),90.))*(1.-uAer.z*.8);
  if(uNight.w>.01){c+=stars(d)*uNight.w*hz*(1.-uAer.z);float mm=dot(d,uStar.yzw);vec3 mdir=uStar.yzw;float md=smoothstep(.99990,.99992,mm);vec3 mx=normalize(cross(mdir,vec3(0,1,0))),my=cross(mx,mdir);vec2 mp=vec2(dot(d,mx),dot(d,my))/.0141;float cr=.75+.35*vn2(mp*3.+4.)-.25*smoothstep(.45,.7,vn2(mp*2.+9.));float lit=smoothstep(-.35,.5,dot(vec3(mp,sqrt(max(0.,1.-dot(mp,mp)))),normalize(vec3(.75,.35,.55))));c+=(md*cr*lit*.9+.014*pow(sat(mm),700.)+.0035*pow(sat(mm),40.))*vec3(.85,.92,1.)*uNight.w*(1.-uAer.z)*.6;
    if(uAur>0.)c+=aurora(d,ign(gl_FragCoord.xy+uFrame*5.))*uAur*(1.-uAer.z);}
  if(d.y>.02&&uCirrus>0.){vec2 p=d.xz/(d.y+.12)*1.15+uWindO.xz*.00005;float n=texture(tNoise,p*vec2(.05,.115)).r*.6+texture(tNoise,p*vec2(.17,.36)+.3).g*.4;n=smoothstep(.62-uCirrus*.2,.95,n)*smoothstep(.02,.25,d.y)*(.55+.45*texture(tNoise,p*.9).b);vec3 cc=shIrr(vec3(0,.5,0))/PI*.9+uSunCol*(.05+.35*pow(sat(mu),12.));c=mix(c,cc,n*.5);}
  return c;}
void main(){float z=textureLod(tDep,vUv,0.).r;vec4 q=uInvVP*vec4(vUv*2.-1.,z*2.-1.,1.);vec3 P=q.xyz/q.w,d=P-uCam;float dist=length(d);d/=dist;
  if(z>=.9999999){vec3 c=skyBg(d);float o=uAer.y>0.?exp(-uAer.y*2500.):1.;gl_FragColor=vec4(mix(fogCol(dot(d,uSunDir)),c,o),1.);return;}
  vec4 c=textureLod(tCol,vUv,0.);float dyn=step(1.5,c.a);c.a-=dyn*2.;float ao=textureLod(tAO,vUv,0.).r;ao=mix(1.,ao,uAOk);c.rgb*=mix(1.,ao,mix(.3,1.,c.a));
  gl_FragColor=vec4(aerial(c.rgb,P,d,dist),1.+dyn);}`;

const AO_FS = NOISE + /* glsl */`varying vec2 vUv;uniform highp sampler2D tDep;uniform mat4 uInvP;uniform vec4 uRes;uniform float uF,uPS;
vec3 vp(vec2 uv){float z=textureLod(tDep,uv,0.).r;vec4 q=uInvP*vec4(uv*2.-1.,z*2.-1.,1.);return q.xyz/q.w;}
void main(){float z0=textureLod(tDep,vUv,0.).r;if(z0>=.999999){gl_FragColor=vec4(1.);return;}vec3 P=vp(vUv);vec2 e=uRes.zw;vec3 r=vp(vUv+vec2(e.x,0)),l=vp(vUv-vec2(e.x,0)),t=vp(vUv+vec2(0,e.y)),b=vp(vUv-vec2(0,e.y));
  vec3 dx=abs(r.z-P.z)<abs(P.z-l.z)?r-P:P-l,dy=abs(t.z-P.z)<abs(P.z-b.z)?t-P:P-b;vec3 N=normalize(cross(dx,dy)),V=normalize(-P);
  float R=clamp(-P.z*.09,.55,14.);float pr=min(R*uPS/-P.z,uRes.y*.22);if(pr<2.){gl_FragColor=vec4(1.);return;}
  float n1=ign(gl_FragCoord.xy+uF*5.588),n2=ign(gl_FragCoord.yx+uF*3.1+17.);float s=0.;
  for(int i=0;i<3;i++){float a=(float(i)+n1)*PI/3.;vec2 d=vec2(cos(a),sin(a));vec3 dv=vec3(d,0.),od=dv-dot(dv,V)*V,ax=cross(dv,V),pn=N-ax*dot(N,ax);float sg=sign(dot(od,pn)),ln=length(pn),cn=sat(dot(pn,V)/ln),n=sg*acos(cn);vec2 h=vec2(-1.);
    for(int j=0;j<5;j++){float t2=(float(j)+n2)/5.;t2=t2*t2+1.5/pr;vec2 o=d*t2*pr*uRes.zw;vec3 A=vp(vUv+o)-P,B=vp(vUv-o)-P;float la=length(A),lb=length(B);h.x=max(h.x,mix(-1.,dot(A,V)/la,sat(1.6-la/R*1.6)));h.y=max(h.y,mix(-1.,dot(B,V)/lb,sat(1.6-lb/R*1.6)));}
    float h1=-acos(clamp(h.y,-1.,1.)),h2=acos(clamp(h.x,-1.,1.));h1=n+max(h1-n,-PI/2.);h2=n+min(h2-n,PI/2.);s+=ln*.25*(cn*2.+2.*(h1+h2)*sin(n)-cos(2.*h1-n)-cos(2.*h2-n));}
  gl_FragColor=vec4(pow(sat(s/3.),1.35),-P.z,0.,1.);}`;
const AOB_FS = `varying vec2 vUv;uniform sampler2D t;uniform vec4 uRes;void main(){vec4 c=textureLod(t,vUv,0.);float s=0.,w=0.;for(int j=-2;j<2;j++)for(int i=-2;i<2;i++){vec4 q=textureLod(t,vUv+(vec2(i,j)+.5)*uRes.zw,0.);float k=exp(-abs(q.g-c.g)/(c.g*.02+.03));s+=q.r*k;w+=k;}gl_FragColor=vec4(w>.01?s/w:c.r,c.g,0.,1.);}`;

const VOL_FS = NOISE + TERRAIN + LIGHT + SKYFN + CLOUDFN + AERIAL + /* glsl */`
varying vec2 vUv;uniform highp sampler2D tDep;uniform mat4 uInvVP,uPrevVP;uniform sampler2D tHist;uniform float uHk,uStepsC,uRays;
float hg(float c,float g){return .0795775*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
void main(){float z=textureLod(tDep,vUv,0.).r;vec4 q=uInvVP*vec4(vUv*2.-1.,z*2.-1.,1.);vec3 d=q.xyz/q.w-uCam;float dist=length(d);d/=dist;if(z>=.9999999)dist=60000.;
  float j=ign(gl_FragCoord.xy+fract(uFrame*.618034)*vec2(113.,71.));vec3 L=vec3(0.);float T=1.,md=0.,mw=0.;float mu=dot(d,uSunDir);
  // 体积光：近处含尘空气中的光柱
  if(uRays>0.){float mx=min(dist,900.);float ph=mix(hg(mu,.72),hg(mu,.2),.4);float s=0.;for(int i=0;i<14;i++){float t=mx*pow((float(i)+j)/14.,1.7),dt=mx*1.7*pow((float(i)+j)/14.,.7)/14.;vec3 p=uCam+d*t;float sh=farShadow(p);
      if(sh>0.&&t<uShS.z*.9){vec4 c4=uShM[2]*vec4(p,1.);vec3 c=c4.xyz*.5+.5;if(all(greaterThan(c,vec3(.01)))&&all(lessThan(c,vec3(.99))))sh*=texture(tSh2,vec3(c.xy,c.z-.0006));}
      s+=sh*dt*exp(-max(0.,p.y-uFog.y)/260.);}L+=uSunCol*ph*s*uRays;}
  // 体积云
  if(uCl.w>0.){float ta=(uCl.x-uCam.y)/d.y,tb=(uCl.y-uCam.y)/d.y;float t0=max(0.,min(ta,tb)),t1=max(ta,tb);if(uCam.y>uCl.x&&uCam.y<uCl.y){t0=0.;t1=d.y>0.?(uCl.y-uCam.y)/d.y:(uCl.x-uCam.y)/d.y;}
    t1=min(min(t1,dist),26000.);if(t1>t0&&t0<26000.){vec3 amb=shIrr(vec3(0,1,0))/PI,amb2=shIrr(vec3(0,-.6,0))/PI;float ph=mix(hg(mu,.78),hg(mu,-.22),.42),ph2=mix(hg(mu,.4),hg(mu,-.1),.5);
      float n=uStepsC;float span=t1-t0;float base=max(span/n,14.);float t=t0+base*j*.9;float lit=smoothstep(-.02,.08,uSunDir.y);
      for(float i=0.;i<n*2.2;i++){if(t>t1||T<.012)break;float st=min(max(9.,t*.05),base);vec3 p=uCam+d*t;float dn=cloudD(p,true);
        if(dn>.001){float od=0.;float ls=26.;vec3 lp=p;for(int k=0;k<4;k++){lp+=uSunDir*ls;od+=cloudD(lp,k<2)*ls;ls*=1.9;}
          float h=sat((p.y-uCl.x)/(uCl.y-uCl.x));vec3 e=uSunCol*(exp(-od)*ph*1.15+exp(-od*.32)*ph2*.62+exp(-od*.09)*.0795*.34)*mix(1.,1.-exp(-dn*70.),.35)*farShadow(p);
          vec3 a=mix(amb2,amb,.25+.75*h)*(.5+.5*exp(-od*.12))*.85+uLightning*vec3(.6,.7,1.)*.6;vec3 S=(e*3.1+a);float tr=exp(-dn*st);vec3 c=S*(1.-tr);
          vec3 cc=aerial(S,p,d,t);L+=T*cc*(1.-tr);md+=t*T*(1.-tr);mw+=T*(1.-tr);T*=tr;t+=st;}else t+=st*1.35;}}}
  vec4 r=vec4(L,T);
  // 时间重投影
  float dd=mw>.05?md/mw:min(dist,1500.);vec4 pc=uPrevVP*vec4(uCam+d*dd,1.);vec2 pu=pc.xy/pc.w*.5+.5;if(uHk>0.&&pc.w>0.&&all(greaterThan(pu,vec2(0.)))&&all(lessThan(pu,vec2(1.)))){vec4 h=textureLod(tHist,pu,0.);if(h.a>=0.&&!any(isnan(h)))r=mix(r,h,uHk*(1.-sat(abs(h.a-r.a)*.55-.25)));}
  if(any(isnan(r)))r=vec4(0,0,0,1);gl_FragColor=r;}`;
const VOLUP_FS = /* glsl */`varying vec2 vUv;uniform sampler2D t;uniform highp sampler2D tDep;uniform vec4 uRes;uniform vec2 uNF;
float lz(float z){return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));}
void main(){float z=lz(textureLod(tDep,vUv,0.).r);vec4 s=vec4(0.);float w=0.;for(int i=0;i<4;i++){vec2 o=(vec2(i&1,i>>1)-.5)*uRes.zw;float q=lz(textureLod(tDep,vUv+o,0.).r);float k=1./(abs(q-z)/z*20.+.02);s+=textureLod(t,vUv+o,0.)*k;w+=k;}gl_FragColor=s/w;}`;

const TAA_FS = /* glsl */`varying vec2 vUv;uniform sampler2D tCol,tHist;uniform highp sampler2D tDep;uniform mat4 uInvVP,uPrevVP;uniform vec4 uRes,uOut;uniform vec2 uJit;uniform float uK;uniform vec3 uCam,uPD;uniform sampler2D tEx;
vec3 yc(vec3 c){c=c/(1.+max(c.r,max(c.g,c.b)));return vec3(.25*c.r+.5*c.g+.25*c.b,.5*c.r-.5*c.b,-.25*c.r+.5*c.g-.25*c.b);}
vec3 rg(vec3 c){float t=c.x-c.z;c=vec3(t+c.y,c.x+c.z,t-c.y);c=max(c,0.);return c/max(1e-4,1.-max(c.r,max(c.g,c.b)));}
vec3 hist(vec2 uv){vec2 p=uv*uOut.xy,c=floor(p-.5)+.5,f=p-c,f2=f*f,f3=f2*f;vec2 w0=-.5*f3+f2-.5*f,w1=1.5*f3-2.5*f2+1.,w2=-1.5*f3+2.*f2+.5*f,w3=.5*f3-.5*f2,w12=w1+w2,t0=(c-1.)*uOut.zw,t3=(c+2.)*uOut.zw,t12=(c+w2/w12)*uOut.zw;
  vec4 r=vec4(textureLod(tHist,vec2(t12.x,t0.y),0.).rgb,1.)*w12.x*w0.y+vec4(textureLod(tHist,vec2(t0.x,t12.y),0.).rgb,1.)*w0.x*w12.y+vec4(textureLod(tHist,t12,0.).rgb,1.)*w12.x*w12.y+vec4(textureLod(tHist,vec2(t3.x,t12.y),0.).rgb,1.)*w3.x*w12.y+vec4(textureLod(tHist,vec2(t12.x,t3.y),0.).rgb,1.)*w12.x*w3.y;return max(r.rgb/r.a,0.);}
void main(){float ex=clamp(.36/pow(max(textureLod(tEx,vec2(.5),0.).r,.0035),.82),.05,40.);vec2 px=vUv*uRes.xy,ip=floor(px)+.5;vec3 m=vec3(0.),m2=vec3(0.),cur=vec3(0.);float ws=0.,zb=1.,dy=0.;vec2 zo=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 q=(ip+vec2(i,j))*uRes.zw;vec4 c4=textureLod(tCol,q,0.);if(i==0&&j==0)dy=step(1.5,c4.a);vec3 c=yc(max(c4.rgb,0.)*ex);m+=c;m2+=c*c;vec2 dl=(ip+vec2(i,j))-uJit*.5*uRes.xy-px;float w=exp(-dot(dl,dl)*2.2);cur+=c*w;ws+=w;float z=textureLod(tDep,q,0.).r;if(z<zb){zb=z;zo=vec2(i,j);}}
  cur/=ws;m/=9.;m2/=9.;vec3 sd=sqrt(max(m2-m*m,0.));
  vec4 w=uInvVP*vec4(vUv*2.-1.,zb*2.-1.,1.);vec3 P=w.xyz/w.w-uPD*dy;vec4 pc=uPrevVP*vec4(P,1.);vec2 pu=pc.xy/pc.w*.5+.5;
  if(uK<=0.||any(lessThan(pu,vec2(0.)))||any(greaterThan(pu,vec2(1.)))||pc.w<=0.){gl_FragColor=vec4(rg(cur)/ex,1.);return;}
  vec3 h=yc(hist(pu)*ex);vec3 e=sd*1.35+.0015;vec3 v=(h-m)/e;float mv=max(abs(v.x),max(abs(v.y),abs(v.z)));if(mv>1.)h=m+(h-m)/mv;
  float vel=length((pu-vUv)*uOut.xy);float k=mix(uK,.80,clamp(vel/40.,0.,1.));k=mix(k,.78,dy);vec3 r=mix(cur,h,k);vec3 o=rg(r)/ex;if(any(isnan(o)))o=vec3(0.);gl_FragColor=vec4(o,1.);}`;

const DOF_FS = NOISE + /* glsl */`varying vec2 vUv;uniform sampler2D tCol;uniform highp sampler2D tDep;uniform vec2 uNF;uniform vec4 uD,uOut;uniform float uFrame;
float lz(vec2 u){float z=textureLod(tDep,u,0.).r;return uNF.x*uNF.y/(uNF.y-z*(uNF.y-uNF.x));}float coc(float z){return clamp((z-uD.x)/z*uD.y,-uD.z,uD.z);}
void main(){float z=lz(vUv),c=coc(z);vec3 s=textureLod(tCol,vUv,0.).rgb;float w=1.;float a0=ign(gl_FragCoord.xy)*6.28;for(int i=0;i<40;i++){float r=sqrt((float(i)+.5)/40.)*uD.z,a=a0+float(i)*2.39996;vec2 u=vUv+vec2(cos(a),sin(a))*r*uOut.zw;float q=coc(lz(u));float cc=q>c?min(abs(q),abs(c)*1.6+.5):abs(q);float k=smoothstep(r-1.,r+1.,cc);vec3 t=textureLod(tCol,u,0.).rgb;s+=t*k*(1.+min(dot(t,vec3(.2)),2.));w+=k*(1.+min(dot(t,vec3(.2)),2.));}gl_FragColor=vec4(s/w,1.);}`;
const DN_FS = `varying vec2 vUv;uniform sampler2D t;uniform vec4 uRes;uniform float uFirst;vec3 s(vec2 o){vec3 c=textureLod(t,vUv+o*uRes.zw,0.).rgb;return min(c,vec3(400.));}void main(){vec3 a=s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)),b=s(vec2(-2,-2))+s(vec2(2,-2))+s(vec2(-2,2))+s(vec2(2,2)),c=s(vec2(0,-2))+s(vec2(0,2))+s(vec2(-2,0))+s(vec2(2,0));vec3 r=a*.125+b*.03125+c*.0625+s(vec2(0.))*.125;gl_FragColor=vec4(any(isnan(r))?vec3(0.):r,1.);}`;
const UP_FS = `varying vec2 vUv;uniform sampler2D t,tB;uniform vec4 uRes;uniform float uW;void main(){vec3 s=vec3(0.);vec2 e=uRes.zw;s+=textureLod(t,vUv,0.).rgb*4.;s+=(textureLod(t,vUv+vec2(e.x,0),0.).rgb+textureLod(t,vUv-vec2(e.x,0),0.).rgb+textureLod(t,vUv+vec2(0,e.y),0.).rgb+textureLod(t,vUv-vec2(0,e.y),0.).rgb)*2.;s+=textureLod(t,vUv+e,0.).rgb+textureLod(t,vUv-e,0.).rgb+textureLod(t,vUv+vec2(e.x,-e.y),0.).rgb+textureLod(t,vUv+vec2(-e.x,e.y),0.).rgb;gl_FragColor=vec4(mix(textureLod(tB,vUv,0.).rgb,s/16.,uW),1.);}`;
const EXP_FS = `varying vec2 vUv;uniform sampler2D t,tP;uniform vec4 uE;void main(){float s=0.,w=0.;for(int j=0;j<10;j++)for(int i=0;i<10;i++){vec2 u=(vec2(i,j)+.5)/10.;float k=exp(-dot(u-vec2(.5,.45),u-vec2(.5,.45))*5.);float l=dot(textureLod(t,u,0.).rgb,vec3(.2126,.7152,.0722));s+=log2(max(l,1e-4))*k;w+=k;}float a=exp2(s/w);float p=textureLod(tP,vec2(.5),0.).r;if(!(p>0.)||uE.w>.5)p=a;gl_FragColor=vec4(p+(a-p)*(1.-exp(-uE.x*(a>p?2.2:1.1))),0.,0.,1.);}`;
const FIN_FS = NOISE + /* glsl */`varying vec2 vUv;uniform sampler2D tCol,tBl,tEx;uniform vec4 uOut,uFx,uFx2,uGr;uniform float uTime,uEV,uSharp;
vec3 agx(vec3 v){const mat3 m=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);v=m*v;v=clamp(log2(max(v,1e-10)),-12.47393,4.026069);v=(v+12.47393)/(4.026069+12.47393);vec3 x2=v*v,x4=x2*x2;v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;return v;}
vec3 agxE(vec3 v){const mat3 m=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);return m*v;}
void main(){vec2 uv=vUv,c=uv-.5;float hyp=uFx.z;if(hyp>0.){uv+=c*sin(uTime*1.3)*.012*hyp;uv.x+=sin(uv.y*9.+uTime*1.7)*.0025*hyp;}
  vec3 a=textureLod(tCol,uv,0.).rgb;if(uSharp>0.){vec2 e=uOut.zw;
#define TM(o) (q=textureLod(tCol,uv+o,0.).rgb,q/(1.+max(q.r,max(q.g,q.b))))
    vec3 q,c0=a/(1.+max(a.r,max(a.g,a.b))),n=TM(vec2(0,e.y)),s=TM(vec2(0,-e.y)),l=TM(vec2(-e.x,0)),r=TM(vec2(e.x,0));vec3 mn=min(c0,min(min(n,s),min(l,r))),mx=max(c0,max(max(n,s),max(l,r)));float am=sqrt(sat(min(mn.g,1.-mx.g)/max(mx.g,1e-4)));float w=-am*uSharp*.2;c0=clamp((c0+(n+s+l+r)*w)/(1.+4.*w),mn,mx);a=c0/max(1.-max(c0.r,max(c0.g,c0.b)),2e-3);}
  if(hyp>0.){a.r=mix(a.r,textureLod(tCol,uv+c*.012*hyp,0.).r,.8);a.b=mix(a.b,textureLod(tCol,uv-c*.012*hyp,0.).b,.8);}
  vec3 b=textureLod(tBl,uv,0.).rgb;a=mix(a,b,.055+uGr.w);
  float av=textureLod(tEx,vec2(.5),0.).r;float ex=.36/pow(max(av,.0035),.82)*uEV;ex=clamp(ex,.05,30.);a*=ex;
  float g0=dot(a,vec3(.2126,.7152,.0722));a=mix(vec3(g0),a,1.+uGr.y);a*=mix(vec3(1.),vec3(1.05,1.,.93),uGr.x);
  a=agx(a);float lm=dot(a,vec3(.2126,.7152,.0722));a=pow(max(a,0.),vec3(1.14));a=lm+(a-lm)*1.0;a=mix(vec3(dot(a,vec3(.2126,.7152,.0722))),a,1.25);a=sat(agxE(a));
  float r=length(c*vec2(1.,.8));
  float fr=uFx.x;if(fr>0.){float n=fbmv(uv*vec2(uOut.x/uOut.y,1.)*7.)*.6+abs(vn2(uv*60.)-.5)*.5;float f=smoothstep(.75-fr*.35,1.0,r*1.25+n*.38*fr);a=mix(a,vec3(.78,.86,.95)*(.7+.4*n),f*.65*fr);a=mix(a,vec3(lm)*vec3(.86,.95,1.08),fr*.35);}
  float hu=uFx.y;if(hu>0.)a=mix(a,vec3(.42,.02,.02),smoothstep(.25,.75,r)*hu*.75);
  float lo=uFx.w;if(lo>0.){a=mix(a,vec3(lm),lo*.7);a*=1.-smoothstep(.2,.7,r)*lo*.85;}
  if(uGr.z>.5&&uGr.z<1.5){a=pow(a,vec3(.95,1.,1.08))*vec3(1.03,1.,.95)+vec3(.02,.015,.03);}else if(uGr.z>1.5&&uGr.z<2.5){a=vec3(pow(dot(a,vec3(.3,.6,.1)),1.12))*1.06;}else if(uGr.z>2.5){a=mix(a,a*vec3(1.12,1.,.82),.8);}
  a*=1.-smoothstep(.3,.95,r)*.30;a+=(h12(gl_FragCoord.xy+fract(uTime)*417.)-.5)*.018;a*=1.-uFx2.x;gl_FragColor=vec4(a,1.);}`;

export class Gfx {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', depth: false, stencil: false, alpha: false });
    r.autoClear = false; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.info.autoReset = false; r.shadowMap.enabled = false; r.debug.checkShaderErrors = /dev|debug/.test(location.search);
    const v3 = () => new THREE.Vector3(), m4 = () => new THREE.Matrix4(), v4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w);
    this.U = {
      uTime: { value: 0 }, uFrame: { value: 0 }, uCam: { value: v3() }, uSunDir: { value: v3() }, uSunCol: { value: v3() }, uSH: { value: [...Array(9)].map(v3) }, uSnowLine: { value: 600 }, uWet: { value: 0 },
      tSh0: { value: null }, tSh1: { value: null }, tSh2: { value: null }, uShM: { value: [m4(), m4(), m4()] }, uShS: { value: v4(18, 85, 380, 0) }, tFarSh: { value: null },
      uPL: { value: [v4(), v4(), v4(), v4()] }, uPLc: { value: [v3(), v3(), v3(), v3()] }, uLampP: { value: v3() }, uLampD: { value: v3() }, uLampC: { value: v3() }, uLightning: { value: 0 },
      tSky: { value: null }, uNight: { value: v4() }, uDisk: { value: v3() }, uDiskCol: { value: v3() }, uStar: { value: v4() }, uAur: { value: 0 }, uCirrus: { value: 0.5 },
      uFog: { value: v4(0.00004, 0, 60, 0.5) }, uAer: { value: v4(1, 0, 0, 0) }, uCl: { value: v4(900, 1250, 0.4, 0.02) }, uCl2: { value: v4(0.5, 900, 0, 0) }, uWindO: { value: v3() }, uWind: { value: v4(1, 0, 0.2, 0) },
      tHeight: { value: null }, tFar: { value: null }, tMask: { value: null }, tDetail: { value: null }, tNorm: { value: null }, tFarNorm: { value: null }, tNoise: { value: null }, tVol: { value: null }, tAlb: { value: null }, tNrm: { value: null }, tPrints: { value: null }, uPrints: { value: v4() },
      uInvVP: { value: m4() }, uPrevVP: { value: m4() }, tScene: { value: null }, tDep: { value: null }, uRes: { value: v4() },
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera(); this.qs.matrixWorldAutoUpdate = false;
    this.scene = new THREE.Scene(); this.water = new THREE.Scene(); this.parts = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.12, 60000);
    this.sky = new Sky(this, this.U);
    this.VP = m4(); this.jit = new THREE.Vector2(); this.frame = 0; this.hist = 0; this.scale = 1; this.maxPR = 1.5;
    this.q = { ao: true, vol: 0.5, steps: 40, shadow: 2048, rays: 1 };
    this.ev = 1; this.dof = v4(10, 0, 14, 0); this.fx = v4(); this.fx2 = v4(); this.grade = v4(0, 0, 0, 0); this.sharp = 0.6;
    this.shadowCams = [0, 1, 2].map(() => new THREE.OrthographicCamera()); this.buildPasses(); this.buildShadows();
    this.rayK = 1e-4; this.casters = [];
  }
  mat(vs, fs, uniforms = {}, opt = {}) { return new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: Object.assign({}, this.U, uniforms), ...opt }); }
  pass(fs, uniforms = {}, opt = {}) { return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...opt }); }
  draw(mat, target, layer = 0) { this.quad.material = mat; this.r.setRenderTarget(target, layer); this.r.render(this.qs, this.qc); }
  rt(w, h, o = {}) { return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o }); }
  buildShadows() {
    this.shRT?.forEach(t => { t.depthTexture.dispose(); t.dispose(); });
    this.shRT = [0, 1, 2].map((i) => { const s = this.q.shadow, d = new THREE.DepthTexture(s, s, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; const t = new THREE.WebGLRenderTarget(s, s, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: d, depthBuffer: true }); this.U['tSh' + i].value = d; return t; });
  }
  buildPasses() {
    const U = this.U, P = (fs, u = {}, o) => this.pass(fs, Object.assign({}, U, u), o), v = (x) => ({ value: x }), V4 = () => new THREE.Vector4();
    this.mAO = P(AO_FS, { uInvP: v(new THREE.Matrix4()), uRes: v(V4()), uF: U.uFrame, uPS: v(1) }); this.mAOB = P(AOB_FS, { t: v(null), uRes: v(V4()) });
    this.mComp = P(COMP_FS, { tCol: v(null), tAO: v(null), uAOk: v(1) });
    this.mVol = P(VOL_FS, { tHist: v(null), uHk: v(0), uStepsC: v(40), uRays: v(1) });
    this.mVolUp = P(VOLUP_FS, { t: v(null), uRes: v(V4()), uNF: v(new THREE.Vector2(0.12, 60000)) }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.mTAA = P(TAA_FS, { tCol: v(null), tHist: v(null), uOut: v(V4()), uJit: v(this.jit), uK: v(0.93), uPD: v(this.pd = new THREE.Vector3()), tEx: v(null) });
    this.mDOF = P(DOF_FS, { tCol: v(null), uNF: v(new THREE.Vector2(0.12, 60000)), uD: v(this.dof), uOut: v(V4()) });
    this.mDn = P(DN_FS, { t: v(null), uRes: v(V4()), uFirst: v(0) }); this.mUp = P(UP_FS, { t: v(null), tB: v(null), uRes: v(V4()), uW: v(0.62) });
    this.mExp = P(EXP_FS, { t: v(null), tP: v(null), uE: v(V4()) });
    this.mFin = P(FIN_FS, { tCol: v(null), tBl: v(null), tEx: v(null), uOut: v(V4()), uFx: v(this.fx), uFx2: v(this.fx2), uGr: v(this.grade), uEV: v(1), uSharp: v(0.6) });
    this.exp = [this.rt(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), this.rt(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })];
  }
  resize(w, h, pr) {
    this.w = w; this.h = h; this.pr = pr; this.r.setPixelRatio(pr); this.r.setSize(w, h, false);
    const W = Math.round(w * pr), H = Math.round(h * pr), iw = Math.max(2, Math.round(W * this.scale)), ih = Math.max(2, Math.round(H * this.scale)); this.W = W; this.H = H; this.iw = iw; this.ih = ih;
    for (const k of ['main', 'ao', 'ao2', 'comp', 'dofRT']) this[k]?.dispose(); [...(this.vol || []), ...(this.taa || []), ...(this.bl || []), ...(this.bu || [])].forEach(t => t.dispose()); this.main?.depthTexture?.dispose();
    const dt = new THREE.DepthTexture(iw, ih, THREE.FloatType); dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.main = this.rt(iw, ih, { depthBuffer: true, depthTexture: dt, minFilter: THREE.LinearFilter }); this.U.tDep.value = dt; this.U.tScene.value = this.main.texture; this.U.uRes.value.set(iw, ih, 1 / iw, 1 / ih);
    const hw = iw >> 1, hh = ih >> 1; this.ao = this.rt(hw, hh); this.ao2 = this.rt(hw, hh); this.comp = this.rt(iw, ih);
    const vw = (iw * this.q.vol) | 0, vh = (ih * this.q.vol) | 0; this.vol = [this.rt(vw, vh), this.rt(vw, vh)]; this.taa = [this.rt(W, H), this.rt(W, H)]; this.dofRT = this.rt(W, H);
    this.bl = []; this.bu = []; let bw = W >> 1, bh = H >> 1; for (let i = 0; i < 7 && bw > 6 && bh > 6; i++) { this.bl.push(this.rt(bw, bh)); this.bu.push(this.rt(bw, bh)); bw >>= 1; bh >>= 1; }
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.hist = 0;
  }
  /* 阴影：各级联独立投影，材质换成 depthMat */
  shadows(casters) {
    const U = this.U, d = U.uSunDir.value, cam = this.cam, f = new THREE.Vector3(), c = new THREE.Vector3(), up = Math.abs(d.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    cam.getWorldDirection(f); const S = [U.uShS.value.x, U.uShS.value.y, U.uShS.value.z], full = this.hist < 4; const r = this.r;
    for (let i = 0; i < 3; i++) {
      if (!full && ((i === 1 && this.frame % 2) || (i === 2 && this.frame % 4 !== 1))) continue;
      const R = S[i] * 0.62, sc = this.shadowCams[i]; c.copy(cam.position).addScaledVector(f, S[i] * 0.45);
      sc.up.copy(up); sc.position.set(0, 0, 0); sc.lookAt(-d.x, -d.y, -d.z); sc.updateMatrixWorld(); const inv = sc.matrixWorld.clone().invert(); const tx = 2 * R / this.q.shadow; c.applyMatrix4(inv); c.x = Math.round(c.x / tx) * tx; c.y = Math.round(c.y / tx) * tx; c.applyMatrix4(sc.matrixWorld);
      const D = [140, 260, 700][i]; sc.position.copy(c).addScaledVector(d, D); sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 0; sc.far = D * 2; sc.updateProjectionMatrix(); sc.updateMatrixWorld();
      U.uShM.value[i].multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
      const sv = []; for (const m of this.casters) { const on = m.visible && (m.userData.cas === undefined || m.userData.cas >= i) && (m.userData.minCas === undefined || i >= m.userData.minCas); sv.push(m.material); if (on) m.material = m.userData.depthMat; else m.layers.disable(2); if (on) m.layers.enable(2); }
      sc.layers.set(2); this.onShadowPass?.(i); r.setRenderTarget(this.shRT[i]); r.clear(false, true, false); r.render(this.scene, sc);
      this.casters.forEach((m, k) => { m.material = sv[k]; });
    }
    this.onShadowPass?.(-1);
  }
  render(dt, casters) {
    const U = this.U, cam = this.cam, r = this.r, F = this.frame++; r.info.reset(); U.uTime.value += dt; U.uFrame.value = F % 64; U.uCam.value.copy(cam.position);
    cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.clearViewOffset(); cam.updateProjectionMatrix();
    const VP = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!this.hist) this.prevVP = VP.clone();
    U.uInvVP.value.copy(VP).invert(); U.uPrevVP.value.copy(this.prevVP);
    this.shadows();
    const hal = (i, b) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b); } return x; }; const n = 16; const jx = (hal(F % n + 1, 2) - 0.5) * 2 / this.iw, jy = (hal(F % n + 1, 3) - 0.5) * 2 / this.ih; this.jit.set(jx, jy);
    const e = cam.projectionMatrix.elements; e[8] -= jx; e[9] -= jy; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    r.setRenderTarget(this.main); r.setClearColor(0, 0); r.clear(true, true, false); r.render(this.scene, cam);
    // AO
    if (this.q.ao) { const u = this.mAO.uniforms; u.uInvP.value.copy(cam.projectionMatrixInverse); u.uRes.value.set(this.ao.width, this.ao.height, 1 / this.ao.width, 1 / this.ao.height); u.uPS.value = this.ao.height * 0.5 * e[5]; this.draw(this.mAO, this.ao); this.mAOB.uniforms.t.value = this.ao.texture; this.mAOB.uniforms.uRes.value.copy(u.uRes.value); this.draw(this.mAOB, this.ao2); }
    this.mComp.uniforms.tCol.value = this.main.texture; this.mComp.uniforms.tAO.value = this.ao2.texture; this.mComp.uniforms.uAOk.value = this.q.ao ? 1 : 0; this.draw(this.mComp, this.comp);
    r.render(this.water, cam);
    { const u = this.mVol.uniforms, a = this.vol[F & 1], b = this.vol[1 - (F & 1)]; u.tHist.value = b.texture; u.uHk.value = this.hist > 1 ? 0.9 : 0; u.uStepsC.value = this.q.steps; u.uRays.value = this.q.rays * this.rayK; this.draw(this.mVol, a); const k = this.mVolUp.uniforms; k.t.value = a.texture; k.uRes.value.set(a.width, a.height, 1 / a.width, 1 / a.height); this.draw(this.mVolUp, this.comp); }
    r.render(this.parts, cam);
    const cur = this.taa[F & 1], prev = this.taa[1 - (F & 1)]; { const u = this.mTAA.uniforms; u.tCol.value = this.comp.texture; u.tHist.value = prev.texture; u.uOut.value.set(this.W, this.H, 1 / this.W, 1 / this.H); u.uK.value = this.hist > 0 ? 0.93 : 0; u.tEx.value = this.exp[1 - (F & 1)].texture; this.draw(this.mTAA, cur); }
    let out = cur; if (this.dof.y > 0.01) { this.mDOF.uniforms.tCol.value = cur.texture; this.mDOF.uniforms.uOut.value.set(this.W, this.H, 1 / this.W, 1 / this.H); this.draw(this.mDOF, this.dofRT); out = this.dofRT; }
    let src = out; for (let i = 0; i < this.bl.length; i++) { const u = this.mDn.uniforms; u.t.value = src.texture; u.uRes.value.set(src.width, src.height, 1 / src.width, 1 / src.height); this.draw(this.mDn, this.bl[i]); src = this.bl[i]; }
    let up = this.bl[this.bl.length - 1]; for (let i = this.bl.length - 2; i >= 0; i--) { const u = this.mUp.uniforms; u.t.value = up.texture; u.tB.value = this.bl[i].texture; u.uRes.value.set(up.width, up.height, 1 / up.width, 1 / up.height); this.draw(this.mUp, this.bu[i]); up = this.bu[i]; }
    { const u = this.mExp.uniforms, a = this.exp[F & 1], b = this.exp[1 - (F & 1)]; u.t.value = this.bl[Math.min(4, this.bl.length - 1)].texture; u.tP.value = b.texture; u.uE.value.set(dt, 0, 0, this.hist < 2 ? 1 : 0); this.draw(this.mExp, a);
      const f = this.mFin.uniforms; f.tCol.value = out.texture; f.tBl.value = up.texture; f.tEx.value = a.texture; f.uOut.value.set(this.W, this.H, 1 / this.W, 1 / this.H); f.uEV.value = this.ev; f.uSharp.value = this.sharp; this.draw(this.mFin, null); }
    this.prevVP.copy(VP); this.hist++;
  }
}
