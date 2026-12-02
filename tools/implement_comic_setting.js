import fs from 'fs';

// --- 1. assets/B1Nq4Kq6.js ---
let b1 = fs.readFileSync('assets/B1Nq4Kq6.js', 'utf8');

// A. Restore Kn, qn, Jn definitions
const targetKnJn = 'Kn=W(([e,t])=>{let r=B(t).toVar();return r.clamp(0,1)}),qn=W(([e,,t])=>{let r=B(t).toVar();return r.clamp(0,1)}),Jn=W(([e,t,n])=>{let a=B(n).toVar();return a.clamp(0,1)})';

const replKnJn = 'Kn=W(([e,t])=>{let n=R(e).toVar(),r=B(t).toVar(),i=B(204),a=B(8),o=B(.3),s=Gn(n,B(.785),i,a,o),c=L(0,.85,r).mul(.8).sub(.8).toVar();return L(c,c.add(.04),s).oneMinus()}),qn=W(([e,,t])=>{let n=z(e).toVar(),r=B(t).toVar();return Kn(R(n.x.add(n.y.mul(.577)),n.z.add(n.y.mul(.577))).toVar(),r)}),Jn=W(([e,t,n])=>{let r=R(e).toVar(),i=B(t).toVar(),a=B(n).toVar(),o=B(.7854),s=it(o),c=D(o),l=wt(ze(R(r.x.mul(s).sub(r.y.mul(c)),r.x.mul(c).add(r.y.mul(s))).toVar().mul(i)).toVar().sub(.5)).toVar(),u=B(.08),d=a.mul(.7071).toVar();return L(d.sub(u),d.add(u),l)})';

if (!b1.includes(targetKnJn)) {
  console.error('ERROR: targetKnJn not found in B1Nq4Kq6.js');
} else {
  b1 = b1.replace(targetKnJn, replKnJn);
  console.log('SUCCESS: restored Kn, qn, Jn definitions');
}

// B. Update initOutputNode to support dynamic runtime blend
const targetOutputNode = `c.addAssign(u.mul(e.blackColor)),this.hasLightBounce){let t=l.y.negate().smoothstep(e.lightBounceEdgeLow,e.lightBounceEdgeHigh),r=B(1).sub(pe.y.max(0).div(e.lightBounceDistance)).max(0),i=t.mul(r.mul(r)).mul(e.lightBounceMultiplier),a=e.bounceColor;if(n&&n.getTerrainColorNode){let e=n.getTerrainColorNode(pe.xz);e&&(a=e)}c.assign(P(c,a,i.clamp(0,1)))}if(e){let t=this.normalNodeVal.dot(e.lightDirection).toVar(),n=this.uShadowStepUniform||e.uShadowStep,i=this.uHighlightStepUniform||e.uHighlightStep,u=this.uShadowColorUniform||e.shadowColor,d=this.uBaseColorUniform||e.uBaseColor,f=this.uHighlightColorUniform||e.uHighlightColor,p=t.sub(n).div(i.sub(n)).clamp(0,1).toVar(),m=P(c.mul(d),c.mul(f),p).mul(e.lightColor).mul(e.lightIntensity).toVar(),h=[],g=[];if(this.hasCoreShadow){let e=t.sub(i).div(n.sub(i)).clamp(0,1).toVar();h.push(e),g.push(e)}this.hasDropShadow&&h.push(r.oneMinus()),this.hasCustomShadowNode&&(h.push(this.shadowNodeVal),g.push(this.shadowNodeVal));let _=B(1).toVar();if(this.aoMap&&this.aoMap.isTexture===!0&&_.assign(j(this.aoMap,A()).r),h.length>0||this.aoMap){let t=le((h.length===1?h[0]:h.length>0?le(...h):B(0)).clamp(0,1),_.oneMinus()).clamp(0,1).toVar(),S=t.mul(.75).toVar(),C=a.mul(u);c.assign(P(m,C,S))}else c.assign(m)}`;

const replOutputNode = `c.addAssign(u.mul(e.blackColor));let y=e?e.uHatchingEnabled:B(0);if(this.hasLightBounce){let t=l.y.negate().smoothstep(e.lightBounceEdgeLow,e.lightBounceEdgeHigh),r=B(1).sub(pe.y.max(0).div(e.lightBounceDistance)).max(0),i=t.mul(r.mul(r)).mul(e.lightBounceMultiplier),a=e.bounceColor;if(n&&n.getTerrainColorNode){let e=n.getTerrainColorNode(pe.xz);e&&(a=e)}let u_comic=Jn(o,s,i).toVar(),u_smooth=B(1).sub(i.clamp(0,1)).toVar(),u_val=P(u_smooth,u_comic,y).toVar();c.assign(P(c,a,B(1).sub(u_val)))}if(e){let t=this.normalNodeVal.dot(e.lightDirection).toVar(),n=this.uShadowStepUniform||e.uShadowStep,i=this.uHighlightStepUniform||e.uHighlightStep,u=this.uShadowColorUniform||e.shadowColor,d=this.uBaseColorUniform||e.uBaseColor,f=this.uHighlightColorUniform||e.uHighlightColor,p=t.sub(n).div(i.sub(n)).clamp(0,1).toVar(),m=P(c.mul(d),c.mul(f),p).mul(e.lightColor).mul(e.lightIntensity).toVar(),h=[],g=[];if(this.hasCoreShadow){let e=t.sub(i).div(n.sub(i)).clamp(0,1).toVar();h.push(e),g.push(e)}this.hasDropShadow&&h.push(r.oneMinus()),this.hasCustomShadowNode&&(h.push(this.shadowNodeVal),g.push(this.shadowNodeVal));let _=B(1).toVar();if(this.aoMap&&this.aoMap.isTexture===!0&&_.assign(j(this.aoMap,A()).r),h.length>0||this.aoMap){let t_occ=le((h.length===1?h[0]:h.length>0?le(...h):B(0)).clamp(0,1),_.oneMinus()).clamp(0,1).toVar(),n_occ=le((g.length===1?g[0]:g.length>0?le(...g):B(0)).clamp(0,1),_.oneMinus()).clamp(0,1).toVar(),r_comic=L(.1,.4,n_occ).mul(L(.75,.55,n_occ)).toVar(),i_comic=Jn(o,s,n_occ).toVar(),d_comic=P(B(1),i_comic,r_comic).toVar(),f_comic=L(.05,.15,t_occ).toVar(),p_comic=L(.9,.98,t_occ).toVar(),v_comic=qn(Oe(this.useUvHatching,O,pe).toVar(),l,B(1).sub(t_occ)).toVar(),b_comic=P(B(0),v_comic,y).toVar(),x_comic=P(P(P(B(1),b_comic,f_comic),B(0),p_comic),B(1),r_comic).toVar(),S_comic=le(L(.82,.95,t_occ).toVar(),B(1).sub(d_comic.mul(x_comic))).clamp(0,1).mul(.8).toVar(),S_smooth=t_occ.mul(.75).toVar(),S=P(S_smooth,S_comic,y).toVar(),C=a.mul(u);c.assign(P(m,C,S))}else c.assign(m)}`;

if (!b1.includes(targetOutputNode)) {
  console.error('ERROR: targetOutputNode not found in B1Nq4Kq6.js');
} else {
  b1 = b1.replace(targetOutputNode, replOutputNode);
  console.log('SUCCESS: updated initOutputNode with dynamic comic/realistic blending');
}

// C. Add setComicShading method on World
const targetWorldMethod = 'initEnvironment(){this.environmentController=new ji({time:this.time,directionalLight:this.directionalLight';
const replWorldMethod = 'setComicShading(e){if(this.environmentController&&this.environmentController.lightingManager){this.environmentController.lightingManager.hatchingEnabled=!!e}}initEnvironment(){this.environmentController=new ji({time:this.time,directionalLight:this.directionalLight';

if (b1.includes(targetWorldMethod)) {
  b1 = b1.replace(targetWorldMethod, replWorldMethod);
  console.log('SUCCESS: added setComicShading to World');
}

fs.writeFileSync('assets/B1Nq4Kq6.js', b1, 'utf8');

// --- 2. index.html ---
let html = fs.readFileSync('index.html', 'utf8');

// A. Add shadingStyle to defaultSettings
const targetDefaultSettings = `const defaultSettings = {
        preset: 'med',
        renderScale: 1.0,
        shadowQuality: 'off',
        bloomStrength: 0.0,
        chromaticAberration: 0.0,
        anisotropy: 4,
        showFps: true,
        mouseSens: 1.0,
        invertY: false,
        audioMuted: false,
        masterVolume: 100,
        v60fps: 'v3.2'
      };`;

const replDefaultSettings = `const defaultSettings = {
        preset: 'med',
        renderScale: 1.0,
        shadowQuality: 'off',
        bloomStrength: 0.0,
        chromaticAberration: 0.0,
        anisotropy: 4,
        showFps: true,
        mouseSens: 1.0,
        invertY: false,
        audioMuted: false,
        masterVolume: 100,
        shadingStyle: 'realistic',
        v60fps: 'v3.5'
      };`;

if (html.includes(targetDefaultSettings)) {
  html = html.replace(targetDefaultSettings, replDefaultSettings);
  console.log('SUCCESS: added shadingStyle to defaultSettings');
}

// B. Add Settings UI row in Graphics tab
const targetPresetRow = `<!-- Resolution Scaling (DPI) -->
          <div class="setting-row">
            <div class="setting-label-row">
              <span class="setting-title">RENDER RESOLUTION SCALE (DPI)</span>`;

const replPresetRow = `<!-- Visual Shading Style: Realistic HD vs Comic Book HD -->
          <div class="setting-row">
            <div class="setting-label-row">
              <span class="setting-title">VISUAL ART STYLE (SHADING ENGINE)</span>
              <span id="txt-style-val" class="setting-current-val">REALISTIC HD (PBR)</span>
            </div>
            <p class="setting-desc">Choose between clean, smooth modern PBR 3D rendering or the stylized, high-definition Comic Book Manga Noir aesthetic with crosshatching and halftone shading.</p>
            <div class="opt-btn-group">
              <button class="opt-btn active" id="btn-style-pbr" onclick="window.setVisualStyle('realistic')">REALISTIC HD (SMOOTH PBR)</button>
              <button class="opt-btn" id="btn-style-comic" onclick="window.setVisualStyle('comic')">COMIC BOOK HD (MANGA NOIR)</button>
            </div>
          </div>

          <!-- Resolution Scaling (DPI) -->
          <div class="setting-row">
            <div class="setting-label-row">
              <span class="setting-title">RENDER RESOLUTION SCALE (DPI)</span>`;

if (html.includes(targetPresetRow)) {
  html = html.replace(targetPresetRow, replPresetRow);
  console.log('SUCCESS: added Visual Art Style UI row in index.html');
}

// C. Add window.setVisualStyle controller & applyAllSettings support
const targetControllerCode = `window.applyAllSettings = function() {
        const app = window._app;
        if (!app) return;`;

const replControllerCode = `window.setVisualStyle = function(style) {
        currentSettings.shadingStyle = style;
        saveSettings();
        window.applyAllSettings();
        updateSettingsUI();
      };

      window.applyAllSettings = function() {
        const app = window._app;
        if (!app) return;

        // Visual Art Style (Realistic PBR vs Comic Book HD)
        const isComic = currentSettings.shadingStyle === 'comic';
        if (app.world) {
          if (typeof app.world.setComicShading === 'function') {
            app.world.setComicShading(isComic);
          } else if (app.world.environmentController && app.world.environmentController.lightingManager) {
            app.world.environmentController.lightingManager.hatchingEnabled = isComic;
          }
        }`;

if (html.includes(targetControllerCode)) {
  html = html.replace(targetControllerCode, replControllerCode);
  console.log('SUCCESS: added setVisualStyle and applyAllSettings hook');
}

// D. Update updateSettingsUI() for visual style buttons
const targetUpdateUI = `function updateSettingsUI() {
        // Preset cards`;

const replUpdateUI = `function updateSettingsUI() {
        // Visual Style buttons
        const isComic = currentSettings.shadingStyle === 'comic';
        const btnPbr = document.getElementById('btn-style-pbr');
        const btnComic = document.getElementById('btn-style-comic');
        const txtStyle = document.getElementById('txt-style-val');
        if (btnPbr) btnPbr.classList.toggle('active', !isComic);
        if (btnComic) btnComic.classList.toggle('active', isComic);
        if (txtStyle) txtStyle.textContent = isComic ? 'COMIC BOOK HD (MANGA NOIR)' : 'REALISTIC HD (SMOOTH PBR)';

        // Preset cards`;

if (html.includes(targetUpdateUI)) {
  html = html.replace(targetUpdateUI, replUpdateUI);
  console.log('SUCCESS: updated updateSettingsUI in index.html');
}

// E. Bump cache buster
html = html.replaceAll('/assets/vYUQZzfX.js?v=3.4.0', '/assets/vYUQZzfX.js?v=3.5.0');
html = html.replaceAll('/assets/vYUQZzfX.js?v=3.2.0', '/assets/vYUQZzfX.js?v=3.5.0');
fs.writeFileSync('index.html', html, 'utf8');
console.log('SUCCESS: saved index.html with v=3.5.0');
