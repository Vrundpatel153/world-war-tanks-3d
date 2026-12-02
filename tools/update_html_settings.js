import fs from 'fs';

let html = fs.readFileSync('index.html', 'utf8');

// 1. Insert UI Row
const searchRow = 'RENDER RESOLUTION SCALE (DPI)';
const idxRow = html.indexOf(searchRow);
console.log('idxRow:', idxRow);
if (idxRow !== -1) {
  const rowStart = html.lastIndexOf('<div class="setting-row">', idxRow);
  const rowHtml = '<!-- Visual Shading Style: Realistic HD vs Comic Book HD -->\r\n' +
    '          <div class="setting-row">\r\n' +
    '            <div class="setting-label-row">\r\n' +
    '              <span class="setting-title">VISUAL ART STYLE (SHADING ENGINE)</span>\r\n' +
    '              <span id="txt-style-val" class="setting-current-val">REALISTIC HD (PBR)</span>\r\n' +
    '            </div>\r\n' +
    '            <p class="setting-desc">Choose between clean, smooth modern PBR 3D rendering or the stylized, high-definition Comic Book Manga Noir aesthetic with crosshatching and halftone shading.</p>\r\n' +
    '            <div class="opt-btn-group">\r\n' +
    '              <button class="opt-btn active" id="btn-style-pbr" onclick="window.setVisualStyle(\'realistic\')">REALISTIC HD (SMOOTH PBR)</button>\r\n' +
    '              <button class="opt-btn" id="btn-style-comic" onclick="window.setVisualStyle(\'comic\')">COMIC BOOK HD (MANGA NOIR)</button>\r\n' +
    '            </div>\r\n' +
    '          </div>\r\n\r\n          ';
  html = html.substring(0, rowStart) + rowHtml + html.substring(rowStart);
  console.log('SUCCESS: inserted UI row');
}

// 2. Insert window.setVisualStyle & applyAllSettings hook
const searchApply = 'window.applyAllSettings = function() {';
const idxApply = html.indexOf(searchApply);
console.log('idxApply:', idxApply);
if (idxApply !== -1) {
  const ctrlCode = 'window.setVisualStyle = function(style) {\r\n' +
    '        currentSettings.shadingStyle = style;\r\n' +
    '        saveSettings();\r\n' +
    '        window.applyAllSettings();\r\n' +
    '        updateSettingsUI();\r\n' +
    '      };\r\n\r\n      ' + searchApply + '\r\n        const app = window._app;\r\n        if (!app) return;\r\n\r\n        // Visual Art Style (Realistic PBR vs Comic Book HD)\r\n        const isComic = currentSettings.shadingStyle === "comic";\r\n        if (app.world) {\r\n          if (typeof app.world.setComicShading === "function") {\r\n            app.world.setComicShading(isComic);\r\n          } else if (app.world.environmentController && app.world.environmentController.lightingManager) {\r\n            app.world.environmentController.lightingManager.hatchingEnabled = isComic;\r\n          }\r\n        }\r\n';
  const nextApp = html.indexOf('const app = window._app;', idxApply);
  const endApp = html.indexOf('if (!app) return;', nextApp) + 'if (!app) return;'.length;
  html = html.substring(0, idxApply) + ctrlCode + html.substring(endApp);
  console.log('SUCCESS: inserted setVisualStyle and applyAllSettings logic');
}

// 3. Update updateSettingsUI()
const searchUI = 'function updateSettingsUI() {';
const idxUI = html.indexOf(searchUI);
console.log('idxUI:', idxUI);
if (idxUI !== -1) {
  const uiCode = searchUI + '\r\n        // Visual Style buttons\r\n        const isComic = currentSettings.shadingStyle === "comic";\r\n        const btnPbr = document.getElementById("btn-style-pbr");\r\n        const btnComic = document.getElementById("btn-style-comic");\r\n        const txtStyle = document.getElementById("txt-style-val");\r\n        if (btnPbr) btnPbr.classList.toggle("active", !isComic);\r\n        if (btnComic) btnComic.classList.toggle("active", isComic);\r\n        if (txtStyle) txtStyle.textContent = isComic ? "COMIC BOOK HD (MANGA NOIR)" : "REALISTIC HD (SMOOTH PBR)";\r\n';
  html = html.substring(0, idxUI) + uiCode + html.substring(idxUI + searchUI.length);
  console.log('SUCCESS: updated updateSettingsUI');
}

fs.writeFileSync('index.html', html, 'utf8');
console.log('index.html fully updated');
