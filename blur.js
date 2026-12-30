import { straight, curved, table } from './curves.js';
// Lens-style background blur, light and colour, on the graphics chip. The same code draws the preview and the full-size save.
const VS = `#version 300 es
in vec2 p; out vec2 uv; uniform float flip;
void main(){ uv=p*.5+.5; if(flip>.5) uv.y=1.-uv.y; gl_Position=vec4(p,0,1); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D img, mask, soft; uniform float edge;
float keep(vec2 q){ return smoothstep(.5-edge,.5+edge,texture(mask,q).r); }
`;
// 1. The background alone: people get no weight, so their colours never smear into the blur
const CUT = HEAD + `void main(){ float w=1.-keep(uv); w*=w; o=vec4(texture(img,uv).rgb*w,w); }`;
// 2. Gather a disc of samples around each point, the shape a real lens gives
const DISC = HEAD + `uniform vec2 size; uniform float radius, glow, ground;
void main(){
  float R=radius*(1.-.92*ground*smoothstep(.45,1.,uv.y));
  float lod=max(0.,log2(max(R*.157,.01))-.2);
  vec3 s=vec3(0); float t=0., cover=0.;
  for(int i=0;i<128;i++){
    float f=float(i)+.5, a=f*2.39996323;
    vec4 c=textureLod(img,uv+sqrt(f/128.)*R*vec2(cos(a),sin(a))/size,lod);
    if(c.a<.004) continue;
    vec3 l=pow(min(c.rgb/c.a,1.),vec3(2.2));
    float w=c.a*(1.+glow*14.*pow(dot(l,vec3(.3,.59,.11)),3.));
    s+=l*w; t+=w; cover+=c.a;
  }
  o=t>0.?vec4(pow(s/t,vec3(1./2.2)),cover/128.):vec4(0);
}`;
// 3. Smooth out the sampling pattern
const EVEN = HEAD + `void main(){ vec2 d=1./vec2(textureSize(img,0)); vec4 s=vec4(0); float t=0.;
  for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec4 c=texture(img,uv+vec2(x,y)*d); float w=(2.-abs(float(x)))*(2.-abs(float(y)));
    s+=vec4(c.rgb*c.a,c.a)*w; t+=w; }
  o=s.a>0.?vec4(s.rgb/s.a,s.a/t):vec4(0); }`;
// 4. Put the sharp people back on top
const JOIN = HEAD + `uniform float original;
float hash(vec2 q){ return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453); }
void main(){ vec3 c=texture(img,uv).rgb; float a=keep(uv); vec4 b=texture(soft,uv);
  vec3 r=mix(mix(c,b.rgb,smoothstep(0.,.01,b.a)),c,a);
  r+=(hash(gl_FragCoord.xy)-.5)/255.;
  o=vec4(original>.5?c:r,1); }`;

// 5. Noise reduction: average with neighbours of a similar colour, so edges stay put
const CLEAN = HEAD + `uniform float noise, unit;
void main(){ vec3 c=texture(img,uv).rgb, s=vec3(0); float t=0.; vec2 d=unit/vec2(textureSize(img,0)); float k=.5/pow(.02+.09*noise,2.);
  for(int y=-3;y<4;y++)for(int x=-3;x<4;x++){ vec2 q=vec2(x,y); vec3 n=texture(img,uv+q*d*1.3).rgb, e=n-c;
    float w=exp(-dot(q,q)/9.-dot(e,e)*k); s+=n*w; t+=w; }
  o=vec4(mix(c,s/t,min(1.,noise*2.)),1); }`;
// 6. How light each neighbourhood is, for controls that treat dark and light areas differently
const AREA = HEAD + `void main(){ vec2 z=vec2(textureSize(img,0)); float lod=log2(max(z.x,z.y)/256.), s=0., t=0.; vec2 d=max(z.x,z.y)/256./z;
  for(int y=-5;y<6;y++)for(int x=-5;x<6;x++){ vec2 q=vec2(x,y); float w=exp(-dot(q,q)/14.);
    s+=dot(textureLod(img,uv+q*d,max(lod,0.)).rgb,vec3(.3,.59,.11))*w; t+=w; }
  o=vec4(vec3(s/t),1); }`;
// 7. Light and colour. Every control is 0 when untouched, and 0 changes nothing
export const CONTROLS = ['exposure','brilliance','highlights','shadows','contrast','brightness','blackpoint','saturation','vibrance','warmth','tint','sharpness','definition','noise','vignette','cool','golden','fade','grain','sun','haze','backdrop','greens'];
const GRADE = HEAD + `uniform sampler2D area; uniform float overlay, unit; uniform vec2 size, light;
uniform float ${CONTROLS.filter(k => k !== 'noise').map(k => 'g_' + k).join(',')};
uniform vec4 wheelS, wheelM, wheelH; // a colour to add to the dark, middle and light parts, and how much lighter to make them
uniform float spots, spotRed; uniform vec4 spotShape[8], spotKind[8], spotA[8], spotB[8], spotC[8];
uniform highp sampler2DArray paints; uniform highp sampler2D curve; uniform float bent, rich;
// How much of area i is here, 0 to 1
float spot(int i, vec2 wide, float person){ vec4 s=spotShape[i], k=spotKind[i]; float t;
  if(k.x<.5){ float d=length((uv-s.xy)*wide/s.zw); t=1.-smoothstep(1.-max(k.y,.01),1.,d); }
  else if(k.x<1.5) t=1.-smoothstep(-k.y,k.y,dot((uv-s.xy)*wide,s.zw));
  else if(k.x<2.5) t=texture(paints,vec3(uv,s.x)).r;
  else t=k.x<3.5?person:1.-person;
  return k.z>.5?1.-t:t; }
vec3 wheel(vec3 c, vec4 w, float much){ c+=w.rgb*much; return w.a>0.?1.-(1.-c)*(1.-.5*w.a*much):c*(1.+.6*w.a*much); }
const vec3 Y=vec3(.3,.59,.11);
float lum(vec3 c){ return dot(c,Y); }
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float grit(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y)-.5; }
float skin(vec3 c){ float x=max(c.r,max(c.g,c.b)), n=min(c.r,min(c.g,c.b)), d=x-n; if(d<.01||c.r<x) return 0.;
  float hue=(c.g-c.b)/d, sat=d/x; return smoothstep(-.1,.15,hue)*(1.-smoothstep(.75,1.,hue))*smoothstep(.08,.2,sat)*(1.-smoothstep(.75,.95,sat)); }
void main(){
  float ${CONTROLS.filter(k => k !== 'noise').map(k => k + '=g_' + k).join(', ')}, mist=0., redness=0., person=keep(uv);
  vec2 wide=size/max(size.x,size.y);
  for(int i=0;i<8;i++){ if(float(i)>=spots) break;
    float t=spot(i,wide,person); vec4 A=spotA[i]*t, B=spotB[i]*t, C=spotC[i]*t;
    exposure+=A.x; contrast+=A.y; highlights+=A.z; shadows+=A.w; warmth+=B.x; tint+=B.y; saturation+=B.z; definition+=B.w; sharpness+=C.x; mist+=C.y;
    if(float(i)==spotRed) redness=t; }
  if(spots>0.){ exposure=clamp(exposure,-2.,2.); contrast=clamp(contrast,-1.,1.); highlights=clamp(highlights,-1.5,1.5); shadows=clamp(shadows,-1.5,1.5); warmth=clamp(warmth,-1.5,1.5); tint=clamp(tint,-1.5,1.5); mist=min(mist,1.); }
  vec3 c=texture(img,uv).rgb; float l=lum(c), near=texture(area,uv).r, base=mix(near,l,.45), sk=skin(c);
  if(sharpness>0.){ vec2 d=unit*1.1/size; float m=0.;
    for(int y=-1;y<2;y++)for(int x=-1;x<2;x++) m+=lum(texture(img,uv+vec2(x,y)*d).rgb)*(2.-abs(float(x)))*(2.-abs(float(y)));
    c+=clamp((l-m/16.)*sharpness*2.6,-.18,.18); }
  float def=definition+brilliance*.25;
  c+=clamp((l-near)*def*.55,-.16,.16)*(1.-pow(abs(2.*l-1.),3.));
  float sh=shadows+brilliance*.55, hi=highlights-brilliance*.4;
  vec3 x=pow(max(c,0.),vec3(2.2));
  x*=exp2(sh*1.5*(1.-smoothstep(0.,.62,base))+hi*.95*smoothstep(.38,1.,base));
  x*=exp2(exposure*1.6-backdrop*2.2*(1.-person));
  float b0=lum(x); x*=vec3(1.+.34*warmth+.09*tint,1.+.03*warmth-.13*tint,1.-.36*warmth+.09*tint); x*=b0/max(lum(x),1e-5);
  vec3 roll=mix(x,.7+.3*(1.-exp(-(x-.7)/.3)),step(.7,x));
  float push=max(0.,exposure)+max(0.,sh)*.5+max(0.,hi)*.6;
  x=mix(min(x,1.),roll,smoothstep(0.,.3,push));
  c=pow(clamp(x,0.,1.),vec3(1./2.2));
  c=pow(c,vec3(exp2(-brightness*.85)));
  c=blackpoint>0.?max(c-.16*blackpoint,0.)/(1.-.16*blackpoint):mix(c,vec3(1),-.13*blackpoint*(1.-c));
  c=contrast>0.?mix(c,c*c*(3.-2.*c),contrast*.95):mix(c,.5+(c-.5)*.5,-contrast);
  l=lum(c); float chroma=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c=l+(c-l)*max(0.,1.+saturation)*(1.+vibrance*(vibrance>0.?1.1*(1.-chroma)*(1.-.65*sk):.8*(1.-.4*sk)));
  c=clamp(c,0.,1.);
  // Grass and leaves: green moves to a dark olive. Skin, blue and white have no green to move
  float leaf=smoothstep(.04,.3,(c.g-min(c.r,c.b))/max(c.g,.02))*smoothstep(-.12,.06,(c.g-c.r)/max(c.g,.02))*smoothstep(-.02,.12,(c.g-c.b)/max(c.g,.02));
  c=mix(c,vec3(mix(c.r,c.g,.8)*.86,c.g*.76,min(c.b,c.g*.45)*.8),leaf*greens);
  if(bent>0.){ vec3 k=c*(255./256.)+.5/256.; float m=lum(c);
    vec3 each=vec3(texture(curve,vec2(k.r,.5)).a,texture(curve,vec2(k.g,.5)).a,texture(curve,vec2(k.b,.5)).a), whole=m>.002?c*texture(curve,vec2(m*(255./256.)+.5/256.,.5)).a/m:each;
    k=clamp(mix(whole,each,rich),0.,1.)*(255./256.)+.5/256.; c=vec3(texture(curve,vec2(k.r,.5)).r,texture(curve,vec2(k.g,.5)).g,texture(curve,vec2(k.b,.5)).b); }
  l=lum(c);
  float dark=1.-smoothstep(0.,.55,l), light_=smoothstep(.45,1.,l);
  c=wheel(wheel(wheel(c,wheelS,dark),wheelM,max(0.,1.-dark-light_)),wheelH,light_);
  c=clamp(c,0.,1.); l=lum(c);
  c+=cool*vec3(-.13,.025,.1)*pow(1.-l,1.6)*(.25+.75*smoothstep(0.,.2,l))*(1.-.75*sk);
  c+=golden*vec3(.1,.035,-.12)*pow(l,1.3)*(1.-.35*sk);
  c=mix(c,c*.8+vec3(.105,.1,.11),fade);
  // Light in the air: "light" is where the photo is brightest behind the people
  vec2 to=(light-uv)*wide; float d2=dot(to,to), near_=exp(-d2*5.);
  if(haze>0.) c=mix(c,vec3(.42,.3,.09)+mix(c,vec3(lum(c)),.35)*vec3(.44,.43,.36),haze*mix(1.,.85,person)*(.8+.2*near_));
  if(sun>0.){
    c=1.-(1.-clamp(c,0.,1.))*(1.-sun*vec3(.8,.55,.25)*(.75*exp(-d2*9.)+.25*exp(-sqrt(d2)*2.6))*mix(1.,.45,person));
    // A bright rim where a person's outline faces the light
    vec2 dir=to/max(length(to),1e-3)/wide; float open_=0.; for(int i=1;i<7;i++) open_+=1.-keep(uv+dir*float(i)*.002);
    c+=sun*person*pow(open_/6.,1.4)*vec3(1.,.66,.3)*(.12+lum(c))*.8; }
  if(mist>0.) c=mix(c,vec3(lum(c)),.3*mist)*(1.-.6*mist)+mix(vec3(.45,.455,.465),vec3(.52,.42,.27),clamp(warmth,0.,1.))*mist;
  vec2 v=(uv-.5)*size/max(size.x,size.y)*vec2(1); vec2 half_=.5*size/max(size.x,size.y);
  float far=smoothstep(.35,1.05,length(v/mix(half_,vec2(length(half_)*.7071),.4))*.8);
  c=vignette>0.?c*(1.-.8*vignette*far):mix(c,vec3(1),-.6*vignette*far);
  if(grain>0.){ vec2 p=uv*size/max(size.x,size.y)*1500.; c+=(grit(p)*.7+grit(p*2.03+17.)*.5)*grain*.24*(1.-.6*abs(2.*lum(c)-1.)); }
  c+=(h2(gl_FragCoord.xy)-.5)/255.;
  c=mix(c,vec3(1.,.1,.16),redness*.55);
  c=mix(c,vec3(1.,.27,.2),overlay*(1.-keep(uv))*.5);
  o=vec4(clamp(c,0.,1.),1); }`;

// A place on a colour wheel, red to the right and yellow above it, as a tint that leaves the lightness alone
function colour({ x = 0, y = 0, l = 0 } = {}) {
  const much = Math.min(1, Math.hypot(x, y)), hue = Math.atan2(-y, x), part = k => .5 + .5 * Math.cos(hue - k * Math.PI * 2 / 3), c = [part(0), part(1), part(2)], grey = c[0] * .3 + c[1] * .59 + c[2] * .11;
  return new Float32Array([...c.map(v => (v - grey) * much * .42), l]);
}

const LEVEL = straight();

export class Blur {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('no-webgl');
    this.half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.prog = Object.fromEntries(Object.entries({ CUT, DISC, EVEN, JOIN, CLEAN, AREA, GRADE }).map(([k, fs]) => [k, this.program(fs)]));
    this.fbo = gl.createFramebuffer(); this.tex = {};
  }
  program(fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
      gl.attachShader(p, x);
    }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    return p;
  }
  texture(name, w, h, internal, format, type, data, mips) {
    const gl = this.gl; if (this.tex[name]) gl.deleteTexture(this.tex[name]);
    const t = this.tex[name] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    if (data && !ArrayBuffer.isView(data)) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, type, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    t.w = w; t.h = h; return t;
  }
  setPhoto(source, w, h) {
    const gl = this.gl; this.canvas.width = this.w = w; this.canvas.height = this.h = h;
    this.texture('img', w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.drop('cut', 'join', 'clean', 'area'); this.sw = 0; this.joined = ''; this.dirty = true;
  }
  setMask(mask, w, h) { const gl = this.gl; this.texture('mask', w, h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, mask); this.dirty = true; this.joined = ''; }
  patchMask(mask, w, x, y, pw, ph) {
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.tex.mask);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, pw, ph, gl.RED, gl.UNSIGNED_BYTE, mask);
    for (const k of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS]) gl.pixelStorei(k, 0);
    this.dirty = true;
  }
  // Painted areas, one layer each. A layer is sent again only when it has changed
  setPaints(paints, [w, h]) {
    const gl = this.gl, n = Math.max(1, paints.length); let t = this.tex.paints;
    if (!t || t.w !== w || t.h !== h || t.n !== n) {
      if (t) gl.deleteTexture(t);
      t = this.tex.paints = gl.createTexture(); Object.assign(t, { array: true, w, h, n, sent: [] });
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, w, h, n);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.LINEAR);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    paints.forEach((p, i) => {
      if (t.sent[i]?.data === p.data && t.sent[i].n === p.n) return;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, p.data); t.sent[i] = { data: p.data, n: p.n };
    });
  }
  // Areas, laid out the way the shader reads them. See areas.js
  spots(areas, grid) {
    const kinds = ['circle', 'line', 'brush', 'people', 'background'], out = Object.fromEntries(['spotShape', 'spotKind', 'spotA', 'spotB', 'spotC'].map(k => [k, new Float32Array(32)]));
    this.setPaints(areas.filter(a => a.paint).map(a => a.paint), areas.some(a => a.paint) ? grid : [1, 1]);
    let layer = 0;
    areas.forEach((a, i) => {
      const v = k => (a.set[k] || 0) / 100, put = (k, ...n) => out[k].set(n, i * 4);
      put('spotShape', ...(a.type === 'brush' ? [layer++, 0, 0, 0] : a.type === 'line' ? [a.x, a.y, Math.cos(a.angle), Math.sin(a.angle)] : [a.x, a.y, a.rx, a.ry]));
      put('spotKind', kinds.indexOf(a.type), a.fade, a.flip ? 1 : 0, 0);
      put('spotA', v('exposure'), v('contrast'), v('highlights'), v('shadows')); put('spotB', v('warmth'), v('tint'), v('saturation'), v('definition')); put('spotC', v('sharpness'), v('mist'), 0, 0);
    });
    return { spots: areas.length, ...out };
  }
  pass(name, target, inputs, uniforms) {
    const gl = this.gl, p = this.prog[name]; gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? this.fbo : null);
    if (target) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, target ? target.w : this.w, target ? target.h : this.h);
    Object.entries(inputs).forEach(([k, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(t.array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t); gl.uniform1i(gl.getUniformLocation(p, k), i); });
    gl.activeTexture(gl.TEXTURE0);
    for (const [k, v] of Object.entries({ flip: target ? 0 : 1, ...uniforms })) {
      const l = gl.getUniformLocation(p, k); if (v instanceof Float32Array) gl.uniform4fv(l, v); else if (Array.isArray(v)) gl.uniform2f(l, ...v); else gl.uniform1f(l, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // areas: see areas.js. red: which one to show in red. wheels: { dark, middle, light }, each { x, y, l } from -1 to 1.
  // strength, edge, glow, ground: 0..1. light: where the sun glow comes from, 0..1 across and down. adjust: { exposure: -1..1, ... }, see CONTROLS
  draw({ strength, edge, glow, ground, light = [.5, 0], adjust = {}, wheels = {}, curves, areas = [], grid, red = -1, original = false, tint = 0, once = false }) {
    const gl = this.gl, T = this.tex, long = Math.max(this.w, this.h), e = .06 + edge * .44, unit = Math.max(1, long / 2048);
    const radius = Math.pow(strength, 1.5) * long * .045, noise = original ? 0 : adjust.noise || 0;
    const key = [strength, edge, glow, ground].join();
    if (!original && strength > 0 && (this.dirty || key !== this.key)) {
      if (!T.cut) this.texture('cut', this.w, this.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, true);
      this.pass('CUT', T.cut, { img: T.img, mask: T.mask }, { edge: e });
      gl.bindTexture(gl.TEXTURE_2D, T.cut); gl.generateMipmap(gl.TEXTURE_2D);
      // A wide blur has no fine detail, so it can be worked out small
      const k = Math.min(1, 1400 / long, Math.max(.12, ground > 0 ? .5 : 0, 14 / Math.max(radius, 1)));
      const sw = Math.max(1, Math.round(this.w * k)), sh = Math.max(1, Math.round(this.h * k));
      if (sw !== this.sw || sh !== this.sh || !T.a) {
        const f = this.half ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
        this.texture('a', sw, sh, ...f); this.texture('b', sw, sh, ...f); this.sw = sw; this.sh = sh;
      }
      this.pass('DISC', T.a, { img: T.cut }, { size: [this.w, this.h], radius, glow, ground });
      this.pass('EVEN', T.b, { img: T.a }, {});
      if (once) this.drop('cut', 'a');
      this.key = key; this.dirty = false; this.joined = '';
    }
    const plain = original || strength === 0, joined = plain ? 'plain' + noise : key + '|' + noise;
    if (joined !== this.joined) {
      if (!T.join) this.texture('join', this.w, this.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, true);
      this.pass('JOIN', T.join, { img: T.img, mask: T.mask, soft: T.b || T.img }, { edge: e, original: plain ? 1 : 0 });
      gl.bindTexture(gl.TEXTURE_2D, T.join); gl.generateMipmap(gl.TEXTURE_2D);
      if (!T.area) this.texture('area', Math.max(1, Math.round(this.w / long * 256)), Math.max(1, Math.round(this.h / long * 256)), gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
      this.pass('AREA', T.area, { img: T.join }, {});
      if (noise) {
        if (once) this.drop('img');
        if (!T.clean) this.texture('clean', this.w, this.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE);
        this.pass('CLEAN', T.clean, { img: T.join }, { noise, unit });
      }
      this.joined = joined;
    }
    const values = {}; for (const k of CONTROLS) if (k !== 'noise') values['g_' + k] = original ? 0 : adjust[k] || 0;
    const bent = !original && curves && curved(curves), bend = bent ? curves : LEVEL;
    if (!T.curve || this.bend !== bend) { this.texture('curve', 256, 1, gl.RGBA16F, gl.RGBA, gl.FLOAT, table(bend)); this.bend = bend; }
    const w = original ? {} : wheels, spots = this.spots(original ? [] : areas, grid);
    this.pass('GRADE', null, { img: noise ? T.clean : T.join, mask: T.mask, area: T.area, paints: T.paints, curve: T.curve }, { bent: bent ? 1 : 0, rich: bend.rich / 100, edge: e, unit, light, wheelS: colour(w.dark), wheelM: colour(w.middle), wheelH: colour(w.light), spotRed: original ? -1 : red, ...spots, size: [this.w, this.h], overlay: tint, ...values });
  }
  drop(...names) { for (const n of names) { this.gl.deleteTexture(this.tex[n]); delete this.tex[n]; } }
  free() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.width = this.canvas.height = 1; }
}
