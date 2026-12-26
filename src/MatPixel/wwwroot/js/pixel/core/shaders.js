/* The programs of the graphics card (GLSL ES 3.00). Everything off screen has its top row first; colours are times alpha.
   The texture units are the same everywhere (UNITS). */
import { BLEND_GLSL } from './blend.js';
import { ADJUST_GLSL } from './adjust.js';

export const UNITS = { uTex: 0, uMask: 1, uBack: 2, uKeep: 3, uChoose: 4, uSheet: 5, uIndex: 6, uKeepSheet: 7, uKeepIndex: 8, uTable: 9, uAnts: 10 };

const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;precision highp isampler2D;\n';

// a rectangle of the picture (uTile) in a target, through a view
export const TILE_VS = `${HEAD}uniform vec4 uTile;uniform vec3 uView;uniform vec2 uTarget;out vec2 vUv;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);vUv=c;vec2 p=(uTile.xy+c*uTile.zw)*uView.x+uView.yz;gl_Position=vec4(p/uTarget*2.-1.,0.,1.);}`;

// one triangle over the whole target
export const FULL_VS = `${HEAD}void main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}`;

/* What a layer looks like at a pixel.
   uTex     its tile (uSource 0) or a finished picture of the size of the target (uSource 1: a group)
   uKeep    its mask
   uStroke  something is being drawn: 0 nothing, 1 paint on it, 2 rub out, 3 change the mask to uValue (or to the red of a gradient); how much says uMask (the brush) times uChoose (the selection) times uAmount
   uPaint   the paint: 0 a colour, 1 and 2 a gradient along or around uLine, 3 other pixels (a sheet) through the matrix uWarp: the average of what falls into a pixel
            when it gets smaller (uMost x uMost looks), a smooth curve between the pixels when not, or the nearest one (uCrisp)
   Below 100 % the mip levels, above it crisp pixels with a soft edge of one screen pixel. */
const AT = `uniform vec4 uTile;uniform vec3 uView;in vec2 vUv;out vec4 o;
vec4 at(sampler2D s){if(uView.x<1.)return texture(s,vUv,-.35);
vec2 p=vUv*uTile.zw,i=floor(p-.5)+.5,f=clamp((p-i-.5)*uView.x+.5,0.,1.);return textureLod(s,(i+f)/uTile.zw,0.);}
uniform sampler2D uTex,uKeep;uniform int uSource;uniform float uOpacity;
vec4 own(){return uSource==1?texelFetch(uTex,ivec2(gl_FragCoord.xy),0):at(uTex);}`;

const PLAIN = `${AT}float kept(){return at(uKeep).r;}vec4 layer(){return own()*(kept()*uOpacity);}`;

const DRAWN = `${AT}
uniform sampler2D uMask,uChoose;uniform sampler2DArray uSheet,uKeepSheet;uniform isampler2D uIndex,uKeepIndex;
uniform int uStroke,uPaint,uMost;uniform bool uKeepMoves,uCrisp;uniform vec4 uA,uB,uLine;uniform float uAmount,uValue,uKeepRest;uniform mat3 uWarp;uniform ivec2 uSize;
vec4 dot4(sampler2DArray s,isampler2D k,ivec2 p,vec4 rest){if(p.x<0||p.y<0||p.x>=uSize.x||p.y>=uSize.y)return rest;
int l=texelFetch(k,p>>9,0).r;return l<0?rest:texelFetch(s,ivec3(p&511,l),0);}
vec4 between(sampler2DArray s,isampler2D k,vec2 q,vec4 rest){q-=.5;vec2 i=floor(q),f=q-i;ivec2 a=ivec2(i);
return mix(mix(dot4(s,k,a,rest),dot4(s,k,a+ivec2(1,0),rest),f.x),mix(dot4(s,k,a+ivec2(0,1),rest),dot4(s,k,a+1,rest),f.x),f.y);}
vec4 curve(float t){return vec4(((-.5*t+1.)*t-.5)*t,(1.5*t-2.5)*t*t+1.,((-1.5*t+2.)*t+.5)*t,(.5*t-.5)*t*t);}
vec4 sharp(sampler2DArray s,isampler2D k,vec2 q,vec4 rest){if(uCrisp)return dot4(s,k,ivec2(floor(q)),rest);q-=.5;vec2 i=floor(q),f=q-i;ivec2 a=ivec2(i);
if(dot(f,f)<1e-8)return dot4(s,k,a,rest);vec4 x=curve(f.x),y=curve(f.y),sum=vec4(0.);
for(int n=0;n<4;n++){vec4 r=vec4(0.);for(int m=0;m<4;m++)r+=dot4(s,k,a+ivec2(m-1,n-1),rest)*x[m];sum+=r*y[n];}
sum/=max(sum.a,1.);sum.a=max(sum.a,0.);return vec4(clamp(sum.rgb,vec3(0.),vec3(sum.a)),sum.a);}
vec4 warped(sampler2DArray s,isampler2D k,vec2 p,vec4 rest){float d=uView.x<1.?1./uView.x:1.;
vec3 a=uWarp*vec3(p,1.);if(a.z<=1e-6)return rest;vec2 q=a.xy/a.z;
vec3 u=uWarp*vec3(p+vec2(d,0.),1.),v=uWarp*vec3(p+vec2(0.,d),1.);
int n=int(clamp(ceil(max(length(u.xy/u.z-q),length(v.xy/v.z-q))-.01),1.,float(uMost)));if(n==1||uCrisp)return sharp(s,k,q,rest);
vec4 sum=vec4(0.);for(int y=0;y<n;y++)for(int x=0;x<n;x++){vec3 h=uWarp*vec3(p+((vec2(x,y)+.5)/float(n)-.5)*d,1.);sum+=h.z<=1e-6?rest:between(s,k,h.xy/h.z,rest);}
return sum/float(n*n);}
vec2 place(){vec2 p=uTile.xy+vUv*uTile.zw;return uView.x>1.?floor(p)+.5:p;}
vec4 paint(){if(uPaint==0)return vec4(uA.rgb*uA.a,uA.a);vec2 p=place();if(uPaint==3)return warped(uSheet,uIndex,p,vec4(0.));
vec2 d=uLine.zw-uLine.xy,e=p-uLine.xy;float q=max(dot(d,d),1e-6),t=clamp(uPaint==1?dot(e,d)/q:sqrt(dot(e,e)/q),0.,1.);
vec4 g=mix(vec4(uA.rgb*uA.a,uA.a),vec4(uB.rgb*uB.a,uB.a),t);
float n=fract(52.9829189*fract(dot(floor(p),vec2(.06711056,.00583715))))-.5;return vec4(clamp(g.rgb+n/255.,0.,g.a),g.a);}
float cover(){return at(uMask).r*at(uChoose).r*uAmount;}
float kept(){float k=uKeepMoves?warped(uKeepSheet,uKeepIndex,place(),vec4(uKeepRest)).r:at(uKeep).r;if(uStroke!=3)return k;float c=cover();
if(uPaint==0)return mix(k,uValue,c);vec4 g=paint()*c;return k*(1.-g.a)+g.r;}
vec4 layer(){vec4 c=own();if(uStroke==1){vec4 s=paint()*cover();c=s+c*(1.-s.a);}else if(uStroke==2)c*=1.-cover();return c*(kept()*uOpacity);}`;

const NORMAL = 'void main(){o=layer();}';
const BLEND = `uniform sampler2D uBack;uniform int uMode;${BLEND_GLSL}
void main(){vec4 s=layer(),b=texelFetch(uBack,ivec2(gl_FragCoord.xy),0);
vec3 cs=s.a>0.?s.rgb/s.a:vec3(0),cb=b.a>0.?b.rgb/b.a:vec3(0);
o=vec4((1.-b.a)*s.rgb+b.a*s.a*blend(uMode,cb,cs)+(1.-s.a)*b.rgb,s.a+b.a-s.a*b.a);}`;
// an adjustment changes what is below it
const ADJUST = `uniform sampler2D uBack;${ADJUST_GLSL}
void main(){vec4 b=texelFetch(uBack,ivec2(gl_FragCoord.xy),0);vec3 c=b.a>0.?min(b.rgb/b.a,1.):vec3(0);o=vec4(mix(b.rgb,adjusted(c)*b.a,kept()*uOpacity),b.a);}`;
// a group that lets its layers mix with what is below it, as a whole at less than all of it
const THROUGH = 'uniform sampler2D uBack;void main(){ivec2 p=ivec2(gl_FragCoord.xy);o=mix(texelFetch(uBack,p,0),texelFetch(uTex,p,0),kept()*uOpacity);}';
const KEPT = 'void main(){o=vec4(vec3(kept()),1.);}';

/** Every kind twice: for layers that only lie there, and for the one that is being drawn on. */
export const LAYER_FS = Object.fromEntries(Object.entries({ normal: NORMAL, blend: BLEND, adjust: ADJUST, through: THROUGH, kept: KEPT })
  .flatMap(([name, main]) => [[name, `${HEAD}${PLAIN}${main}`], [`${name}+`, `${HEAD}${DRAWN}${main}`]]));

// one piece of a stroke: the distance to its middle line (stroke.js, coverage())
export const PIECE_VS = `${HEAD}uniform vec4 uTile;layout(location=0)in vec3 aA;layout(location=1)in vec3 aB;out vec2 vP;flat out vec3 vA,vB;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);float r=max(aA.z,aB.z)+1.5;vP=mix(min(aA.xy,aB.xy)-r,max(aA.xy,aB.xy)+r,c);vA=aA;vB=aB;
gl_Position=vec4((vP-uTile.xy)/uTile.zw*2.-1.,0.,1.);}`;
export const PIECE_FS = `${HEAD}uniform float uHard;in vec2 vP;flat in vec3 vA,vB;out vec4 o;
void main(){vec2 d=vB.xy-vA.xy;float q=dot(d,d),t=q>0.?clamp(dot(vP-vA.xy,d)/q,0.,1.):0.,r=mix(vA.z,vB.z,t);
float w=max(1.,r*(1.-uHard)),k=clamp((r+.5-length(vP-vA.xy-d*t))/w,0.,1.);o=vec4(w>1.?k*k*(3.-2.*k):k);}`;

// the desk, the shadow of the picture on it, the chequers behind transparent pixels, the picture, the line around the selection
export const SCREEN_FS = `${HEAD}uniform sampler2D uTex,uAnts;uniform vec2 uTarget,uPicture;uniform vec3 uView,uDesk,uLight,uDark;uniform float uRatio,uTime;out vec4 o;
bool chosen(ivec2 p){return all(greaterThanEqual(p,ivec2(0)))&&all(lessThan(p,ivec2(uTarget)))&&texelFetch(uAnts,p,0).r>=.5;}
void main(){vec2 p=vec2(gl_FragCoord.x,uTarget.y-gl_FragCoord.y),lo=uView.yz,hi=lo+uPicture*uView.x;
if(uTime>=0.){ivec2 q=ivec2(p);int w=max(1,int(uRatio+.25));if(!chosen(q)&&(chosen(q+ivec2(w,0))||chosen(q-ivec2(w,0))||chosen(q+ivec2(0,w))||chosen(q-ivec2(0,w)))){
o=vec4(vec3(mod(floor((p.x+p.y)/uRatio+uTime),8.)<4.?0.:1.),1.);return;}}
if(all(greaterThan(p,lo))&&all(lessThan(p,hi))){vec4 c=texelFetch(uTex,ivec2(p),0);vec2 q=floor((p-lo)/(8.*uRatio));
o=vec4(c.rgb+(1.-c.a)*mix(uLight,uDark,mod(q.x+q.y,2.)),1.);return;}
vec2 far=max(max(lo-p,p-hi),0.);float d=length(far-vec2(0.,min(4.*uRatio,far.y)))/uRatio;o=vec4(uDesk*(1.-.16*exp(-d*d/110.)),1.);}`;

// ---- effects and filters (filters.js): uTex is a piece of the layer with room around it, uLimit the middles of its outermost pixels that count ------------------------------

const AREA = `${HEAD}uniform sampler2D uTex;uniform vec2 uSize;uniform vec4 uLimit;out vec4 o;
vec4 near(vec2 p){return textureLod(uTex,clamp(p,uLimit.xy,uLimit.zw)/uSize,0.);}`;

// half the size
export const HALF_FS = `${AREA}void main(){o=near(floor(gl_FragCoord.xy)*2.+1.);}`;
// the bell curve in one direction, two pixels per look
export const BLUR_FS = `${AREA}uniform vec2 uStep;uniform float uSigma;
void main(){vec2 p=gl_FragCoord.xy;int r=int(ceil(uSigma*3.));vec4 sum=near(p);float all=1.,k=-.5/(uSigma*uSigma);
for(int i=1;i<=r;i+=2){float x=float(i),a=exp(x*x*k),b=exp((x+1.)*(x+1.)*k),w=a+b,d=x+b/w;sum+=(near(p+uStep*d)+near(p-uStep*d))*w;all+=2.*w;}o=sum/all;}`;
// the middle of a block of pixels in one direction; the blocks start at the corner of the picture (uFrom)
export const BLOCK_FS = `${AREA}uniform vec2 uStep,uFrom;uniform float uBlock;
void main(){vec2 p=gl_FragCoord.xy;float at=dot(p-uFrom,uStep),first=floor(at/uBlock)*uBlock;vec2 q=p-uStep*(at-first);vec4 sum=vec4(0.);float n=0.;
for(float i=.5;i<uBlock;i+=1.){vec2 s=q+uStep*i;if(any(lessThan(s,uLimit.xy-.01))||any(greaterThan(s,uLimit.zw+.01)))continue;sum+=textureLod(uTex,s/uSize,0.);n+=1.;}o=sum/max(n,1.);}`;
// how far it is to the nearest pixel that is covered: first along the row, then from row to row
export const NEAR_FS = `${AREA}uniform int uReach;uniform bool uSecond;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=ivec2(uSize)-1;float d=1e4;
for(int i=-uReach;i<=uReach;i++){ivec2 q=p+(uSecond?ivec2(0,i):ivec2(i,0));if(any(lessThan(q,ivec2(0)))||any(greaterThan(q,m)))continue;vec4 c=texelFetch(uTex,q,0);
d=min(d,uSecond?length(vec2(c.r,float(i))):c.a>0.?abs(float(i))+1.-c.a:1e4);}o=vec4(d);}`;
// a colour where the finished field says so. uKind: 0 soft (shadow, glow; uGain times), 1 up to uWidth away
export const TINT_FS = `${AREA}uniform vec2 uFrom;uniform float uScale,uGain,uWidth;uniform int uKind;uniform vec4 uA;
void main(){vec2 p=(gl_FragCoord.xy+uFrom)/uScale;float k=uKind==0?min(near(p).a*uGain,1.):clamp(uWidth+1.-near(p).r,0.,1.);o=vec4(uA.rgb,1.)*(uA.a*k);}`;
// a filter: the pixels before (uBack), what was made of them (uTex), how much of it (uChoose)
export const FILTER_FS = `${AREA}uniform sampler2D uBack,uChoose;uniform vec2 uFrom,uTileSize,uPlace;uniform float uScale,uAmount;uniform int uKind;
float dice(vec2 p,float n){vec3 q=fract(vec3(p.xyx+n*17.13)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec2 at=gl_FragCoord.xy;vec4 c=texelFetch(uBack,ivec2(at+uFrom),0),r;
if(uKind==2){vec2 p=uPlace+floor(at);vec3 n=uAmount<0.?vec3(dice(p,1.)):vec3(dice(p,1.),dice(p,2.),dice(p,3.));r=vec4(clamp(c.rgb+(n-.5)*abs(uAmount)*c.a,0.,c.a),c.a);}
else{r=near((at+uFrom)/uScale);if(uKind==1){r=c+(c-r)*uAmount;r.a=clamp(r.a,0.,1.);r.rgb=clamp(r.rgb,vec3(0.),vec3(r.a));}}
o=mix(c,r,texture(uChoose,at/uTileSize).r);}`;
