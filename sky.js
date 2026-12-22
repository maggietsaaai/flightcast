/* The sky you would land under: hour of day and weather at the arrival airport. One fragment shader, no images. */
const Sky = (() => {
  const c = document.getElementById("sky"), gl = c.getContext("webgl", { antialias: false, alpha: false });
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  // top, middle, horizon, cloud light, cloud shade, ground, dark text?
  const HOURS = {
    night: ["#050b1a", "#0f2142", "#2c4a6e", "#33496b", "#0c1830", "#0b1424", 1],
    dawn: ["#8fb4d3", "#cfdadb", "#f7d9a8", "#fdf3df", "#b9c0c6", "#f4f0e6", 0],
    day: ["#7fb6e3", "#b4d6ef", "#e9f3f5", "#ffffff", "#bcd3e4", "#f1f3f2", 0],
    dusk: ["#1b2f55", "#4e6284", "#eda45c", "#e7a878", "#2a3a5c", "#141c2c", 1],
  };
  const hourOf = (h) => (h < 5 || h >= 20 ? "night" : h < 8 ? "dawn" : h < 17 ? "day" : "dusk");
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const WEATHER = { // cover, how far colors go to grey, grey (light sky), grey (dark sky), falling: 1 rain, 2 snow
    clear: [0.2, 0, "", "", 0], wind: [0.42, 0.1, "#b9cad8", "#31405a", 0], cloudy: [0.72, 0.45, "#bcc7d0", "#2f3a4b", 0],
    rain: [0.9, 0.75, "#a9b6c1", "#273142", 1], storm: [1, 0.92, "#3a4452", "#1a212d", 1], snow: [0.85, 0.85, "#d3dbe1", "#3b4656", 2], fog: [0.55, 0.92, "#cfd5d7", "#3d4652", 0],
  };
  function palette(hour, wx) {
    const p = HOURS[hourOf(hour)], w = WEATHER[wx], dark = p[6] || wx === "storm";
    const grey = w[2] ? rgb(dark ? w[3] : w[2]) : [0, 0, 0], k = w[1];
    const lift = (x, f) => x.map((v) => Math.min(1, v * f));
    const [t, m, h, cl, cs, g] = p.slice(0, 6).map(rgb);
    const storm = wx === "storm" && !p[6];
    return { top: mix(t, lift(grey, storm ? 0.7 : 0.9), k), mid: mix(m, grey, k), hor: mix(h, lift(grey, storm ? 1.9 : 1.18), k * 0.85),
      cl: mix(cl, lift(grey, dark ? 1.5 : 1.12), k), cs: mix(cs, lift(grey, dark ? 0.6 : 0.88), k), ground: storm ? rgb("#1c232d") : mix(g, lift(grey, dark ? 0.5 : 1.3), k * 0.4),
      cover: w[0], fall: w[4], isDusk: p === HOURS.dusk, star: p === HOURS.night ? 1 - k : 0, dark };
  }
  const FS = `precision highp float; uniform vec2 R; uniform float T,cover,fall,star,dusk; uniform float star0;uniform vec3 top,mid,hor,cl,cs;
  float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float a=.5,s=0.;mat2 m=mat2(.8,.6,-.6,.8);for(int i=0;i<6;i++){s+=a*n(p);p=m*p*2.03+7.1;a*=.5;}return s;}
  void main(){vec2 u=gl_FragCoord.xy/R;float y=u.y,ar=R.x/R.y;
    vec3 c=mix(hor,mid,smoothstep(0.,dusk>.5?.23:.42,y));c=mix(c,top,smoothstep(.25,1.,y));
    vec2 q=vec2((u.x-.5)*ar*1.15,1.)/(y*.9+.16);                       // clouds lie on a plane overhead, so they flatten toward the horizon
    q=q*vec2(.62,1.25)+vec2(T*.012,3.);
    float w=fbm(q*1.1+3.*vec2(fbm(q*.7),fbm(q*.7+5.2)));
    float d=smoothstep(.72-cover*.36,1.02-cover*.3,w+.08*fbm(q*6.));
    float lit=clamp((fbm(q*1.1+vec2(.22,-.35)+2.)-.28)*1.7,0.,1.);
    float haze=smoothstep(.0,.2,y);
    c=mix(c,mix(cs,cl,lit),d*haze*(.5+.42*cover));
    if(star>.01){vec2 g=gl_FragCoord.xy/2.6,i=floor(g);float r=fract(sin(dot(mod(i,vec2(911.,787.)),vec2(12.9898,78.233)))*43758.5453);float s=step(.9982,r)*smoothstep(.5,.1,length(fract(g)-.5));c+=s*star*smoothstep(.2,.8,y)*(1.-d)*(.25+.75*fract(r*7919.));}
    if(fall>1.5){for(int k=0;k<4;k++){float z=1.+float(k)*.7;vec2 g=vec2(u.x*ar,y)*(13./z+9.)+vec2(sin(T*.3+z)*.4,T*(.55+.14*z));vec2 i=floor(g),f=fract(g)-.5;vec2 o=vec2(h(i+z),h(i+z*7.))-.5;c=mix(c,vec3(1),smoothstep(.09,.02,length(f-o*.7))*(dusk+star0>.5?.2:.75)*step(.45,h(i+z*3.)));}}
    else if(fall>.5){vec2 g=vec2(u.x*ar*46.+y*5.,y*3.2+T*2.6);vec2 i=floor(g);float r=step(.72,h(vec2(i.x,1.)))*smoothstep(.0,.5,fract(g.y+h(vec2(i.x,9.))*7.))*smoothstep(.5,.0,abs(fract(g.x)-.5));c+=(cl-c)*r*.22;}
    c+=(h(gl_FragCoord.xy)-.5)/170.;gl_FragColor=vec4(c,1);}`;
  let U = {}, now = null, from = null, to = null, t0 = 0, raf = 0;
  if (gl) {
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0,1);}")); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, "a"); gl.vertexAttribPointer(gl.getAttribLocation(p, "a"), 2, gl.FLOAT, false, 0, 0);
    for (const k of ["dusk", "star0", "R", "T", "cover", "fall", "star", "top", "mid", "hor", "cl", "cs"]) U[k] = gl.getUniformLocation(p, k);
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const blend = (a, b, t) => Object.fromEntries(Object.keys(b).map((k) => [k, Array.isArray(b[k]) ? mix(a[k], b[k], t) : k === "fall" || k === "dark" || k === "isDusk" ? b[k] : a[k] + (b[k] - a[k]) * t]));
  const css = (v) => `rgb(${v.map((x) => Math.round(x * 255)).join(" ")})`;
  let last = 0;
  function draw(t) {
    raf = 0;
    const k = to ? Math.min(1, (t - t0) / 900) : 1; if (to) { now = from ? blend(from, to, k * k * (3 - 2 * k)) : to; if (k === 1) to = null; }
    if (gl && now && (to || t - last > 40)) {
      last = t;
      const s = Math.min(1, 1100 / c.clientWidth), W = Math.round(c.clientWidth * s), H = Math.round(c.clientHeight * s); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      gl.viewport(0, 0, W, H); gl.uniform2f(U.R, W, H); gl.uniform1f(U.dusk, now.isDusk ? 1 : 0); gl.uniform1f(U.star0, now.dark && !now.isDusk ? 1 : 0); gl.uniform1f(U.T, calm.matches ? 20 : t / 1000 + 20);
      for (const q of ["cover", "fall", "star"]) gl.uniform1f(U[q], now[q]); for (const q of ["top", "mid", "hor", "cl", "cs"]) gl.uniform3fv(U[q], now[q]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (to || !calm.matches) loop();
  }
  const loop = () => { if (!raf && !document.hidden && scrollY < innerHeight) raf = requestAnimationFrame(draw); };
  addEventListener("scroll", loop, { passive: true }); addEventListener("resize", () => { last = 0; loop(); }); document.addEventListener("visibilitychange", loop);
  return {
    set(hour, wx) {
      const p = palette(hour, wx), r = document.documentElement.style;
      from = now; to = p; t0 = performance.now(); if (calm.matches) from = null;
      r.setProperty("--ink", p.dark ? "#f4f7fa" : "#0d1b2e"); r.setProperty("--ground", css(p.ground)); r.setProperty("--gink", p.dark ? "#eef2f6" : "#0d1b2e"); r.setProperty("--near", p.hor[0] + p.hor[1] + p.hor[2] > 1.45 ? "#0d1b2e" : "#f4f7fa"); r.setProperty("--sky-under", css(p.dark ? p.top : p.hor));
      document.body.classList.toggle("dark", !!p.dark); document.documentElement.style.colorScheme = p.dark ? "dark" : "light";
      c.style.background = `linear-gradient(${css(p.top)}, ${css(p.mid)} 60%, ${css(p.hor)})`;
      loop();
    },
  };
})();
