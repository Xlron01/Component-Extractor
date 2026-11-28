const fs = require('fs');
const rec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const outName = process.argv[3] || 'replay.html';

const setup = rec.log.slice(0, rec.startIndex);
const live = rec.log.slice(rec.startIndex);
const frames = [];
let current = [];
for (const e of live) {
  if (e.m === 'clear' && current.length) { frames.push(current); current = []; }
  current.push(e);
}
if (current.length) frames.push(current);

const imageUrls = new Set();
for (const e of [...setup, ...frames.flat()]) {
  for (const a of e.a) {
    if (a && a.__img && a.__img !== 'tainted') imageUrls.add(a.__img);
    if (a && a.__dataUrl) imageUrls.add(a.__dataUrl);
  }
}

(async () => {
  const images = {};
  for (const u of imageUrls) {
    try {
      if (u.startsWith('data:')) { images[u] = u; continue; }
      const r = await fetch(u);
      const b = Buffer.from(await r.arrayBuffer());
      images[u] = 'data:' + (r.headers.get('content-type') || 'image/png') + ';base64,' + b.toString('base64');
    } catch (e) { console.warn('image fetch failed', u.slice(0, 80), e.message); }
  }

  const meta = rec.meta && rec.meta.canvas || { w: 1094, h: 600 };
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#0a0a0a;overflow:hidden}canvas{display:block;width:${meta.w}px;height:${meta.h}px}
</style></head><body><canvas id="gl" width="${meta.w}" height="${meta.h}"></canvas><script>
const SETUP=${JSON.stringify(setup)};
const FRAMES=${JSON.stringify(frames)};
const IMAGES=${JSON.stringify(images)};
(function(){
const c=document.getElementById('gl');
const gl=c.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true});
if(!gl){document.body.textContent='WebGL2 unavailable';return;}
const map=new Map();
const CREATE=new Set(['createShader','createProgram','createBuffer','createTexture','createFramebuffer','createRenderbuffer','createVertexArray','createSampler']);
const IMG={};
let pending=Object.keys(IMAGES).length;
for(const k of Object.keys(IMAGES)){const im=new Image();im.onload=im.onerror=()=>{IMG[k]=im;pending--;};im.src=IMAGES[k];}
function dec(v){
 if(v===null||v===undefined)return v;
 if(v && v.__obj!==undefined)return map.get(v.__obj)||null;
 if(v && v.__buf){const bin=atob(v.data);const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
   switch(v.__buf){case 'Uint8Array':return u;case 'Uint16Array':return new Uint16Array(u.buffer);case 'Int32Array':return new Int32Array(u.buffer);case 'Float32Array':return new Float32Array(u.buffer);default:return u;}}
 if(v && v.__img)return IMG[v.__img]||null;
 if(v && v.__dataUrl)return IMG[v.__dataUrl]||null;
 if(Array.isArray(v))return v.map(dec);
 return v;
}
function run(e){if(e.m.indexOf('draw')===0)window.__draws=(window.__draws||0)+1;const a=e.a.map(dec);let r;
 if(e.m==='getUniformLocation'){r=gl.getUniformLocation(...a);if(e.r)map.set(e.r,r);return;}
 if(e.m==='getAttribLocation'){gl.getAttribLocation(...a);return;}
 r=gl[e.m](...a);
 if(e.r&&CREATE.has(e.m))map.set(e.r,r);
}
let setupDone=false;
window.__dbg={gl:gl,map:map,run:run,framesData:FRAMES};
let fi=0,frameCount=0;
function tick(){requestAnimationFrame(tick);if(pending>0)return;
 if(!setupDone){SETUP.forEach(run);setupDone=true;window.__dbg.err=gl.getError();}
 const f=FRAMES[fi%FRAMES.length];for(const e of f)run(e);fi++;frameCount++;
 window.__frames=frameCount;window.__frameCount=FRAMES.length;
}
tick();
})();
</script></body></html>`;
  fs.writeFileSync(outName, html, 'utf8');
  console.log(JSON.stringify({ out: outName, bytes: fs.statSync(outName).size,
    setup: setup.length, frames: frames.length, frameEntries: frames.reduce((n, f) => n + f.length, 0),
    images: Object.keys(images).length }, null, 2));
})().catch(e => { console.error('FATAL: ' + e.stack); process.exit(1); });
