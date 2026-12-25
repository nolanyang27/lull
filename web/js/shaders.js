// GLSL for the sea, the seabed, the sky and the weather. Distances are in metres. What starts with l is from looks.js.
import { declared } from "./looks.js";

export const common = /* glsl */ `
precision highp float;
#define PI 3.14159265
${declared}
uniform float uTime, uNow, uGlass, uLift;
uniform vec3 uSun, uEye; uniform sampler2D uNoise;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = p - i; return texture2D(uNoise, (i + f*f*(3.-2.*f) + .5)/256.).r; }
float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*noise(p); p = mat2(1.6,1.2,-1.2,1.6)*p + 7.; a *= .5; } return s; }
vec3 night(vec3 d){ return mix(vec3(.010,.017,.022), vec3(.003,.005,.008), smoothstep(0., .5, abs(d.y))); }
// blur softens the clouds, for their reflection in moving water
vec3 day(vec3 d, float blur){
  float h = max(d.y, 0.);
  vec3 c = mix(lLow, lMid, smoothstep(0., .17, h)); c = mix(c, lTop, smoothstep(.08, .55, h));
  float s = max(dot(d, uSun), 0.);
  c += lGlow * (pow(s, 5.)*.16 + pow(s, 50.)*.42) + vec3(1.,.86,.65)*smoothstep(.99965,.99985,s)*lDisc;
  if (h < .015) return c;
  float w = fbm(vec2(d.x*2.2/(h+.16), 1.6/(h+.10)) + 3.);
  return mix(c, c*lVeil + lCloud, smoothstep(lCover.x, max(lCover.y, lCover.x + blur), w)*smoothstep(lBase, lBase*3.+.055, h)*lCover.z);
}
vec3 day(vec3 d){ return day(d, 0.); }
vec3 sky(vec3 d, float blur){ return uGlass > .99 ? night(d) : mix(day(d, blur), night(d), uGlass); }
vec3 tone(vec3 c){ c *= .70; c = (c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.), vec3(1./2.2)); }
`;

export const surfacePass = {
  vertex: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  // Smooths and blends two simulation frames into one finer texture:
  // height, slope along x, slope along z, foam.
  fragment: /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D uA, uB; uniform float uMix; uniform vec2 uSize; uniform float uDx;
vec4 pick(vec2 u){ return mix(texture2D(uA, u), texture2D(uB, u), uMix); }
vec4 cubic(vec2 u){
  vec2 p = u*uSize - .5, i = floor(p), f = p - i;
  vec2 a = f*f, b = a*f, w0 = (1.-3.*f+3.*a-b)/6., w1 = (4.-6.*a+3.*b)/6., w2 = (1.+3.*f+3.*a-3.*b)/6., w3 = b/6.;
  vec2 g0 = w0+w1, g1 = w2+w3, h0 = (i - .5 + w1/g0)/uSize, h1 = (i + 1.5 + w3/g1)/uSize;
  return g0.y*(g0.x*pick(vec2(h0.x,h0.y)) + g1.x*pick(vec2(h1.x,h0.y))) + g1.y*(g0.x*pick(vec2(h0.x,h1.y)) + g1.x*pick(vec2(h1.x,h1.y)));
}
void main(){
  vec2 e = .5/uSize; vec4 c = cubic(vUv);
  float sx = (cubic(vUv+vec2(e.x,0.)).r - cubic(vUv-vec2(e.x,0.)).r)/uDx;
  float sz = (cubic(vUv+vec2(0.,e.y)).r - cubic(vUv-vec2(0.,e.y)).r)/uDx;
  gl_FragColor = vec4(c.r, sx, sz, c.g);
}`,
};

// uSea: smoothed surface; uBed: depth, slopes; uFlow: mean current; both repeat along the beach.
const fields = /* glsl */ `
uniform sampler2D uSea, uBed, uFlow; uniform vec2 uSpan; uniform float uShore;
uniform vec4 uWave[24]; uniform float uAmp[24], uMark, uLine;
vec2 cell(vec2 p){ return vec2(p.x/uSpan.x + .5, clamp((p.y + uShore)/uSpan.y, .002, .998)); }
`;

export const sea = {
  vertex:
    common +
    fields +
    /* glsl */ `
varying vec3 vPos; varying float vFar; varying vec2 vSlope;
void main(){
  vec3 p = position; vec2 c = cell(p.xz);
  float inside = smoothstep(-uShore + 8., -uShore + 45., p.z);
  float y = texture2D(uSea, c).r, far = 0., fade = exp(-max(-uShore-p.z,0.)/420.); vSlope = vec2(0.);
  if (inside < 1.) for (int i=0;i<24;i++) { float a = uWave[i].x*(p.z+uShore) + uWave[i].y*(p.x+uSpan.x*.5) - uWave[i].z*uTime + uWave[i].w;
    far += uAmp[i]*cos(a); vSlope -= uAmp[i]*sin(a)*uWave[i].yx*fade; }
  y = mix(far*fade, y, inside);
  p.y = y*1.25; vPos = p; vFar = 1.-inside;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
  fragment:
    common +
    fields +
    /* glsl */ `
varying vec3 vPos; varying float vFar; varying vec2 vSlope;
float lace(vec2 p, float t){
  vec2 w = vec2(noise(p*.35 + t*.05), noise(p*.35 + 9. - t*.04))*1.6;
  float a = abs(noise(p*.55 + w) - .5), b = abs(noise(p*1.25 + w*1.7 + 4.) - .5), c = noise(p*3.1 + w*2.);
  return 1. - min(a*3.1, b*2.6)*1.15 - c*.28;
}
void main(){
  vec2 c = cell(vPos.xz); vec4 s = texture2D(uSea, c); vec4 bed = texture2D(uBed, c); vec4 flow = texture2D(uFlow, c);
  float dist = length(uEye - vPos); vec3 view = (uEye - vPos)/dist;
  vec2 slope = s.gb; float foam = s.a;
  slope = mix(slope, vSlope, vFar); foam *= 1.-vFar;
  float depth = max(s.r + bed.r, 0.);
  if (depth < .004 && vFar < .5) discard;
  // ripples too small for the simulation, drawn only
  float near = exp(-dist/260.), fade = 1./(1.+dist/90.);
  vec2 r = vPos.xz; float t = uTime;
  vec2 k1 = vec2(noise(r*.55+vec2(t*.35,t*.8)), noise(r*.55+vec2(40.-t*.3,t*.7))) - .5;
  vec2 k2 = vec2(noise(r*1.7+vec2(-t*.8,t*1.1)), noise(r*1.7+vec2(17.+t*.7,t*.9))) - .5;
  vec2 k3 = vec2(noise(r*5.1+vec2(t*1.3,t*1.7)), noise(r*5.1+vec2(3.-t*1.1,t*1.5))) - .5;
  float calm = smoothstep(.05,.8,depth);
  vec2 fine = (k1*.17 + k2*.13*fade*2. + k3*.10*near)*calm;
  // the outgoing current roughens the surface and carries sand
  float out_ = smoothstep(.08,.5,-flow.g)*(1.-vFar);
  fine *= 1. + out_*.9;
  if (lRain > 0.) fine += (vec2(noise(r*9.+uNow*7.), noise(r*9.+31.-uNow*7.)) - .5)*.30*near*lRain*calm; // drops
  vec3 n = normalize(vec3(-slope.x*1.25 - fine.x, 1., -slope.y*1.25 - fine.y));
  n = normalize(mix(n, vec3(0,1,0), clamp(dist/2600.,0.,.72)));
  float nv = max(dot(n, view), .02);
  float fres = .02 + .98*pow(1.-nv, 5.);
  float glit = pow(max(dot(reflect(-uSun, n), view),0.), mix(420., 90., clamp(dist/500.,0.,1.)));
  float f = foam*1.12, edge = smoothstep(.16,.02,depth)*.55*smoothstep(0.,.05,depth);
  float cover = max(f, edge*.8*(1.-vFar)), w = 0.;
  if (cover > .02) {
    w = smoothstep(1.-cover*1.18, 1.18-cover*.72, lace(vPos.xz*vec2(.55,.8) + vec2(0., t*.10), t)*.95+.02);
    w = max(w, smoothstep(.55,.95,f)*.93);
  }
  vec3 lookc = vec3(0.);
  if (uGlass < .99) {
  vec3 rd = reflect(-view, n); rd.y = abs(rd.y);
  vec3 refl = sky(normalize(rd + vec3(0.,.015,0.)), .32);
  refl = min(refl, vec3(2.4));
  // light through the water to the sand and back
  vec3 rf = refract(-view, n, .75); float path = depth/max(-rf.y,.25);
  vec3 sand = vec3(.4,.3,.2);
  if (path < lClear) { // deeper than this no light comes back from the bottom
    vec2 hit = vPos.xz + rf.xz*path; vec4 b2 = texture2D(uBed, cell(hit));
    float mottle = path < 7. ? mix(fbm(hit*.8), .48, smoothstep(4.,7.,path)) : .48;
    sand = lUnder*(mottle*.35+.8);
    if (lReef > 0.) { // coral heads and the gullies between them
      float head = smoothstep(.40,.62, noise(hit*.075)*.55 + noise(hit*.24+5.)*.45)*smoothstep(.5,1.6,depth);
      sand = mix(sand, mix(vec3(.10,.115,.06), vec3(.27,.19,.10), noise(hit*.6)), head*.86*lReef);
    }
    sand *= (.75+.25*dot(normalize(vec3(-b2.g,1.,-b2.b)), uSun)*2.);
    sand *= 1. + pow(1.-abs(noise(hit*.9+t*.5+slope*4.)-noise(hit*1.1-t*.4)),7.)*.5*exp(-depth*.8);
  }
  vec3 through = exp(-lAbsorb*path*1.35);
  float cloud = clamp(foam*.8 + out_*.45, 0., 1.);
  vec3 body = mix(lBody, lMurk, cloud*.75);
  float crest = clamp(s.r*.9 + .15, 0., 1.6)*(1.-vFar);
  float back = pow(max(dot(-view, normalize(uSun*vec3(1,.2,1))),0.), 2.);
  body += lCrest*crest*(.18+.75*back)*smoothstep(-.02,-.22,slope.y*sign(1.));
  vec3 water = mix(body, sand, through);
  vec3 col = mix(water, refl, fres);
  col += lGlint*glit;
  // foam, dragged by the water
  float lit = .62 + .5*max(dot(n, uSun),0.);
  col = mix(col, lFoam*lit*(.86+.2*noise(vPos.xz*2.4)), w*.94);
  // distance haze
  vec3 haze = mix(day(normalize(vec3(-view.x, .012, -view.z))), vec3(.01,.017,.022), uGlass);
  col = mix(col, haze, 1.-exp(-pow(dist/lHaze, 1.5)));
  // the lifeguard's view: Lull's reading painted on the water, with chevrons that move the way the water does
  if (uMark > 0. && abs(vPos.x) < uSpan.x*.5) {
    float wet = smoothstep(.25,.7,depth)*uMark, away = smoothstep(.15,.30,-flow.g)*wet;
    float q = fract((vPos.z + uTime*2.4 - abs(fract(vPos.x/13.) - .5)*9.)/11.);
    float arrow = smoothstep(0.,.07,q)*smoothstep(.46,.38,q);
    col = mix(col, vec3(2.1,.13,.04), away*(.42 + .46*arrow));
  }
  lookc = tone(col);
  }
  // glass: the surface becomes a thin lit skin over the seabed
  float line = pow(1.-nv, 3.); float ridge = smoothstep(.03,.16,length(slope));
  vec3 skin = vec3(.55,.80,.86)*(line*.20 + ridge*.20) + vec3(.9,.97,1.)*w*.30 + vec3(.8,.95,1.)*glit*.5;
  float edgeFade = step(abs(vPos.x), uSpan.x*.5-1.)*step(-uShore+95., vPos.z);
  float a = mix(max(smoothstep(.004,.07,depth), vFar), clamp(.05 + line*.2 + ridge*.24 + w*.42, 0., .75)*edgeFade, uGlass);
  a *= mix(smoothstep(0., 4., 20. - vPos.z - 7.*noise(vPos.xz*vec2(.06,.02))), 1., uGlass); // the sea's own mesh stops at 22 m
  gl_FragColor = vec4(mix(lookc, skin/max(a,.2)*.8, uGlass), a);
}`,
};

export const bed = {
  vertex:
    common +
    fields +
    /* glsl */ `
varying vec3 vPos; varying vec3 vBed;
void main(){ vec3 p = position; vec4 b = texture2D(uBed, cell(p.xz)); float d = b.r;
  float dune = p.z > 24. ? pow(min((p.z-24.)/60.,1.4),1.6)*5.*(0.75+.5*noise(p.xz*.035)) : 0.;
  p.y = -d*(d > 0. ? 1. + uLift : 1.) + dune*(1.-uGlass) + (d<0.? (noise(p.xz*.45)-.5)*.10 : 0.);
  vPos = p; vBed = b.rgb; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragment:
    common +
    fields +
    /* glsl */ `
varying vec3 vPos; varying vec3 vBed; 
void main(){
  if (uGlass < .01 && vBed.r > .7) discard; // the sea above is opaque here and works out the sand's colour itself
  if (uGlass > .5 && (abs(vPos.x) > uSpan.x*.5 - 1. || vPos.z < -uShore + 95. || vPos.z > 26.)) discard;
  float dist = length(uEye-vPos); vec3 view = (uEye-vPos)/dist;
  vec3 g = cross(dFdx(vPos), dFdy(vPos)); vec3 n = normalize(g); if (n.y < 0.) n = -n;
  vec2 p = vPos.xz;
  float d = vBed.r; vec3 col = vec3(0.);
  if (uGlass < .99) {
  float e = .25; vec2 mic = vec2(fbm(p*1.3+vec2(e,0.))-fbm(p*1.3-vec2(e,0.)), fbm(p*1.3+vec2(0.,e))-fbm(p*1.3-vec2(0.,e)));
  vec2 rip = vec2(0., cos(p.y*2.6 + fbm(p*.35)*9.))*.10;
  vec3 m = normalize(n + vec3(-mic.x,0.,-mic.y)*.20*exp(-dist/160.) + vec3(0.,0.,rip.y*.6)*exp(-dist/90.));
  // footprints
  vec2 fp = p*vec2(1.1,1.1); vec2 fc = floor(fp); vec2 fo = fract(fp)-.5-(vec2(hash(fc),hash(fc+9.))-.5)*.6; float foot = smoothstep(.22,.08,length(fo*vec2(1.5,.9)))*step(.62,hash(fc+3.))*smoothstep(8.,16.,p.y)*exp(-dist/110.);
  m = normalize(m + vec3(fo.x,0.,fo.y)*foot*1.6);
  float wet = smoothstep(-.62,-.28, d - max(p.y-10.,0.)*.035 + (fbm(p*.09)-.5)*.35);
  vec3 dry = mix(lSandA, lSandB, fbm(p*.22));
  dry *= .9 + (lGrain*noise(p*9.) - (lGrain-.16)*.5)*exp(-dist/70.);
  if (lShells > 0.) { vec2 q = p*1.7, k = floor(q); float h = hash(k+17.);
    dry = mix(dry, vec3(.88,.86,.80), smoothstep(.34,.16,length(fract(q)-.3-.4*vec2(hash(k),hash(k+5.)))*(1.+h))*step(1.-.16*lShells,h)*exp(-dist/130.)); }
  if (lBlow > 0.) { // dry sand streaming along the beach in the wind
    vec2 q = vec2(p.x*.045 - uNow*.55, p.y*.55 + noise(p*.05+uNow*.1)*3.);
    dry = mix(dry, lSandA*1.45, smoothstep(.52,.80,noise(q)*.65+noise(q*vec2(3.1,2.3)+3.)*.35)*.75*lBlow); }
  vec3 alb = mix(dry, lWet, wet); alb *= mix(1., .72, smoothstep(6., 60., p.y));
  float grass = smoothstep(46.,66., p.y + 14.*(fbm(p*.06)-.5))*smoothstep(.40,.62,fbm(p*.32+3.));
  alb = mix(alb, lGrass*(0.6+.8*noise(p*vec2(5.,1.7))), grass*.9);
  float dif = max(dot(m,uSun),0.);
  col = alb*(lLight*dif + lShade*(.55+.45*m.y));
  vec3 rr = reflect(-view, normalize(mix(m, vec3(0,1,0), .8))); 
  col = mix(col, min(sky(rr, .32),vec3(1.8)), wet*(.03+.75*pow(1.-max(dot(view,vec3(0,1,0)),0.),4.)));
  col = tone(mix(col, day(normalize(vec3(-view.x,.012,-view.z))), 1.-exp(-pow(dist/lHaze,1.5))));
  }
  // glass mode: depth contours on dark sand
  float z = max(d,0.), step_ = .5; float fw = fwidth(d)/step_;
  float iso = abs(fract(d/step_-.5)-.5)/max(fw,1e-4); float major = abs(fract(d/2.-.5)-.5)/max(fwidth(d)/2.,1e-4);
  float ln = (1.-smoothstep(.6,1.5,iso))*.42 + (1.-smoothstep(.8,1.9,major))*.5;
  vec3 deep = mix(lCutA, lCutB, smoothstep(.5,2.4,z)); deep = mix(deep, lCutC, smoothstep(2.2,6.2,z));
  float red = max(dot(n, normalize(vec3(-.72,.50,.30))),0.);
  if (lReef > 0. && uGlass > .01) { // knobbly, where the others are smooth
    vec2 e = vec2(1.2,0.); vec2 q = p*.16;
    vec2 bump = vec2(noise(q+e.xy*.16)-noise(q-e.xy*.16) + .6*(noise(p*.42+e.xy*.42)-noise(p*.42-e.xy*.42)), noise(q+e.yx*.16)-noise(q-e.yx*.16) + .6*(noise(p*.42+e.yx*.42)-noise(p*.42-e.yx*.42)));
    n = normalize(n - vec3(bump.x,0.,bump.y)*1.1*lReef*smoothstep(.2,1.,z));
  }
  float key = max(dot(n, normalize(vec3(-.72,.50,.30))),0.), fill = max(dot(n, normalize(vec3(.6,.55,-.4))),0.), rim = pow(1.-max(dot(n,view),0.),3.);
  vec3 dark = deep*(.05 + 1.25*key*key + .16*fill) + vec3(.35,.62,.68)*rim*.10;
  dark += mix(vec3(.40,.72,.78), vec3(1.,.80,.52), smoothstep(2.6,.6,z))*ln*(z>.05 ? .30 : 0.);
  vec4 fl = texture2D(uFlow, cell(p)); float o = smoothstep(.12,.55,-fl.g)*(d>.3?1.:0.);
  dark = mix(dark, vec3(1.,.17,.09)*(.25+.9*red), o*.62);
  float off = uLine - p.y; // behind the line that sweeps in, a glow that fades
  dark += vec3(1.,.72,.20)*(exp(-abs(off)*1.1)*1.5 + step(0.,off)*exp(-max(off,0.)*.055)*.30);
  dark *= smoothstep(27.,24.,p.y);
  gl_FragColor = vec4(mix(col, dark, uGlass), 1.);
}`,
};

export const dome = {
  vertex: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position = p.xyww; }`,
  fragment:
    common +
    `varying vec3 vDir; void main(){ vec3 c = tone(sky(normalize(vDir), 0.)); gl_FragColor = vec4(c + (hash(gl_FragCoord.xy)-.5)/200., 1.); }`,
};

// The cut sides of the glass-mode block.
export const skirt = {
  vertex:
    common +
    fields +
    `attribute float aTop; varying float vD; varying vec3 vPos; varying float vTop;
void main(){ vec3 p = position; float d = texture2D(uBed, cell(p.xz*vec2(.9999,1.))).r; float y = -d*(d>0. ? 1.+uLift : 1.); vD = y; vTop = aTop;
  p.y = aTop > .5 ? y - .2 : -52.; vPos = p; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragment:
    common +
    `varying float vD; varying vec3 vPos; varying float vTop;
void main(){ float k = vD - vPos.y; float strata = .5+.5*sin(vPos.y*1.1 + noise(vPos.xz*.03)*5.); vec3 c = lSide*(.55+.45*strata)*exp(-k*.045);
  c += vec3(.95,.72,.45)*exp(-k*2.2)*.55; if (uGlass < .5) discard; gl_FragColor = vec4(c*smoothstep(-52.,-30.,vPos.y), 1.); }`,
};
export const water = {
  vertex:
    common +
    fields +
    `attribute float aTop; varying float vK; varying vec3 vPos;
void main(){ vec3 p = position; vec2 c = cell(p.xz*vec2(.9999,1.)); float d = texture2D(uBed, c).r, s = texture2D(uSea, c).r; vK = aTop;
  p.y = aTop > .5 ? max(s,-d)*1.25 : -d*(d>0. ? 1.+uLift : 1.); vPos = p; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragment:
    common +
    `varying float vK; varying vec3 vPos; void main(){ vec3 c = mix(vec3(.05,.20,.24), vec3(.35,.72,.78), pow(vK,6.)); gl_FragColor = vec4(c, uGlass*(.20 + .55*pow(vK,14.))); }`,
};
export const ribbon = {
  vertex: `attribute vec3 aNext; attribute vec4 aTint; attribute float aSide; uniform vec2 uPx; varying vec4 vTint; varying float vS;
void main(){ vec4 a = projectionMatrix*viewMatrix*vec4(position,1.), b = projectionMatrix*viewMatrix*vec4(aNext,1.);
  vec2 d = (b.xy/b.w - a.xy/a.w)/uPx; float l = length(d); d = l > 1e-4 ? d/l : vec2(1.,0.); vec2 n = vec2(-d.y,d.x);
  a.xy += n*aSide*uPx*a.w*2.1; gl_Position = a; vTint = aTint; vS = aSide; }`,
  fragment: `precision highp float; varying vec4 vTint; varying float vS; void main(){ gl_FragColor = vec4(vTint.rgb, vTint.a*(1.-vS*vS)); }`,
};

// Streaks of rain in a box of air that follows the camera. The top of each streak trails behind its foot.
export const rain = {
  vertex:
    common +
    `attribute float aTop; varying float vA;
void main(){ vec3 box = vec3(90.,60.,90.), fall = vec3(9.,-34.,5.);
  vec3 p = mod(position*box + fall*uNow - uEye, box) - box*.5 + uEye + vec3(0.,0.,-34.);
  p -= fall*aTop*.042; vA = (1.-aTop)*lRain*(1.-uGlass)*smoothstep(4.,16.,length(p-uEye));
  gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); }`,
  fragment: `precision highp float; varying float vA; void main(){ gl_FragColor = vec4(.80,.85,.87, vA*.42); }`,
};
