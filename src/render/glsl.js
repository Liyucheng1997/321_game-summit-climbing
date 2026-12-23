/* 共享 GLSL：噪声、地形采样、光照、积雪。所有材质拼接这些片段，保证光照一致。 */
export const NOISE = /* glsl */`
#define PI 3.14159265
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
vec3 h32(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.xxy+q.yzz)*q.zyx);}
float h13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y);}
float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbmv(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn2(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float sat(float x){return clamp(x,0.,1.);} vec3 sat(vec3 x){return clamp(x,0.,1.);}
`;

export const TERRAIN = /* glsl */`
uniform highp sampler2D tHeight,tFar; uniform sampler2D tMask,tDetail; uniform highp sampler2D tNorm,tFarNorm;
const float MAPS=4096., HNS=2048., FARS=49152., FNS=1024.;
vec4 bspW(float f,out float g0,out float g1,out float o0,out float o1){float f2=f*f,f3=f2*f;float a=(1.-f);float w0=a*a*a/6.,w1=(4.-6.*f2+3.*f3)/6.,w2=(1.+3.*f+3.*f2-3.*f3)/6.,w3=f3/6.;g0=w0+w1;g1=w2+w3;o0=w1/g0-1.;o1=w3/g1+1.;return vec4(w0,w1,w2,w3);}
float bicubic(highp sampler2D t,vec2 uv,float N){vec2 p=uv*N-.5,i=floor(p),f=p-i;float gx0,gx1,ox0,ox1,gy0,gy1,oy0,oy1;bspW(f.x,gx0,gx1,ox0,ox1);bspW(f.y,gy0,gy1,oy0,oy1);i+=.5;
  return gy0*(gx0*textureLod(t,(i+vec2(ox0,oy0))/N,0.).r+gx1*textureLod(t,(i+vec2(ox1,oy0))/N,0.).r)+gy1*(gx0*textureLod(t,(i+vec2(ox0,oy1))/N,0.).r+gx1*textureLod(t,(i+vec2(ox1,oy1))/N,0.).r);}
float edgeBlend(vec2 p){vec2 a=abs(p);return smoothstep(1880.,2030.,max(a.x,a.y));}
float heightFast(vec2 p){float e=edgeBlend(p);float n=textureLod(tHeight,p/MAPS+.5,0.).r;if(e<=0.)return n;return mix(n,textureLod(tFar,p/FARS+.5,0.).r,e);}
float detailH(vec2 p){vec4 m=textureLod(tMask,p/MAPS+.5,0.);vec2 d=textureLod(tDetail,p/14.,0.).rg+textureLod(tDetail,p/4.7+.37,0.).rg*vec2(.42,.5);return mix(d.g*.7,d.r*1.1,m.g)*(1.-m.r*.85);}
float heightBase(vec2 p){float e=edgeBlend(p);if(e<=0.)return bicubic(tHeight,p/MAPS+.5,HNS);float f=bicubic(tFar,p/FARS+.5,FNS);return e>=1.?f:mix(bicubic(tHeight,p/MAPS+.5,HNS),f,e);}
`;

export const LIGHT = /* glsl */`
uniform vec3 uSunDir,uSunCol,uSH[9],uCam; uniform float uTime,uFrame,uSnowLine,uWet;
uniform highp sampler2DShadow tSh0,tSh1,tSh2; uniform mat4 uShM[3]; uniform vec4 uShS; uniform sampler2D tFarSh;
uniform vec4 uPL[4]; uniform vec3 uPLc[4]; uniform vec3 uLampP,uLampD,uLampC;
uniform float uLightning;
vec3 shIrr(vec3 n){return max(vec3(0.),uSH[0]*.886227+2.*.511664*(uSH[1]*n.y+uSH[2]*n.z+uSH[3]*n.x)+2.*.429043*(uSH[4]*n.x*n.y+uSH[5]*n.y*n.z+uSH[7]*n.x*n.z)+uSH[6]*(.743125*n.z*n.z-.247708)+.429043*uSH[8]*(n.x*n.x-n.y*n.y));}
float shTap(highp sampler2DShadow t,mat4 M,vec3 P,float r,float bias){vec4 q=M*vec4(P,1.);vec3 c=q.xyz*.5+.5;if(any(lessThan(c,vec3(.002)))||any(greaterThan(c,vec3(.998))))return -1.;c.z-=bias;float a=ign(gl_FragCoord.xy+fract(uFrame*.61803)*vec2(47.,17.))*6.2832,s=0.;for(int i=0;i<8;i++){float R=sqrt((float(i)+.5)/8.)*r;float th=a+float(i)*2.39996;s+=texture(t,vec3(c.xy+vec2(cos(th),sin(th))*R,c.z));}return s/8.;}
float farShadow(vec3 P){vec2 a=abs(P.xz);if(max(a.x,a.y)>2040.)return 1.;vec2 s=textureLod(tFarSh,P.xz/4096.+.5,0.).rg;return smoothstep(s.r-s.g*.8-.6,s.r+s.g*.8-.2,P.y);}
float sunShadow(vec3 P,vec3 N){float d=distance(P,uCam);float f=farShadow(P);if(f<=.001)return 0.;vec3 Q=P+N*.02;float s=-1.;
  if(d<uShS.x)s=shTap(tSh0,uShM[0],Q+N*.02,.0011,.00025);
  if(s<0.&&d<uShS.y)s=shTap(tSh1,uShM[1],Q+N*.09,.0008,.0003);
  if(s<0.&&d<uShS.z)s=shTap(tSh2,uShM[2],Q+N*.45,.0007,.0004);
  if(s<0.)s=1.;else s=mix(s,1.,smoothstep(uShS.z*.8,uShS.z,d));
  return s*f;}
float D_G(float a,float nh){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(PI*d*d+1e-6);}
float V_S(float a,float nl,float nv){float k=a*.5;return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k)+1e-4);}
vec3 brdf(vec3 N,vec3 V,vec3 L,vec3 alb,float ro,vec3 F0){vec3 H=normalize(V+L);float nl=sat(dot(N,L)),nv=abs(dot(N,V))+1e-3,nh=sat(dot(N,H)),vh=sat(dot(V,H)),a=max(ro*ro,.004);vec3 F=F0+(1.-F0)*pow(1.-vh,5.);return (alb/PI*(1.-F)+D_G(a,nh)*V_S(a,nl,nv)*F)*nl;}
/* sss: 透射（草叶、树叶、雪、布），返回 rgb + 环境光占比 */
vec4 shade(vec3 P,vec3 N,vec3 V,vec3 alb,float ro,float f0,float ao,vec3 sss,float shMul){
  float sh=sunShadow(P,N)*shMul; vec3 F0=vec3(f0);
  vec3 c=brdf(N,V,uSunDir,alb,ro,F0)*uSunCol*sh;
  float wl=sat(-dot(N,uSunDir)*.6+.4),fw=pow(sat(dot(-V,uSunDir)),4.);
  c+=sss*alb/PI*uSunCol*sh*(wl*.55+fw*1.6);
  vec3 amb=shIrr(N)*alb/PI; vec3 R=reflect(-V,N); float nv=sat(dot(N,V));
  vec2 ab=vec2(-1.04,1.04)*min((1.-ro)*(1.-ro),exp2(-9.28*nv))*(1.-ro)+vec2(-.0275*ro+.022,.0425-.04*ro+.0*nv);
  vec3 spec=shIrr(R)/PI*(F0*(1.-ro*.5)*.9+max(ab.x+ab.y,0.)*.35);
  vec3 a=(amb+spec*mix(1.,ao,.8))*ao; 
  a+=uLightning*vec3(.55,.62,.9)*alb*(.5+.5*N.y);
  vec3 pl=vec3(0.);
  for(int i=0;i<4;i++){if(uPL[i].w<=0.)continue;vec3 l=uPL[i].xyz-P;float d2=dot(l,l),r=uPL[i].w;if(d2>r*r)continue;float at=pow(sat(1.-d2*d2/(r*r*r*r)),2.)/(d2+.35);l*=inversesqrt(d2);pl+=(brdf(N,V,l,alb,ro,F0)+sss*alb/PI*.3*sat(.5-dot(N,l)*.5))*uPLc[i]*at;}
  if(uLampC.x>0.){vec3 l=uLampP-P;float d2=dot(l,l);l*=inversesqrt(d2);float cs=dot(-l,uLampD);float sp=smoothstep(.72,.97,cs)*.75+smoothstep(.45,.9,cs)*.25;pl+=brdf(N,V,l,alb,ro,F0)*uLampC*sp/(d2*.6+1.5);}
  vec3 tot=c+a+pl; float lum=dot(tot,vec3(.3,.6,.1)),la=dot(a,vec3(.3,.6,.1));
  return vec4(tot,sat(la/max(lum,1e-5)));
}
`;

export const SURF = /* glsl */`
uniform highp sampler2DArray tAlb,tNrm; uniform sampler2D tNoise;
#define L_ROCK 0.
#define L_SCREE 1.
#define L_GRASS 2.
#define L_FOREST 3.
#define L_SNOW 4.
#define L_ICE 5.
#define L_DIRT 6.
#define L_BARK 7.
#define L_CLOTH 8.
#define L_WOOD 9.
struct S{vec3 a;float h;vec3 n;float r;float ao;};
S smp(vec2 uv,float l){vec4 a=texture(tAlb,vec3(uv,l)),n=texture(tNrm,vec3(uv,l));S s;s.a=a.rgb*a.rgb;s.h=a.a;vec2 q=n.xy*2.-1.;s.n=vec3(q,sqrt(max(.05,1.-dot(q,q))));s.r=n.z;s.ao=n.w;return s;}
S mixS(S a,S b,float t){a.a=mix(a.a,b.a,t);a.h=mix(a.h,b.h,t);a.n=mix(a.n,b.n,t);a.r=mix(a.r,b.r,t);a.ao=mix(a.ao,b.ao,t);return a;}
/* 三平面映射，返回世界空间法线 */
S triS(vec3 P,vec3 N,float sc,float l){vec3 w=pow(abs(N),vec3(5.));w/=w.x+w.y+w.z;S r;r.a=vec3(0.);r.h=0.;r.n=vec3(0.);r.r=0.;r.ao=0.;
  vec3 g=vec3(0.);
  if(w.x>.02){S s=smp(P.zy*sc,l);r.a+=s.a*w.x;r.h+=s.h*w.x;r.r+=s.r*w.x;r.ao+=s.ao*w.x;g+=vec3(0.,s.n.y,s.n.x)*w.x;}
  if(w.y>.02){S s=smp(P.xz*sc,l);r.a+=s.a*w.y;r.h+=s.h*w.y;r.r+=s.r*w.y;r.ao+=s.ao*w.y;g+=vec3(s.n.x,0.,s.n.y)*w.y;}
  if(w.z>.02){S s=smp(P.xy*sc,l);r.a+=s.a*w.z;r.h+=s.h*w.z;r.r+=s.r*w.z;r.ao+=s.ao*w.z;g+=vec3(s.n.x,s.n.y,0.)*w.z;}
  r.n=g;return r;}
/* 岩石：多尺度花岗岩 + 水渍、地衣、层理 */
S rockS(vec3 P,vec3 N,float dist,out vec3 Nw){
  S a=triS(P,N,.23,L_ROCK); S b=triS(P+7.3,N,.041,L_ROCK); 
  float k=smoothstep(20.,160.,dist); S r=a; r.a=mix(a.a,b.a,.35+.45*k); r.h=mix(a.h,b.h,.4); r.ao=a.ao*mix(1.,b.ao,.8);
  Nw=normalize(N+a.n*mix(1.1,.35,k)+b.n*1.0);
  vec4 m=texture(tNoise,P.xz*.006+P.y*.0041),m2=texture(tNoise,vec2(P.x+P.z,P.y*.22)*.021);
  float tone=.72+.62*m.r; r.a*=tone; r.a=mix(r.a,r.a*vec3(1.16,1.0,.82),smoothstep(.45,.75,m.g)*.8);
  float streak=smoothstep(.52,.78,m2.b)*(1.-abs(N.y)); r.a*=mix(1.,.5,streak*.75);
  float lich=smoothstep(.55,.72,texture(tNoise,P.xy*.09+P.z*.07).a)*smoothstep(.3,.6,m.b)*.45; r.a=mix(r.a,vec3(.17,.17,.085)*(.6+r.h),lich*(1.-smoothstep(650.,850.,P.y)));
  return r;}
/* 森林覆盖：与 CPU 端树木播种使用同一函数 */
float forestD(vec3 P,float slope,float clr){float a=textureLod(tNoise,P.xz*.0016,0.).b,b=textureLod(tNoise,P.xz*.0071,0.).g;return smoothstep(.40,.54,a*.75+b*.25+smoothstep(700.,1100.,abs(P.x))*.10)*(1.-smoothstep(255.,345.,P.y+(b-.5)*110.))*(1.-smoothstep(.30,.42,slope))*(1.-clr)*smoothstep(1.2,4.,P.y);}
float snowCover(vec3 P,vec3 N,float h){float n=texture(tNoise,P.xz*.004).r-.5+(texture(tNoise,P.xz*.031).g-.5)*.5;float line=uSnowLine+n*190.;float amt=smoothstep(line-70.,line+130.,P.y);float need=mix(1.05,.36,amt);return smoothstep(need-.06,need+.10,N.y+(h-.5)*.16+n*.1)*smoothstep(0.02,.2,amt);}
vec4 snowS(vec3 P,vec3 V,float dist,inout vec3 N){S s=smp(P.xz*.21,L_SNOW),t=smp(P.xz*.017,L_SNOW);float k=1.-smoothstep(12.,90.,dist);N=normalize(N+vec3(s.n.x,0.,s.n.y)*.30*k+vec3(t.n.x,0.,t.n.y)*.32);
  vec3 gl=h32(floor(P.xz*90.)+floor(P.y*40.));float sp=step(.985,gl.x)*pow(sat(dot(normalize(gl*2.-1.+N*1.2),normalize(uSunDir+V))),60.)*k;
  return vec4(vec3(.80,.835,.88)*(.93+.1*s.h),sp);}
`;
