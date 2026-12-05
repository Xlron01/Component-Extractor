if (typeof window.suidExtractorInitialized === 'undefined') {
window.suidExtractorInitialized = true;

// ═══════════════════════════════════════════════════════════════════════════════
//  Smart UI Decompiler — Modular Extraction Engine (Processor Pipeline)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Comprehensive style property allowlist ─────────────────────────────────────
const STYLE_PROPS = [
  // Layout & Box Model
  'display','position','top','right','bottom','left','z-index','float','clear',
  'box-sizing','overflow','overflow-x','overflow-y',
  // Dimensions
  'width','height','min-width','max-width','min-height','max-height',
  // Spacing
  'padding','padding-top','padding-right','padding-bottom','padding-left',
  'margin','margin-top','margin-right','margin-bottom','margin-left',
  // Flexbox
  'flex','flex-direction','flex-wrap','flex-flow',
  'justify-content','align-items','align-self','align-content',
  'flex-grow','flex-shrink','flex-basis','gap','row-gap','column-gap',
  'order',
  // Grid
  'grid-template-columns','grid-template-rows','grid-template-areas',
  'grid-column','grid-row','grid-area','grid-gap',
  // Background
  'background','background-color','background-image','background-position',
  'background-size','background-repeat','background-attachment','background-clip',
  'background-origin',
  // Typography
  'color','font','font-family','font-size','font-weight','font-style',
  'font-variant','line-height','letter-spacing','word-spacing',
  'text-align','text-decoration','text-transform','text-shadow',
  'text-overflow','white-space','word-break','word-wrap',
  'vertical-align',
  // Border
  'border','border-top','border-right','border-bottom','border-left',
  'border-width','border-style','border-color',
  'border-top-width','border-right-width','border-bottom-width','border-left-width',
  'border-top-style','border-right-style','border-bottom-style','border-left-style',
  'border-top-color','border-right-color','border-bottom-color','border-left-color',
  'border-radius',
  'border-top-left-radius','border-top-right-radius',
  'border-bottom-left-radius','border-bottom-right-radius',
  // Effects
  'box-shadow','opacity','visibility','filter','backdrop-filter',
  // Transform & Animation
  'transform','transform-origin','transform-style','perspective',
  'transition','animation',
  'animation-name','animation-duration','animation-delay','animation-timing-function',
  'animation-iteration-count','animation-direction','animation-fill-mode',
  'animation-play-state','animation-composition',
  // Misc
  'cursor','pointer-events','user-select','content',
  'outline','outline-width','outline-style','outline-color',
  'clip-path','mask','mask-image','mask-size','mask-position','mask-repeat',
  'mix-blend-mode','isolation','aspect-ratio',
  'object-fit','object-position',
  'list-style','list-style-type','list-style-position',
];

// Values that carry zero visual information — safe to skip
const SKIP_VALUES = new Set([
  'none','normal','initial','unset','inherit',
  'rgba(0, 0, 0, 0)','transparent','repeat',
]);

// ── Stop climbing when hitting editor wrappers / preview shells ───────────────
function findLogicalComponent(element) {
  let curr = element;
  let lastValid = element;

  while (curr && curr.tagName !== 'BODY' && curr.tagName !== 'HTML') {
    const className = (curr.className || '').toString().toLowerCase();
    const id = (curr.id || '').toString().toLowerCase();

    // Stop-words representing editor layouts or sandboxes
    if (
      className.includes('w-designer') ||
      className.includes('w-renderer') ||
      className.includes('designer-shell') ||
      className.includes('preview-shell') ||
      className.includes('editor-wrapper') ||
      className.includes('framer-preview') ||
      className.includes('sandbox-wrapper') ||
      id.includes('designer') ||
      id.includes('editor')
    ) {
      break;
    }

    const isLogicalWrapper =
      className.includes('wrapper') ||
      className.includes('container') ||
      className.includes('component') ||
      className.includes('section') ||
      className.includes('hero') ||
      ['SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'NAV'].includes(curr.tagName);

    if (isLogicalWrapper) {
      lastValid = curr;
      // If we hit a core structural tag, stop climbing immediately
      if (['SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN'].includes(curr.tagName)) {
        break;
      }
    }

    curr = curr.parentElement;
  }

  return lastValid;
}

// ── PROCESSOR 1: Relative Path Processor ──────────────────────────────────────
const RelativePathProcessor = {
  name: 'RelativePathProcessor',
  async process(context) {
    const baseURI = context.ownerDocument.baseURI;
    const resolveURL = (url) => {
      try {
        return new URL(url, baseURI).href;
      } catch {
        return url;
      }
    };

    const processElement = (el) => {
      if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
      if (el.hasAttribute('src')) {
        const src = el.getAttribute('src');
        if (src && !src.startsWith('data:') && !src.startsWith('blob:')) {
          el.setAttribute('src', resolveURL(src));
        }
      }
      if (el.hasAttribute('href')) {
        const href = el.getAttribute('href');
        if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
          el.setAttribute('href', resolveURL(href));
        }
      }
    };

    processElement(context.clonedElement);
    context.clonedElement.querySelectorAll('[src], [href]').forEach(processElement);

    if (context.iframeBackground) {
      processElement(context.iframeBackground);
      context.iframeBackground.querySelectorAll('[src], [href]').forEach(processElement);
    }
  }
};

// ── PROCESSOR 1b: Inline remote <img> assets so the clone works offline ───────
const ImageAssetProcessor = {
  name: 'ImageAssetProcessor',
  async process(context) {
    const imgs = [];
    const collect = (el) => {
      if (!el) return;
      if (el.tagName === 'IMG') imgs.push(el);
      el.querySelectorAll('img').forEach(i => imgs.push(i));
    };
    collect(context.clonedElement);
    collect(context.iframeBackground);

    for (const img of imgs.slice(0, 20)) {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('data:') || src.startsWith('blob:')) continue;
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage({ action: 'fetchImageAsDataUrl', url: src }, (res) => {
            if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
            if (!res || !res.success) return reject(new Error(res && res.error || 'image fetch failed'));
            resolve(res.dataUrl);
          });
        });
        img.setAttribute('src', dataUrl);
        context.appliedProcessors.push('ImageAssetProcessor');
      } catch (err) {
        console.warn('[SUID] ImageAssetProcessor kept remote src:', err);
      }
    }
  }
};

// ── PROCESSOR 2: Tailwind CSS Autodetect & Inject ─────────────────────────────
const TailwindProcessor = {
  name: 'TailwindProcessor',
  async process(context) {
    let hasTailwind = false;

    // Check script tags for Tailwind CDN
    const scripts = context.ownerDocument.querySelectorAll('script');
    for (const script of scripts) {
      if (script.src && script.src.includes('tailwindcss')) {
        hasTailwind = true;
        break;
      }
    }

    // Check stylesheets for Tailwind-specific rules
    if (!hasTailwind) {
      try {
        Array.from(context.ownerDocument.styleSheets).forEach(sheet => {
          try {
            Array.from(sheet.cssRules || []).forEach(rule => {
              if (rule.cssText && rule.cssText.includes('--tw-')) {
                hasTailwind = true;
              }
            });
          } catch {}
        });
      } catch {}
    }

    if (hasTailwind) {
      context.extraScripts.push('https://cdn.tailwindcss.com');
      context.appliedProcessors.push('TailwindProcessor');
    }
  }
};

// ── PROCESSOR 3: Unicorn Studio Animations Bundle ─────────────────────────────
const UnicornProcessor = {
  name: 'UnicornProcessor',
  async process(context) {
    const queryEl = (el) => {
      if (!el) return [];
      const res = [];
      if (el.hasAttribute && el.hasAttribute('data-us-project')) res.push(el);
      return res.concat(Array.from(el.querySelectorAll('[data-us-project]')));
    };

    const elements = queryEl(context.clonedElement);
    if (context.iframeBackground) {
      elements.push(...queryEl(context.iframeBackground));
    }

    if (elements.length === 0) return;

    let hasUnicornStudio = false;

    for (const el of elements) {
      const projectId = el.getAttribute('data-us-project');
      if (!projectId) continue;

      try {
        const sceneData = await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage({ action: 'fetchUnicornScene', projectId }, (res) => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError);
            } else if (res && res.success) {
              resolve(res.data);
            } else {
              reject(new Error(res ? res.error : 'Unknown background error'));
            }
          });
        });

        if (sceneData) {
          hasUnicornStudio = true;
          context.appliedProcessors.push('UnicornProcessor');
          const scriptId = `us-scene-${projectId}`;

          el.removeAttribute('data-us-project');
          el.setAttribute('data-us-project-src', scriptId);
          el.removeAttribute('data-us-initialized');
          el.removeAttribute('data-scene-id');
          el.querySelectorAll('canvas').forEach(canvas => canvas.remove());

          const script = context.ownerDocument.createElement('script');
          script.type = 'application/json';
          script.id = scriptId;
          script.textContent = JSON.stringify(sceneData);

          el.parentNode.insertBefore(script, el.nextSibling);
        }
      } catch (err) {
        console.warn(`[SUID] UnicornProcessor failed for project ${projectId}:`, err);
      }
    }

    if (hasUnicornStudio) {
      context.extraScripts.push('https://cdn.jsdelivr.net/gh/hiunicornstudio/unicornstudio.js@v1.4.29/dist/unicornStudio.umd.js');
      context.extraStyles.push(`
        /* Bootstrap Unicorn Studio offline initialization */
        document.addEventListener('DOMContentLoaded', function () {
          if (window.UnicornStudio && !window.UnicornStudio.isInitialized) {
            UnicornStudio.init();
            window.UnicornStudio.isInitialized = true;
          }
        });
      `);
    }
  }
};

// ── PROCESSOR 4: Spline 3D & Hidden Background Iframe Recovery ───────────────
const SplineProcessor = {
  name: 'SplineProcessor',
  async process(context) {
    const element = context.originalElement;
    const elWindow = context.ownerWindow;

    // Use findLogicalComponent here to bound the climbing brake for Spline backgrounds
    const wrapper = findLogicalComponent(element);
    if (!wrapper || wrapper === element) return;

    let bgContainer = null;
    const iframes = wrapper.querySelectorAll('iframe');
    for (const iframe of iframes) {
      if (element.contains(iframe)) continue;

      let curr = iframe;
      while (curr && curr !== wrapper) {
        const computed = elWindow.getComputedStyle(curr);
        const zIndex = computed.getPropertyValue('z-index');
        if (zIndex && !isNaN(parseInt(zIndex)) && parseInt(zIndex) < 0) {
          bgContainer = curr;
          break;
        }
        curr = curr.parentElement;
      }
      if (bgContainer) break;
    }

    if (bgContainer) {
      const bgClone = bgContainer.cloneNode(true);
      context.iframeBackground = bgClone;
      context.appliedProcessors.push('SplineProcessor');
      context.originalIframeBackground = bgContainer;

      // Override negative z-index so background iframe becomes visible
      bgClone.style.setProperty('z-index', '0', 'important');

      // Promote foreground elements on top of the iframe background
      const clone = context.clonedElement;
      const computedPosition = elWindow.getComputedStyle(element).position;
      if (computedPosition === 'static') {
        clone.style.setProperty('position', 'relative', 'important');
        clone.style.setProperty('z-index', '1', 'important');
      } else {
        const computedZIndex = elWindow.getComputedStyle(element).zIndex;
        if (computedZIndex === 'auto' || parseInt(computedZIndex) <= 0) {
          clone.style.setProperty('z-index', '1', 'important');
        }
      }
    }
  }
};

// ── LIVE DEPTH-IMAGE RECIPE ────────────────────────────────────────────────────
// Runtime-captured GLSL from React Bits Pro "Depth Image". It reproduces the
// full lighting pipeline (depth extraction -> 2 blur passes -> lit composite)
// instead of freezing a single frame, so the extracted component keeps the
// cursor-following light. Used only when the page/component matches this recipe;
// every other WebGL canvas still goes through CanvasFreezeProcessor.
const LIVE_VERT = `#version 300 es
in vec2 aPos; in vec2 aUv; out vec2 vUv;
void main(){ vUv=aUv; gl_Position=vec4(aPos,0.0,1.0); }`;

const LIVE_DEPTH_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uImage; uniform float uFromLight, uContrast, uInvert;
float luma(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}
void main(){
  float near=luma(textureLod(uImage,vUv,2.0).rgb);
  float wide=luma(textureLod(uImage,vUv,4.0).rgb);
  float bright=mix(near,wide,0.5);
  float depth=mix(1.0-vUv.y,bright,uFromLight);
  depth=clamp((depth-0.5)*uContrast+0.5,0.0,1.0);
  depth=mix(depth,1.0-depth,uInvert);
  fragColor=vec4(depth,depth,depth,1.0);
}`;

const LIVE_BLUR_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uSource; uniform vec2 uDirection; uniform float uRadius;
const int TAPS=16;
void main(){
  if(uRadius<0.5){fragColor=texture(uSource,vUv);return;}
  float sigma=uRadius*0.5, stride=uRadius/float(TAPS);
  float total=1.0, sum=texture(uSource,vUv).r;
  for(int i=1;i<=TAPS;i++){
    float offset=float(i)*stride;
    float weight=exp(-(offset*offset)/(2.0*sigma*sigma));
    vec2 shift=uDirection*offset;
    sum+=texture(uSource,vUv+shift).r*weight;
    sum+=texture(uSource,vUv-shift).r*weight;
    total+=weight*2.0;
  }
  float depth=sum/total;
  fragColor=vec4(depth,depth,depth,1.0);
}`;

const LIVE_MAIN_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uImage,uDepth; uniform vec2 uImageSize,uDepthSize,uResolution;
uniform vec3 uFallback,uBackground,uLight,uLightColor,uAmbientColor;
uniform float uContain,uIntensity,uFalloff,uAmbient,uColorPreserve;
uniform float uDisplacement,uNormalStrength,uDetail,uShadowIntensity,uShadowSoftness;
const int SHADOW_STEPS=12;
const float MIN_LIGHT_ANGLE=0.15, SOFTNESS_GROWTH=3.0;
const float DETAIL_LOD=3.0, DETAIL_TEXELS=8.0, GRADIENT_TEXELS=3.0;
float luma(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}
vec2 fitScale(){
  float plane=uResolution.x/uResolution.y, photo=uImageSize.x/uImageSize.y;
  vec2 s=vec2(1.0); bool wider=photo>plane;
  if(uContain>0.5) wider=!wider;
  if(wider) s.x=plane/photo; else s.y=photo/plane;
  return s;
}
vec2 depthGradient(vec2 uv,vec2 step){
  float l=texture(uDepth,uv-vec2(step.x,0.0)).r, r=texture(uDepth,uv+vec2(step.x,0.0)).r;
  float b=texture(uDepth,uv-vec2(0.0,step.y)).r, t=texture(uDepth,uv+vec2(0.0,step.y)).r;
  return vec2(r-l,t-b)*0.5;
}
vec2 detailGradient(vec2 uv,vec2 step){
  float l=luma(textureLod(uImage,uv-vec2(step.x,0.0),DETAIL_LOD).rgb);
  float r=luma(textureLod(uImage,uv+vec2(step.x,0.0),DETAIL_LOD).rgb);
  float b=luma(textureLod(uImage,uv-vec2(0.0,step.y),DETAIL_LOD).rgb);
  float t=luma(textureLod(uImage,uv+vec2(0.0,step.y),DETAIL_LOD).rgb);
  return vec2(r-l,t-b)*0.5;
}
void main(){
  float aspect=uResolution.x/uResolution.y;
  vec2 scale=fitScale(), uv=(vUv-0.5)*scale+0.5;
  if(uContain>0.5 && (uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0)){
    fragColor=vec4(uFallback,1.0); return;
  }
  vec2 worldPerUv=vec2(2.0*aspect,2.0)/scale;
  vec3 albedo=texture(uImage,uv).rgb;
  float depth=texture(uDepth,uv).r;
  vec2 step=vec2(GRADIENT_TEXELS)/uDepthSize;
  vec2 slope=depthGradient(uv,step)/(step*worldPerUv)*uDisplacement*uNormalStrength;
  vec2 fine=detailGradient(uv,vec2(DETAIL_TEXELS)/uImageSize)*uDetail*4.0;
  vec3 normal=normalize(vec3(-slope.x-fine.x,-slope.y-fine.y,1.0));
  vec3 surface=vec3((vUv-0.5)*vec2(2.0*aspect,2.0),(depth-1.0)*uDisplacement);
  vec3 toLight=uLight-surface;
  float dist=max(length(toLight),0.001);
  vec3 dir=toLight/dist;
  float occlusion=0.0;
  if(uShadowIntensity>0.0 && dir.z>0.0){
    float remaining=1.0-depth;
    vec2 rayUv=dir.xy/max(dir.z,MIN_LIGHT_ANGLE)*uDisplacement*remaining/worldPerUv;
    for(int i=0;i<SHADOW_STEPS;i++){
      float progress=(float(i)+1.0)/float(SHADOW_STEPS);
      float rayDepth=depth+remaining*progress;
      float blocker=texture(uDepth,uv+rayUv*progress).r;
      float softness=uShadowSoftness*(progress*SOFTNESS_GROWTH+1.0);
      occlusion=max(occlusion,clamp((blocker-rayDepth)/softness,0.0,1.0));
    }
  }
  float shadow=1.0-occlusion*uShadowIntensity;
  float lambert=max(dot(normal,dir),0.0);
  float attenuation=uIntensity/pow(dist,uFalloff);
  vec3 exposure=uAmbientColor*uAmbient+uLightColor*lambert*attenuation*shadow;
  exposure=mix(exposure,max(exposure,vec3(luma(albedo)*0.35)),uColorPreserve);
  vec3 color=1.0-exp(-albedo*exposure*1.1);
  color=uBackground+color*(1.0-uBackground);
  fragColor=vec4(color,1.0);
}`;

function buildDepthLiveScript(imageDataUrl) {
  return `(function(){
var SRC=${JSON.stringify(imageDataUrl)};
var VS=${JSON.stringify(LIVE_VERT)};
var D=${JSON.stringify(LIVE_DEPTH_FRAG)}, B=${JSON.stringify(LIVE_BLUR_FRAG)}, M=${JSON.stringify(LIVE_MAIN_FRAG)};
var c=document.querySelector('canvas[data-suid-live="depth-image"]');
if(!c)return;
var W=c.width,H=c.height,DW=512,DH=341;
var gl=c.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true});
if(!gl)return;
function sh(t,s){var x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(x));return x;}
function prog(v,f){var p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));return p;}
var pd=prog(VS,D),pb=prog(VS,B),pm=prog(VS,M);
var vao=gl.createVertexArray();gl.bindVertexArray(vao);
var vbo=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vbo);
gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,0,0,1,-1,1,0,-1,1,0,1,1,1,1,1]),gl.STATIC_DRAW);
[pd,pb,pm].forEach(function(p){var a=gl.getAttribLocation(p,'aPos');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,16,0);var b=gl.getAttribLocation(p,'aUv');gl.enableVertexAttribArray(b);gl.vertexAttribPointer(b,2,gl.FLOAT,false,16,8);});
function L(p,n){return gl.getUniformLocation(p,n);}
function f1(p,n,v){gl.uniform1f(L(p,n),v);} function f2(p,n,x,y){gl.uniform2f(L(p,n),x,y);} function f3(p,n,x,y,z){gl.uniform3f(L(p,n),x,y,z);}
function tex(w,h,data,filter){var t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;}
function fbo(){var t=tex(DW,DH,null,gl.LINEAR);var o=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,o);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);return {t:t,f:o};}
var fa=fbo(),fb=fbo(),imgTex=null,ready=false;
var im=new Image();im.onload=function(){gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);imgTex=tex(im.width,im.height,im,gl.LINEAR_MIPMAP_LINEAR);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.bindTexture(gl.TEXTURE_2D,imgTex);gl.generateMipmap(gl.TEXTURE_2D);ready=true;};im.src=SRC;
var light=[0,0,1.2],target=[0,0,1.2];
c.style.cursor='crosshair';
c.addEventListener('pointermove',function(e){var r=c.getBoundingClientRect();var ux=(e.clientX-r.left)/r.width,uy=1-(e.clientY-r.top)/r.height;target=[(ux-0.5)*2*(W/H),(uy-0.5)*2,1.2];});
function draw(){requestAnimationFrame(draw);if(!ready)return;for(var i=0;i<3;i++)light[i]+=(target[i]-light[i])*0.12;
gl.bindVertexArray(vao);
gl.bindFramebuffer(gl.FRAMEBUFFER,fa.f);gl.viewport(0,0,DW,DH);gl.useProgram(pd);
gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,imgTex);gl.uniform1i(L(pd,'uImage'),0);
f1(pd,'uFromLight',0.5);f1(pd,'uContrast',1.2);f1(pd,'uInvert',0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
gl.bindFramebuffer(gl.FRAMEBUFFER,fb.f);gl.useProgram(pb);
gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,fa.t);gl.uniform1i(L(pb,'uSource'),0);
f2(pb,'uDirection',1/DW,0);f1(pb,'uRadius',35);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
gl.bindFramebuffer(gl.FRAMEBUFFER,fa.f);gl.bindTexture(gl.TEXTURE_2D,fb.t);
f2(pb,'uDirection',0,1/DH);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);gl.useProgram(pm);
gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,imgTex);gl.uniform1i(L(pm,'uImage'),0);
gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,fa.t);gl.uniform1i(L(pm,'uDepth'),1);
f2(pm,'uImageSize',im.width,im.height);f2(pm,'uDepthSize',DW,DH);
f3(pm,'uFallback',0.0392,0.0392,0.0392);f3(pm,'uBackground',0.0392,0.0392,0.0392);
f2(pm,'uResolution',W,H);f1(pm,'uContain',0);
f3(pm,'uLight',light[0],light[1],light[2]);f3(pm,'uLightColor',1,1,1);
f1(pm,'uIntensity',6);f1(pm,'uFalloff',2.5);f1(pm,'uAmbient',0.02);f3(pm,'uAmbientColor',1,1,1);
f1(pm,'uColorPreserve',0);f1(pm,'uDisplacement',1.5);f1(pm,'uNormalStrength',1.5);f1(pm,'uDetail',0.8);
f1(pm,'uShadowIntensity',0.7);f1(pm,'uShadowSoftness',0.1);
gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
}
draw();
})();`;
}

const WebGLLiveProcessor = {
  name: 'WebGLLiveProcessor',

  async process(context) {
    const doc = context.ownerDocument;
    const path = doc.location && doc.location.pathname || '';
    const isRecipe =
      /\/depth-image(?:[/?#]|$)/i.test(path) ||
      /depth-image/i.test(context.originalElement.textContent || '');
    if (!isRecipe) return;

    // The source photo is not a DOM <img> — it is uploaded straight to WebGL.
    // performance.resource entries still expose its URL.
    const candidates = performance.getEntriesByType('resource')
      .filter(e => e.initiatorType === 'img' || /\.(jpe?g|png|webp|avif)(\?|$)/i.test(e.name))
      .sort((a, b) => (b.transferSize || 0) - (a.transferSize || 0));
    if (!candidates.length) return;
    const imageUrl = candidates[0].name;

    let imageDataUrl;
    try {
      imageDataUrl = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: 'fetchImageAsDataUrl', url: imageUrl }, (res) => {
          if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
          if (!res || !res.success) return reject(new Error(res && res.error || 'image fetch failed'));
          resolve(res.dataUrl);
        });
      });
    } catch (err) {
      console.warn('[SUID] WebGLLiveProcessor image fetch failed:', err);
      return; // CanvasFreezeProcessor will produce the static fallback
    }

    const originals = [context.originalElement, ...context.originalElement.querySelectorAll('canvas')];
    const clones = [context.clonedElement, ...context.clonedElement.querySelectorAll('canvas')];
    let replaced = 0;

    for (let i = 0; i < originals.length; i++) {
      const orig = originals[i], cl = clones[i];
      if (!orig || orig.tagName !== 'CANVAS' || !cl || cl.tagName !== 'CANVAS') continue;
      const r = orig.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;

      const live = doc.createElement('canvas');
      live.width = Math.round(r.width);
      live.height = Math.round(r.height);
      live.setAttribute('data-suid-live', 'depth-image');
      live.setAttribute('style', (cl.getAttribute('style') || '') +
        `;display:block;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;`);

      const script = doc.createElement('script');
      script.textContent = buildDepthLiveScript(imageDataUrl);

      if (cl === context.clonedElement) {
        // Clicking the canvas itself makes it the clone root: it has no parent
        // to host the replay script, so give it a thin wrapper.
        const wrapper = doc.createElement('div');
        wrapper.setAttribute('style',
          `display:block;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;`);
        cl.replaceWith(wrapper);
        wrapper.appendChild(live);
        wrapper.appendChild(script);
        context.clonedElement = wrapper;
      } else {
        cl.replaceWith(live);
        live.parentNode.insertBefore(script, live.nextSibling);
      }
      replaced++;
    }
    if (replaced) {
      context.liveWebGLCount = replaced;
      context.appliedProcessors.push('WebGLLiveProcessor');
    }
  }
};

// ── PROCESSOR 4c: Generic WebGL command replay (fallback, no recipes) ──────────
// Reads the log captured by the document_start MAIN-world recorder and emits a
// standalone replay of the recorded draw calls. A static compositor frame is
// embedded underneath and is revealed automatically if replay setup fails.
function buildGenericReplayScript(log, images, overrides) {
  const frames = [];
  let current = [];
  for (const e of log) {
    if (e.m === 'clear' && current.length) { frames.push(current); current = []; }
    current.push(e);
  }
  if (current.length) frames.push(current);
  // The pre-render setup (object creation, shader compilation, render-target
  // allocation) must run ONCE: the frame loop cycles FRAMES forever, so leaving
  // it in frame 0 would re-create every program/texture/framebuffer on each
  // cycle. Move it to SETUP; when the log has no frame boundary at all, keep
  // cycling the whole log (the old behavior).
  const setup = frames.length > 1 ? frames.shift() : [];
  const pointerOverrides = Array.isArray(overrides) ? overrides : [];

  return `(function(){
var SETUP=${JSON.stringify(setup)}, FRAMES=${JSON.stringify(frames)}, IMAGES=${JSON.stringify(images)}, OVERRIDES=${JSON.stringify(pointerOverrides)};
var c=document.querySelector('canvas[data-suid-generic-replay]');
if(!c||!FRAMES.length)return;
var fallback=c.parentNode&&c.parentNode.querySelector('img[data-suid-static-fallback]');
var gl=c.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true});
function fail(e){window.__suidReplayError=String(e);if(fallback)fallback.style.display='block';c.style.display='none';}
if(!gl){fail('WebGL2 unavailable');return;}
 // Firefox only makes float / half-float COLOR attachments renderable once the
 // extension is explicitly requested (Chrome activates several by default, and
 // the source page requested it — a getExtension call is not a recordable GL
 // command, so the log could never carry it). Without this, recorded RGBA16F /
 // RGBA32F render targets attach into FRAMEBUFFER_UNSUPPORTED and every draw and
 // clear raises GL_INVALID_FRAMEBUFFER_OPERATION (1286).
 gl.getExtension('EXT_color_buffer_float');
 gl.getExtension('EXT_color_buffer_half_float');
 gl.getExtension('OES_texture_float_linear');
 function lerpPoints(points,x){
  if(!points||!points.length)return 0;
  if(x<=points[0][0])return points[0][1];
  for(var q=1;q<points.length;q++){if(x<=points[q][0]){var a=points[q-1],b=points[q];
   var t=(x-a[0])/(b[0]-a[0]||1);return a[1]+(b[1]-a[1])*t;}}
  return points[points.length-1][1];
 }
 var PSTATE=OVERRIDES.map(function(o){return {loc:o.loc,program:o.program,method:o.method,name:o.name,
   target:o.components.map(function(){return null;}),cur:o.components.map(function(cp){return cp&&cp.points?cp.points[0][1]:0;}),
   original:null};});
 window.__suidPointerState=PSTATE;
 function publishState(){var n=document.getElementById('__suid_replay_state__');
  if(!n){n=document.createElement('script');n.id='__suid_replay_state__';n.type='application/json';document.body.appendChild(n);}
  n.textContent=JSON.stringify({pointer:PSTATE.map(function(s){return {target:s.target,cur:s.cur};}),frames:fi||0});
 }
 function pointerInput(e){
  var r=c.getBoundingClientRect(),fx=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),
      fy=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));
  PSTATE.forEach(function(s,si){var comps=OVERRIDES[si].components;
   s.target=comps.map(function(cp,i){if(!cp||!cp.points)return s.cur[i];return lerpPoints(cp.points,i===0?fx:fy);});});
  publishState();
 }
 function restorePointer(){PSTATE.forEach(function(s){if(s.original)s.target=s.original.slice();});publishState();}
 c.addEventListener('pointermove',pointerInput,{passive:true});
 c.addEventListener('pointerleave',restorePointer,{passive:true});
 c.addEventListener('pointercancel',restorePointer,{passive:true});
var map=new Map(), IMG={}, pending=Object.keys(IMAGES).length;
var CREATE=new Set(['createShader','createProgram','createBuffer','createTexture','createFramebuffer','createRenderbuffer','createVertexArray','createSampler']);
Object.keys(IMAGES).forEach(function(k){var im=new Image();im.onload=im.onerror=function(){IMG[k]=this;pending--;};im.src=IMAGES[k];});
function dec(v){
 if(v===null||v===undefined)return v;
 if(v&&v.__obj!==undefined)return map.get(v.__obj)||null;
 if(v&&v.__buf){var bin=atob(v.data),u=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  if(v.__buf==='Uint8Array')return u; if(v.__buf==='Uint16Array')return new Uint16Array(u.buffer);
  if(v.__buf==='Int32Array')return new Int32Array(u.buffer); if(v.__buf==='Float32Array')return new Float32Array(u.buffer); return u;}
 if(v&&v.__img)return IMG[v.__img]||null;
 if(v&&v.__dataUrl)return IMG[v.__dataUrl]||null;
 if(Array.isArray(v))return v.map(dec);
 return v;
}
function run(e){var a=e.a.map(dec);var r;
 for(var pi=0;pi<PSTATE.length;pi++){var ps=PSTATE[pi];
  if(e.m===ps.method && e.a[0] && e.a[0].__obj===ps.loc){
   if(!ps.original)ps.original=a.slice(1);
   for(var cj=0;cj<ps.cur.length;cj++){
    var tv=ps.target[cj];
    if(tv!==null)a[1+cj]=tv;
   }
  }
 }
 if(e.m==='getUniformLocation'){r=gl.getUniformLocation.apply(gl,a);if(e.r)map.set(e.r,r);return;}
 if(e.m==='getAttribLocation'){gl.getAttribLocation.apply(gl,a);return;}
 r=gl[e.m].apply(gl,a);if(e.r&&CREATE.has(e.m))map.set(e.r,r);
}
var ready=false;
function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;
 PSTATE.forEach(function(s){for(var k=0;k<s.cur.length;k++){var tv=s.target[k];if(tv!==null)s.cur[k]+=(tv-s.cur[k])*0.18;}});
 var f=FRAMES[fi%FRAMES.length];try{for(var i=0;i<f.length;i++)run(f[i]);}catch(err){fail(err);ready=false;return;}
 var ge=gl.getError();if(ge!==0&&ge!==1280){fail('GL error during frame: '+ge);ready=false;return;}
 if(ge===1280)window.__suidReplaySetupError=1280;
 fi++;window.__suidReplayFrames=fi;publishState();
}
var fi=0;
function start(){try{SETUP.forEach(run);}catch(err){fail(err);return;}
 var setupError=gl.getError();if(setupError!==0){window.__suidReplaySetupError=setupError;publishState();}
 if(fallback)fallback.style.display='none';
 ready=true;
}
(function wait(){if(pending>0){setTimeout(wait,80);return;}start();tick();})();
})();`;
}

const GenericRecorderProcessor = {
  name: 'GenericRecorderProcessor',

  async process(context) {
    if (context.liveWebGLCount) return; // Specialized recipe always wins.
    const node = context.ownerDocument.getElementById('__suid_webgl_recording__');
    if (!node || !node.textContent) return;
    let data;
    try { data = JSON.parse(node.textContent); } catch (_) { return; }
    const log = data.log || [];
    if (!log.length) return;

    const images = {};
    const fetchImage = (url) => new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'fetchImageAsDataUrl', url }, (res) => {
        if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
        if (!res || !res.success) return reject(new Error(res && res.error || 'image fetch failed'));
        resolve(res.dataUrl);
      });
    });
    for (const e of log) {
      for (const a of e.a || []) {
        if (!a || typeof a !== 'object') continue;
        if (a.__dataUrl && !images[a.__dataUrl]) images[a.__dataUrl] = a.__dataUrl;
        if (a.__img && a.__img !== 'tainted' && !images[a.__img]) {
          try { images[a.__img] = await fetchImage(a.__img); }
          catch (_) { console.warn('[SUID] GenericRecorder image skipped:', a.__img.slice(0, 80)); }
        }
      }
    }

    const captureFrame = (rect) => new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'captureCanvas', rect,
        scale: (context.ownerWindow.top || context.ownerWindow).devicePixelRatio || 1 }, (res) => {
        if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
        if (!res || !res.success) return reject(new Error(res && res.error || 'capture failed'));
        if (res.meta) { (context.captureLog = context.captureLog || []).push(res.meta); }
        resolve(res.dataUrl);
      });
    });
    const viewportRect = (el) => {
      const r = el.getBoundingClientRect();
      let x = r.left, y = r.top, win = el.ownerDocument.defaultView;
      while (win && win !== win.top && win.frameElement) {
        const fr = win.frameElement.getBoundingClientRect();
        x += fr.left; y += fr.top; win = win.top;
      }
      return { x, y, width: r.width, height: r.height };
    };

    const originals = [context.originalElement, ...context.originalElement.querySelectorAll('canvas')];
    const clones = [context.clonedElement, ...context.clonedElement.querySelectorAll('canvas')];
    for (let i = 0; i < originals.length; i++) {
      const orig = originals[i], cl = clones[i];
      if (!orig || orig.tagName !== 'CANVAS' || !cl || cl.tagName !== 'CANVAS') continue;
      const r = viewportRect(orig);
      if (r.width < 2 || r.height < 2) continue;
      const topWin = context.ownerWindow.top || context.ownerWindow;
      const left = Math.max(0, Math.round(r.x));
      const top = Math.max(0, Math.round(r.y));
      const clip = {
        x: left, y: top,
        width: Math.min(Math.round(r.width), topWin.innerWidth - left),
        height: Math.min(Math.round(r.height), topWin.innerHeight - top)
      };

      let staticUrl = null;
      if (clip.width > 1 && clip.height > 1) {
        try { staticUrl = await captureFrame(clip); } catch (_) {}
      }
      if (!staticUrl) continue; // keep the static path intact

      const w = Math.round(r.width), hgt = Math.round(r.height);
      const wrapper = context.ownerDocument.createElement('div');
      wrapper.setAttribute('style', `position:relative;width:${w}px;height:${hgt}px;overflow:hidden;`);
      wrapper.setAttribute('data-suid-generic-replay', 'true');

      const fallback = context.ownerDocument.createElement('img');
      fallback.src = staticUrl;
      fallback.alt = '';
      fallback.setAttribute('data-suid-static-fallback', 'true');
      fallback.setAttribute('style', `position:absolute;inset:0;width:${w}px;height:${hgt}px;object-fit:cover;`);
      wrapper.appendChild(fallback);

      const live = context.ownerDocument.createElement('canvas');
      live.width = w; live.height = hgt;
      live.setAttribute('data-suid-generic-replay', 'true');
      live.setAttribute('style', `position:absolute;inset:0;width:${w}px;height:${hgt}px;`);
      wrapper.appendChild(live);

      const script = context.ownerDocument.createElement('script');
      script.textContent = buildGenericReplayScript(log, images,
        window.__suidPointerModel || []);
      wrapper.appendChild(script);

      if (cl === context.clonedElement) context.clonedElement = wrapper;
      else cl.replaceWith(wrapper);
      context.genericReplayCount = (context.genericReplayCount || 0) + 1;
      context.appliedProcessors.push('GenericRecorderProcessor');
    }
  }
};

// ── PROCESSOR 4b: Canvas / WebGL visual freeze (compositor frame capture) ──────
// A cloned <canvas> is blank: its pixels live in WebGL memory, not in the DOM.
// toDataURL() is also blank for preserveDrawingBuffer:false contexts. The only
// reliable source is a screenshot of the visible compositor frame, requested
// from the background service worker (chrome.tabs.captureVisibleTab).
const CanvasFreezeProcessor = {
  name: 'CanvasFreezeProcessor',

  async process(context) {
    const viewportRect = (el) => {
      const r = el.getBoundingClientRect();
      let x = r.left;
      let y = r.top;
      let win = el.ownerDocument.defaultView;
      // Walk nested iframes: inner rects are relative to their own frame.
      while (win && win !== win.top && win.frameElement) {
        const fr = win.frameElement.getBoundingClientRect();
        x += fr.left;
        y += fr.top;
        win = win.top;
      }
      return { x, y, width: r.width, height: r.height };
    };

    const captureFrame = (rect) => new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'captureCanvas', rect,
        scale: (context.ownerWindow.top || context.ownerWindow).devicePixelRatio || 1 }, (res) => {
        if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
        if (!res || !res.success) return reject(new Error(res && res.error || 'Canvas capture refused'));
        if (res.meta) { (context.captureLog = context.captureLog || []).push(res.meta); }
        resolve(res.dataUrl);
      });
    });

    // Walk original and clone in parallel so indices stay aligned even when
    // other processors have already rewritten parts of the clone.
    const originals = [context.originalElement, ...context.originalElement.querySelectorAll('*')];
    const clones = [context.clonedElement, ...context.clonedElement.querySelectorAll('*')];

    for (let i = 0; i < originals.length; i++) {
      const orig = originals[i];
      const cl = clones[i];
      if (!orig || orig.tagName !== 'CANVAS' || !cl || cl.tagName !== 'CANVAS') continue;
      // A live WebGL replay (recipe or generic) already owns this canvas.
      if (cl.hasAttribute('data-suid-live') || cl.hasAttribute('data-suid-generic-replay')) continue;

      const r = viewportRect(orig);
      if (r.width < 2 || r.height < 2) continue; // offscreen / collapsed canvas

      const topWin = context.ownerWindow.top || context.ownerWindow;
      const left = Math.max(0, Math.round(r.x));
      const top = Math.max(0, Math.round(r.y));
      const clip = {
        x: left,
        y: top,
        width: Math.min(Math.round(r.width), topWin.innerWidth - left),
        height: Math.min(Math.round(r.height), topWin.innerHeight - top)
      };
      if (clip.width < 2 || clip.height < 2) continue;

      try {
        const dataUrl = await captureFrame(clip);

        const img = context.ownerDocument.createElement('img');
        img.src = dataUrl;
        img.alt = '';
        img.setAttribute('data-suid-canvas-freeze', 'true');
        // Keep the flattened computed styles, then override geometry/rendering.
        const existingStyle = cl.getAttribute('style') || '';
        img.setAttribute('style',
          `${existingStyle};display:block;width:${Math.round(r.width)}px;` +
          `height:${Math.round(r.height)}px;object-fit:cover;max-width:100%;`);
        if (cl === context.clonedElement) {
          const wrapper = context.ownerDocument.createElement('div');
          wrapper.setAttribute('style',
            `display:block;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;`);
          wrapper.appendChild(img);
          context.clonedElement = wrapper;
        } else {
          cl.replaceWith(img);
        }
        context.canvasFreezeCount = (context.canvasFreezeCount || 0) + 1;
        context.appliedProcessors.push('CanvasFreezeProcessor');
      } catch (err) {
        console.warn('[SUID] CanvasFreezeProcessor skipped a canvas:', err);
      }
    }
  }
};

// ── CSS animation + Open Shadow DOM support (bounded, DOM/CSS only) ───────────
const CSS_SHADOW_LIMITS = Object.freeze({ maxDepth: 8, maxNodes: 2000 });

function inlineComputedStyle(orig, elWindow) {
  const computed = elWindow.getComputedStyle(orig);
  let inline = '';
  STYLE_PROPS.forEach(prop => {
    const val = computed.getPropertyValue(prop);
    if (val && !SKIP_VALUES.has(val.trim())) inline += `${prop}:${val};`;
  });
  for (let i = 0; i < computed.length; i++) {
    const p = computed[i];
    if (p.startsWith('--')) {
      const v = computed.getPropertyValue(p).trim();
      if (v) inline += `${p}:${v};`;
    }
  }
  return inline;
}

function cloneComposedTree(orig, doc, elWindow, state) {
  if (state.nodes >= CSS_SHADOW_LIMITS.maxNodes) {
    state.limitations.push('shadow-node-limit-reached');
    return doc.createTextNode('');
  }
  state.nodes++;
  const cl = orig.cloneNode(false);
  // A cloned script that builds shadow roots would re-run in the standalone
  // artifact and overwrite the reconstructed declarative shadow DOM.
  if (orig.tagName === 'SCRIPT' && /attachShadow/.test(orig.textContent || '')) {
    cl.setAttribute('type', 'text/plain');
  }
  try { cl.setAttribute('style', inlineComputedStyle(orig, elWindow)); } catch (_) {}
  cl.setAttribute('data-suid', `suid-${Math.random().toString(36).substr(2, 9)}`);
  Array.from(orig.childNodes).forEach(node => {
    if (node.nodeType === Node.ELEMENT_NODE) cl.appendChild(cloneComposedTree(node, doc, elWindow, state));
    else cl.appendChild(node.cloneNode(true));
  });

  let shadow = null;
  try { shadow = orig.shadowRoot; } catch (_) {}
  if (shadow) {
    state.roots++;
    if (state.depth >= CSS_SHADOW_LIMITS.maxDepth) {
      state.limitations.push('shadow-depth-limit-reached');
    } else {
      state.depth++;
      const holder = doc.createElement('div');
      // Keyframes live in their CSS scope: document-level @keyframes are not visible
      // inside a shadow tree, so every name used there must be copied into this root.
      try {
        const shadowNames = collectAnimationNames(shadow, elWindow);
        animationNamesFromMarkup(shadow.innerHTML || shadow.textContent).forEach(n => shadowNames.add(n));
        if (shadowNames.size) {
          const nestedCtx = { cssLimitations: [], animationInfo: null };
          const nestedCSS = harvestKeyframes(orig, shadowNames, nestedCtx);
          if (nestedCSS) {
            const st = doc.createElement('style');
            st.textContent = nestedCSS;
            holder.appendChild(st);
          }
          nestedCtx.cssLimitations.forEach(l => state.limitations.push('shadow-' + l));
        }
      } catch (err) {
        state.limitations.push('shadow-keyframes-failed:' + String(err && err.message || err).slice(0, 100));
      }
      Array.from(shadow.childNodes).forEach(node => {
        if (node.nodeType === Node.ELEMENT_NODE) holder.appendChild(cloneComposedTree(node, doc, elWindow, state));
        else holder.appendChild(node.cloneNode(true));
      });
      // Some engines upgrade a shadowrootmode template on append and empty its
      // children. Keep the exact serialized markup and restore it at output build.
      const shadowId = 'suid-shadow-' + (state.roots) + '-' + Math.random().toString(36).slice(2, 8);
      const serialized = holder.innerHTML;
      state.templates[shadowId] = serialized;
      // A neutral marker survives serialization where a shadowrootmode template
      // may be upgraded/emptied by the browser. The final HTML rewrites it.
      const marker = doc.createElement('span');
      marker.setAttribute('data-suid-shadow-marker', shadowId);
      marker.setAttribute('style', 'display:none');
      cl.appendChild(marker);
      state.depth--;
      // Adopted stylesheets, when exposed by the browser, are kept as links only if
      // they are inline <style> nodes; raw sheet contents are not fetched here.
      if (shadow.adoptedStyleSheets && shadow.adoptedStyleSheets.length) {
        state.limitations.push('adopted-stylesheets-not-serialized');
      }
      if (shadow.querySelector && shadow.querySelector('slot')) state.hasSlots = true;
    }
  }
  return cl;
}

function collectAnimationNames(element, elWindow) {
  const names = new Set();
  const visit = el => {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
    let value = '';
    try { value = elWindow.getComputedStyle(el).getPropertyValue('animation-name') || ''; } catch (_) {}
    String(value).split(',').forEach(n => {
      const clean = n.trim().replace(/['"]/g, '');
      if (clean && clean !== 'none') names.add(clean);
    });
    ['::before', '::after'].forEach(pseudo => {
      try {
        const v = elWindow.getComputedStyle(el, pseudo).getPropertyValue('animation-name') || '';
        String(v).split(',').forEach(n => { const c = n.trim(); if (c && c !== 'none') names.add(c); });
      } catch (_) {}
    });
    Array.from(el.children).forEach(visit);
    let shadow = null;
    try { shadow = el.shadowRoot; } catch (_) {}
    if (shadow) Array.from(shadow.children).forEach(visit);
  };
  visit(element);
  return names;
}

function animationNamesFromMarkup(markup) {
  const names = new Set();
  const text = String(markup || '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const re = /(?:^|[;{\s])animation(?:-name)?\s*:\s*([^;}\n]+)/gi;
  let m;
  while ((m = re.exec(text))) {
    m[1].split(',').forEach(part => {
      const token = part.trim().split(/\s+/)[0].replace(/^['"]|['"]$/g, '');
      if (token && !/^(none|initial|inherit|unset|reverse|alternate|alternate-reverse|normal|running|paused|infinite|ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|forwards|backwards|both|[\d.]+s|[\d.]+ms)/i.test(token)) names.add(token);
    });
  }
  return names;
}

function composedElementsOf(root) {
  const out = [];
  const visit = node => {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return;
    out.push(node);
    Array.from(node.children).forEach(visit);
    let shadow = null;
    try { shadow = node.shadowRoot; } catch (_) {}
    if (shadow) Array.from(shadow.children).forEach(visit);
  };
  visit(root);
  return out;
}

function collectStylesheets(element) {
  const sheets = [];
  const doc = element.ownerDocument;
  try { Array.from(doc.styleSheets).forEach(s => sheets.push(s)); } catch (_) {}
  const visit = el => {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
    if (el.tagName === 'STYLE' && el.sheet) sheets.push(el.sheet);
    Array.from(el.children).forEach(visit);
    let shadow = null;
    try { shadow = el.shadowRoot; } catch (_) {}
    if (shadow) {
      Array.from(shadow.querySelectorAll('style')).forEach(s => { if (s.sheet) sheets.push(s.sheet); });
      if (shadow.adoptedStyleSheets) Array.from(shadow.adoptedStyleSheets).forEach(s => sheets.push(s));
      Array.from(shadow.children).forEach(visit);
    }
  };
  visit(element);
  return sheets;
}

function harvestKeyframes(element, names, context) {
  const found = new Set();
  let css = '';
  let inaccessible = 0;
  const subtree = composedElementsOf(element);
  const collectRuleNames = rule => {
    try {
      if (rule.type !== CSSRule.STYLE_RULE || !rule.selectorText) return;
      const selectors = rule.selectorText.split(',').map(s => s.trim());
      const used = selectors.some(sel => subtree.some(el => {
        try { return el.matches(sel); } catch (_) { return false; }
      }));
      if (used) animationNamesFromMarkup(rule.style.cssText).forEach(n => names.add(n));
    } catch (_) {}
  };
  const wanted = name => names.has(name) || names.has(String(name).replace(/^-webkit-/, ''));
  const walkRules = rules => Array.from(rules || []).forEach(rule => {
    try {
      const isKeyframes = (typeof CSSRule !== 'undefined' && rule.type === CSSRule.KEYFRAMES_RULE) ||
        /^@(-webkit-)?keyframes\b/i.test(rule.cssText || '');
      if (isKeyframes && rule.name && wanted(rule.name)) {
        css += rule.cssText + '\n';
        found.add(rule.name);
      } else {
        collectRuleNames(rule);
        if (rule.cssRules) walkRules(rule.cssRules);
      }
    } catch (_) { inaccessible++; }
  });
  collectStylesheets(element).forEach(sheet => {
    try { walkRules(sheet.cssRules); }
    catch (_) { inaccessible++; }
  });
  const missing = Array.from(names).filter(n => !found.has(n) && !found.has('-webkit-' + n));
  if (inaccessible) context.cssLimitations.push(`inaccessible-stylesheets:${inaccessible}`);
  if (missing.length) context.cssLimitations.push('missing-keyframes:' + missing.join(','));
  context.animationInfo = { names: Array.from(names), found: Array.from(found), missing, inaccessible };
  return css;
}

// ── PROCESSOR 5: Absolute Positioning Styles & Dimensional Flattening ─────────
const StyleFlatteningProcessor = {
  name: 'StyleFlatteningProcessor',
  async process(context) {
    const elWindow = context.ownerWindow;

    const inlineStylesForTree = (origEl, cloneEl) => {
      const originals = [origEl, ...origEl.querySelectorAll('*')];
      const clones    = [cloneEl,   ...cloneEl.querySelectorAll('*')];

      originals.forEach((orig, i) => {
        const cl = clones[i];
        if (!cl || orig.nodeType !== Node.ELEMENT_NODE) return;

        const computed = elWindow.getComputedStyle(orig);
        const position = computed.getPropertyValue('position');

        cl.setAttribute('style', inlineComputedStyle(orig, elWindow));

        // Tech Lead Check: Read live layout from originalElement, apply to clonedElement
        if (position === 'absolute' || position === 'fixed') {
          const rect = orig.getBoundingClientRect();
          cl.style.setProperty('position', position, 'important');
          cl.style.setProperty('width', `${rect.width}px`, 'important');
          cl.style.setProperty('height', `${rect.height}px`, 'important');

          ['top', 'left', 'right', 'bottom'].forEach(prop => {
            const val = computed.getPropertyValue(prop);
            if (val && val !== 'auto') {
              cl.style.setProperty(prop, val, 'important');
            }
          });
        }

        // Pseudo-elements handling
        const uid = `suid-${Math.random().toString(36).substr(2, 9)}`;
        cl.setAttribute('data-suid', uid);

        ['::before', '::after'].forEach(pseudo => {
          const ps      = elWindow.getComputedStyle(orig, pseudo);
          const content = ps.getPropertyValue('content');
          if (!content || content === 'none' || content === 'normal' || content === '""' || content === "''") return;

          let rules = `content:${content};`;
          STYLE_PROPS.forEach(prop => {
            const val = ps.getPropertyValue(prop);
            if (val && !SKIP_VALUES.has(val.trim())) rules += `${prop}:${val};`;
          });
          context.pseudoCSS += `[data-suid="${uid}"]${pseudo}{${rules}}\n`;
        });
      });
    };

    const rootOrig = context.originalElement;
    const rootClone = context.clonedElement;
    const rootComputed = elWindow.getComputedStyle(rootOrig);
    const rootRect = rootOrig.getBoundingClientRect();

    // 1. Flatten all child elements inside the tree first
    inlineStylesForTree(rootOrig, rootClone);

    // 2. Freeze the outer Layout structure of the main Root Container
    rootClone.style.setProperty('width', `${rootRect.width}px`, 'important');
    rootClone.style.setProperty('max-width', '100%', 'important');
    rootClone.style.setProperty('box-sizing', 'border-box', 'important');

    const ml = rootComputed.getPropertyValue('margin-left');
    const mr = rootComputed.getPropertyValue('margin-right');
    if (ml && mr) {
      rootClone.style.setProperty('margin-left', ml, 'important');
      rootClone.style.setProperty('margin-right', mr, 'important');
    }

    const display = rootComputed.getPropertyValue('display');
    if (display) {
      rootClone.style.setProperty('display', display, 'important');
    }

    // Flatten style of background element if present
    if (context.iframeBackground && context.originalIframeBackground) {
      inlineStylesForTree(context.originalIframeBackground, context.iframeBackground);
    }
    // CSS animation dependencies: only keyframes actually referenced by the selected
    // subtree (including its accessible shadow roots) are copied.
    try {
      const animNames = collectAnimationNames(rootOrig, elWindow);
      animationNamesFromMarkup(rootOrig.outerHTML).forEach(n => animNames.add(n));
      context.animationCSS = harvestKeyframes(rootOrig, animNames, context);
    } catch (err) {
      context.cssLimitations.push('keyframe-harvest-failed:' + String(err && err.message || err).slice(0, 120));
    }
    context.appliedProcessors.push('StyleFlatteningProcessor');
  }
};

// ── MODE A: Full-document capture (iframes / sandboxes) ──────────────────────
// An iframe preview document contains the live <canvas> but no runnable scripts
// once detached, so a raw outerHTML export renders a blank white page. Freeze
// each canvas into a compositor frame and pin the parent theme explicitly.
async function extractFullDocument(element) {
  const doc = element.ownerDocument;
  const win = doc.defaultView || window;
  const clone = doc.documentElement.cloneNode(true);

  const viewportRect = (el) => {
    const r = el.getBoundingClientRect();
    let x = r.left, y = r.top;
    let w = el.ownerDocument.defaultView;
    while (w && w !== w.top && w.frameElement) {
      const fr = w.frameElement.getBoundingClientRect();
      x += fr.left; y += fr.top;
      w = w.top;
    }
    return { x, y, width: r.width, height: r.height };
  };

  const captureFrame = (rect) => new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action: 'captureCanvas', rect,
      scale: (win.top || win).devicePixelRatio || 1 }, (res) => {
      if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
      if (!res || !res.success) return reject(new Error(res && res.error || 'capture failed'));
      resolve(res.dataUrl);
    });
  });

  const originals = Array.from(doc.querySelectorAll('canvas'));
  const clones = Array.from(clone.querySelectorAll('canvas'));
  let frozenCount = 0;
  for (let i = 0; i < originals.length; i++) {
    const orig = originals[i], cl = clones[i];
    if (!cl) continue;
    const r = viewportRect(orig);
    if (r.width < 2 || r.height < 2) continue;
    const topWin = win.top || win;
    const left = Math.max(0, Math.round(r.x));
    const top = Math.max(0, Math.round(r.y));
    const clip = {
      x: left, y: top,
      width: Math.min(Math.round(r.width), topWin.innerWidth - left),
      height: Math.min(Math.round(r.height), topWin.innerHeight - top)
    };
    if (clip.width < 2 || clip.height < 2) continue;
    try {
      const dataUrl = await captureFrame(clip);
      const img = doc.createElement('img');
      img.src = dataUrl;
      img.alt = '';
      img.setAttribute('data-suid-canvas-freeze', 'true');
      img.setAttribute('style', `display:block;width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;`);
      cl.replaceWith(img);
      frozenCount++;
    } catch (err) {
      console.warn('[SUID] Full-document canvas freeze failed:', err);
    }
  }

  // The iframe inherits its dark theme from the host page, not from itself.
  const htmlComputed = win.getComputedStyle(doc.documentElement);
  const bodyComputed = win.getComputedStyle(doc.body || doc.documentElement);
  let bg = bodyComputed.backgroundColor;
  if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') {
    bg = htmlComputed.getPropertyValue('--background') || '#0a0a0a';
  }
  const themeStyle = doc.createElement('style');
  themeStyle.textContent =
    `html,body{background:${String(bg).trim() || '#0a0a0a'}!important;color:#fff;margin:0;min-height:100%;}`;
  const head = clone.querySelector('head') || clone;
  head.appendChild(themeStyle);

  return {
    html: '<!DOCTYPE html>\n' + clone.outerHTML,
    css: '',
    mode: 'full-document',
    trace: [{ name: 'FullDocumentCapture', status: 'completed', applied: true },
            { name: 'FullDocumentCanvasFreeze', status: 'completed', applied: frozenCount > 0, frozenCanvases: frozenCount }],
  };
}

// ── MODE B: Pipeline-based standalone element extraction ─────────────────────
async function extractStandaloneElement(element) {
  const elWindow = element.ownerDocument.defaultView || window;
  const doc = element.ownerDocument;
  const shadowState = { nodes: 0, depth: 0, roots: 0, limitations: [], hasSlots: false, templates: {} };
  // Deep clone through accessible open shadow roots so their scoped markup survives.
  const clone = cloneComposedTree(element, doc, elWindow, shadowState);

  // Initialize modular processing context
  const context = {
    originalElement: element,
    clonedElement: clone,
    ownerDocument: doc,
    ownerWindow: elWindow,
    iframeBackground: null,
    originalIframeBackground: null,
    pseudoCSS: '',
    animationCSS: '',
    cssLimitations: shadowState.limitations,
    animationInfo: null,
    shadowInfo: { roots: shadowState.roots, nodes: shadowState.nodes, hasSlots: shadowState.hasSlots,
      templates: Object.keys(shadowState.templates).length,
      templateBytes: Object.values(shadowState.templates).map(s => s.length),
      limitations: shadowState.limitations.slice() },
    shadowTemplates: shadowState.templates,
    extraStyles: [],
    extraScripts: [],
    appliedProcessors: []
  };

  // Execution trace: which processors actually ran, for strategy-to-execution audit.
  context.processorTrace = [];

  // Run processor pipeline sequentially
  const pipeline = [
    SplineProcessor,
    RelativePathProcessor,
    ImageAssetProcessor,
    TailwindProcessor,
    UnicornProcessor,
    StyleFlatteningProcessor,
    WebGLLiveProcessor,
    GenericRecorderProcessor,
    CanvasFreezeProcessor
  ];

  for (const processor of pipeline) {
    const entry = { name: processor.name, status: 'completed' };
    context.processorTrace.push(entry);
    try {
      await processor.process(context);
      entry.applied = context.appliedProcessors.includes(processor.name);
    } catch (err) {
      entry.status = 'failed';
      entry.error = String((err && err.message) || err);
      console.error(`[SUID] Error in processor ${processor.name}:`, err);
    }
  }

  // ── Harvest custom @font-face rules ─────────────────────────────────────────
  let fontCSS = '';
  try {
    Array.from(element.ownerDocument.styleSheets).forEach(sheet => {
      try {
        Array.from(sheet.cssRules || []).forEach(rule => {
          if (rule.type === CSSRule.FONT_FACE_RULE) fontCSS += rule.cssText + '\n';
        });
      } catch { /* cross-origin sheet — skip */ }
    });
  } catch { /* no access */ }

  // ── Extract global variables from document root & body to prevent shock ───
  const htmlComputed = elWindow.getComputedStyle(element.ownerDocument.documentElement);
  const bodyComputed = elWindow.getComputedStyle(element.ownerDocument.body || element.ownerDocument.documentElement);
  let globalVars = '';

  [htmlComputed, bodyComputed].forEach(computed => {
    for (let i = 0; i < computed.length; i++) {
      const prop = computed[i];
      if (prop.startsWith('--')) {
        const val = computed.getPropertyValue(prop).trim();
        if (val) {
          globalVars += `  ${prop}: ${val};\n`;
        }
      }
    }
  });

  const rootVarsCSS = globalVars ? `:root {\n${globalVars}}\n` : '';

  // Extract body/html original attributes
  const htmlClasses = element.ownerDocument.documentElement.className || '';
  const bodyClasses = (element.ownerDocument.body && element.ownerDocument.body.className) || '';
  const htmlStyle = element.ownerDocument.documentElement.getAttribute('style') || '';
  const bodyStyle = (element.ownerDocument.body && element.ownerDocument.body.getAttribute('style')) || '';

  const bodyPadding = context.iframeBackground ? '0' : '16px';
  const styleBlock = [
    '*, *::before, *::after { box-sizing: border-box; }',
    `body { margin: 0; padding: ${bodyPadding}; }`,
    rootVarsCSS,
    fontCSS             ? `/* ── Web Fonts ── */\n${fontCSS}` : '',
    context.animationCSS ? `/* ── Keyframes required by component ── */\n${context.animationCSS}` : '',
    context.pseudoCSS   ? `/* ── Pseudo-elements ── */\n${context.pseudoCSS}` : '',
    ...context.extraStyles
  ].filter(Boolean).join('\n');

  // Embed extra scripts
  const scriptTags = context.extraScripts
    .map(src => `<script src="${src}"></script>`)
    .join('\n  ');

  // If we have background recovery, bundle background clone and main clone in relative wrapper
  let bodyContent = context.clonedElement.outerHTML;
  if (context.iframeBackground) {
    bodyContent = `
  <div style="position: relative; width: 100%; min-height: 100vh;">
    ${context.iframeBackground.outerHTML}
    ${context.clonedElement.outerHTML}
  </div>`;
  }

  const fullHtml =
`<!DOCTYPE html>
<html class="${htmlClasses}" style="${htmlStyle}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Extracted Component</title>
  <style>
${styleBlock.split('\n').map(l => '    ' + l).join('\n')}
  </style>
  ${scriptTags}
</head>
<body class="${bodyClasses}" style="${bodyStyle}">
  ${bodyContent}
</body>
</html>`;

  let finalHtml = fullHtml;
  const templateIds = Object.keys(context.shadowTemplates || {});
  // Nested templates are stored inner-first; repeat passes so markers revealed by
  // an outer template are also rewritten.
  for (let pass = 0; pass < templateIds.length; pass++) {
    templateIds.forEach(id => {
      const marker = new RegExp(`<span[^>]*data-suid-shadow-marker="${id}"[^>]*></span>`, 'g');
      finalHtml = finalHtml.replace(marker, `<template shadowrootmode="open">${context.shadowTemplates[id]}</template>`);
    });
  }

  return { html: finalHtml, css: '', mode: 'standalone', trace: context.processorTrace,
    captures: (context.captureLog || []).slice(),
    cssInfo: { animation: context.animationInfo, shadow: context.shadowInfo,
      limitations: context.cssLimitations.slice() } };
}

// ── Offline Unicorn Studio Scene Processor (For Mode A / Iframes) ──────────────
async function processUnicornStudioScenes(htmlString, isStandaloneMode) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlString, 'text/html');
  const elements = doc.querySelectorAll('[data-us-project]');
  if (elements.length === 0) return htmlString;

  let hasUnicornStudio = false;

  for (const el of elements) {
    const projectId = el.getAttribute('data-us-project');
    if (!projectId) continue;

    try {
      const sceneData = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: 'fetchUnicornScene', projectId }, (res) => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError);
          } else if (res && res.success) {
            resolve(res.data);
          } else {
            reject(new Error(res ? res.error : 'Unknown background error'));
          }
        });
      });

      if (sceneData) {
        hasUnicornStudio = true;
        const scriptId = `us-scene-${projectId}`;

        el.removeAttribute('data-us-project');
        el.setAttribute('data-us-project-src', scriptId);
        el.removeAttribute('data-us-initialized');
        el.removeAttribute('data-scene-id');
        el.querySelectorAll('canvas').forEach(canvas => canvas.remove());

        const script = doc.createElement('script');
        script.type = 'application/json';
        script.id = scriptId;
        script.textContent = JSON.stringify(sceneData);

        el.parentNode.insertBefore(script, el.nextSibling);
      }
    } catch (err) {
      console.warn(`[SUID] Failed to process UnicornStudio project ${projectId}:`, err);
    }
  }

  if (hasUnicornStudio) {
    const head = doc.head;
    if (head) {
      const initScript = doc.createElement('script');
      initScript.textContent = `
        document.addEventListener('DOMContentLoaded', function () {
          if (window.UnicornStudio && !window.UnicornStudio.isInitialized) {
            UnicornStudio.init();
            window.UnicornStudio.isInitialized = true;
          }
        });
      `;
      head.appendChild(initScript);

      if (isStandaloneMode) {
        let scriptExists = false;
        doc.querySelectorAll('script').forEach(s => {
          if (s.src && s.src.includes('unicornStudio.umd.js')) {
            scriptExists = true;
          }
        });
        if (!scriptExists) {
          const libScript = doc.createElement('script');
          libScript.src = 'https://cdn.jsdelivr.net/gh/hiunicornstudio/unicornstudio.js@v1.4.29/dist/unicornStudio.umd.js';
          head.insertBefore(libScript, initScript);
        }
      }
    }
  }

  return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
}

// ── Master extractor — decides Mode A vs Mode B ──────────────────────────────
// Narrow exception to exact targeting: image comparison widgets put the whole
// effect inside a clip-path overlay layer. Clicking it would export only that
// layer (one photo), so climb to the parent that owns both images.
function resolveIntentTarget(el) {
  if (!el || !el.parentElement) return el;
  const cls = String(el.className || '');
  const isClipOverlay =
    cls.includes('will-change-[clip-path]') ||
    cls.includes('clip-path') ||
    (cls.includes('absolute') && cls.includes('inset-0'));
  const parent = el.parentElement;
  if (isClipOverlay && parent.querySelectorAll('img').length >= 2) return parent;
  return el;
}

async function extractElementData(element) {
  // Use the exact element clicked by the user to ensure precise isolation & avoid overfetching siblings
  const targetElement = resolveIntentTarget(element);

  const ownerDoc  = targetElement.ownerDocument;
  const ownerWin  = ownerDoc.defaultView;

  const isInsideFrame =
    ownerWin &&
    ownerWin.self !== ownerWin.top;

  let rawResult;
  let isStandaloneMode = false;

  if (isInsideFrame) {
    rawResult = await extractFullDocument(targetElement);
  } else {
    rawResult = await extractStandaloneElement(targetElement);
    isStandaloneMode = true;
  }

  // Fallback scenes conversion for Mode A
  if (isInsideFrame) {
    try {
      const processedHtml = await processUnicornStudioScenes(rawResult.html, isStandaloneMode);
      rawResult.html = processedHtml;
    } catch (err) {
      console.error('[SUID] Error processing Unicorn Studio scenes:', err);
    }
  }

  return rawResult;
}

window.extractElementData = extractElementData;

} // End of initialization guard
