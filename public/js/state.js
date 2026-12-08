/* state.js — 字体引擎读取的状态镜像与纯工具函数。
   应用状态由 React store 管理；这里不再绑定任何 UI、DOM 或弹窗。 */
(function (global) {
  'use strict';

  const APP = {
    originalBuffer: null,
    originalFont: null,
    fontName: '字体',
    fontFamily: 'MyFont',
    fontStyle: 'Regular',
    edits: { global: {}, specific: {} },
    overrides: {},
    repairs: [],
    replaceFonts: [],
    replaceTarget: null,
    swaps: [],
    history: [],
    previews: { orig: 1, mod: 1 },
    baseSize: 48,
    seq: 0
  };

  global.APP = APP;

  global.util = {
    clamp(v, a, b) { return Math.min(b, Math.max(a, v)); },
    uid() { return 'g' + (++APP.seq) + '_' + Date.now().toString(36); },
    cpOf(ch) { return ch && ch.codePointAt(0); },
    isExcluded() { return false; }, // React store.init() 会覆盖为状态驱动实现
    hexToRgb(hex) {
      const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
      if (!m) return { r: 0, g: 0, b: 0 };
      const n = parseInt(m[1], 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    },
    toHex(r, g, b) {
      return '#' + [r, g, b].map(x => Math.round(global.util.clamp(x, 0, 255)).toString(16).padStart(2, '0')).join('');
    },
    adjustColor(rgb, fi, br, hu) {
      let { r, g, b } = rgb;
      const contrast = (fi - 50) / 50;
      if (contrast) { r += contrast * 90; g += contrast * 90; b += contrast * 90; }
      const bright = br / 100;
      r *= bright; g *= bright; b *= bright;
      if (hu) {
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        let h = 0;
        if (d) {
          if (max === r) h = ((g - b) / d) % 6;
          else if (max === g) h = (b - r) / d + 2;
          else h = (r - g) / d + 4;
        }
        h = (h * 60 + hu + 360) % 360;
        const s = max ? d / max : 0, l = (max + min) / 2;
        const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
        let rr, gg, bb;
        if (h < 60) [rr, gg, bb] = [c, x, 0];
        else if (h < 120) [rr, gg, bb] = [x, c, 0];
        else if (h < 180) [rr, gg, bb] = [0, c, x];
        else if (h < 240) [rr, gg, bb] = [0, x, c];
        else if (h < 300) [rr, gg, bb] = [x, 0, c];
        else [rr, gg, bb] = [c, 0, x];
        r = (rr + m) * 255; g = (gg + m) * 255; b = (bb + m) * 255;
      }
      return global.util.toHex(r, g, b);
    }
  };
})(window);
