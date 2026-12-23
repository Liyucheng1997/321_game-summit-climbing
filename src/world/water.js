/* 湖面：高度图光线步进反射 + 场景折射 + 深度吸收 */
import * as THREE from 'three';
import { NOISE, TERRAIN, LIGHT, SURF } from '../render/glsl.js';
import { SKYFN } from '../render/sky.js';
import { AERIAL } from '../render/gfx.js';
export function makeWater(gfx) {
  const vs = `varying vec3 vP;void main(){vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;
  const fs = NOISE + TERRAIN + LIGHT + SURF + SKYFN + AERIAL + /* glsl */`varying vec3 vP;uniform sampler2D tScene;uniform highp sampler2D tDep;uniform mat4 uInvVP;uniform vec4 uRes,uWind;uniform vec3 uDisk,uDiskCol;
vec3 at(vec2 uv){float z=textureLod(tDep,uv,0.).r;vec4 q=uInvVP*vec4(uv*2.-1.,z*2.-1.,1.);return q.xyz/q.w;}
float wh(vec2 p){float t=uTime;return texture(tNoise,p*.021+vec2(t*.006,t*.004)).a*.6+texture(tNoise,p*.063-vec2(t*.013,-t*.009)).a*.28+texture(tNoise,p*.19+vec2(-t*.03,t*.024)).b*.12;}
void main(){vec2 uv=gl_FragCoord.xy*uRes.zw;vec3 Q=at(uv);vec3 V=vP-uCam;float d=length(V);V/=d;float ds=distance(Q,uCam);if(ds<d-.02)discard;
  float e=max(.07,d*.0035);float rough=.55+1.1*texture(tNoise,vP.xz*.0013+uTime*.0009).r;float h0=wh(vP.xz),hx=wh(vP.xz+vec2(e,0)),hz=wh(vP.xz+vec2(0,e));vec3 N=normalize(vec3(-(hx-h0)/e*.42*rough,1.,-(hz-h0)/e*.42*rough));N=normalize(mix(N,vec3(0,1,0),smoothstep(60.,900.,d)*.75));
  float th=ds-d;vec2 ru=uv+N.xz*vec2(.35,.5)*sat(th*.35)/(1.+d*.06);vec3 Qr=at(ru);if(distance(Qr,uCam)<d){ru=uv;Qr=Q;}float path=max(0.,distance(Qr,uCam)-d);vec3 ab=exp(-path*vec3(.42,.105,.085));
  vec3 body=(shIrr(vec3(0,1,0))/PI*.9+uSunCol*max(uSunDir.y,0.)*.10*farShadow(vP))*vec3(.018,.085,.092);vec3 refr=textureLod(tScene,ru,0.).rgb*ab+body*(1.-ab);
  vec3 R=reflect(V,N);R.y=abs(R.y)+.002;vec3 sky=skyLut(R);sky+=0.;vec3 rc=sky;float t=2.;vec3 p=vP;float hit=-1.;float py=0.;for(int i=0;i<56;i++){vec3 x=vP+R*t;float hh=heightFast(x.xz)+(x.y<330.?forestD(vec3(x.x,x.y,x.z),0.,0.)*7.*step(4.,x.y+3.):0.);float dy=x.y-hh;if(dy<0.){float k=py/(py-dy);hit=t-(1.-k)*max(2.,t*.08);break;}py=dy;if(x.y>1300.)break;t+=max(1.5,max(t*.07,dy*.35));if(t>7000.)break;}
  if(hit>0.){vec3 x=vP+R*hit;vec4 nt=textureLod(tNorm,x.xz/MAPS+.5,1.);vec3 n=normalize(vec3(nt.x,sqrt(max(.02,1.-dot(nt.xy,nt.xy))),nt.y));vec4 m=textureLod(tMask,x.xz/MAPS+.5,0.);float fo=forestD(x,1.-n.y,m.a);float rk=smoothstep(.26,.42,1.-n.y);vec3 al=mix(vec3(.10,.105,.045),vec3(.20,.19,.175),rk);al=mix(al,vec3(.02,.03,.015),fo);al=mix(al,vec3(.8),snowCover(x,n,.5));rc=al/PI*(shIrr(n)*nt.z+uSunCol*sat(dot(n,uSunDir))*farShadow(x));rc=aerial(rc,x,R,hit);}
  float F=.02+.98*pow(1.-sat(dot(-V,N)),5.);vec3 H=normalize(uSunDir-V);float sp=pow(sat(dot(N,H)),900.)*60.+pow(sat(dot(N,H)),120.)*1.2;vec3 c=mix(refr,rc,F)+uSunCol*sp*F*sunShadow(vP,vec3(0,1,0));
  float dep=vP.y-Q.y;float foam=smoothstep(.05,.005,dep+(h0-.5)*.10)*.22;c=mix(c,(shIrr(vec3(0,1,0))+uSunCol*.5)/PI*.5,foam*step(0.,dep));
  for(int i=0;i<4;i++){if(uPL[i].w<=0.)continue;vec3 l=normalize(uPL[i].xyz-vP);float s=pow(sat(dot(reflect(V,N),l)),180.);c+=uPLc[i]*s*.6/(1.+distance(uPL[i].xyz,vP));}
  c=aerial(c,vP,V,d);gl_FragColor=vec4(c,1.);}`;
  const g = new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, gfx.mat(vs, fs, {}, { depthTest: false, depthWrite: false })); m.frustumCulled = false; m.position.y = 0; return m;
}
