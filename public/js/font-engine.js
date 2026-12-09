/* font-engine.js — 字形变换、预览渲染、TTF 导出 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    size: 100, widthScale: 100, letterSpacing: 0, xOffset: 0,
    weight: 400, italic: false, italicAngle: 12, baseline: 0,
    lineHeight: 1.4, color: '#000000', fine: 50, brightness: 100, hue: 0
  };

  const engine = {

    defaults: DEFAULTS,

    /* 读取字符的基础字形命令（修符覆盖优先） */
    baseGlyph(cp) {
      const ov = APP.overrides[cp];
      if (ov) return { commands: ov.commands, advanceWidth: ov.advanceWidth, upm: ov.upm || 1000 };
      if (!APP.originalFont) return null;
      const g = APP.originalFont.charToGlyph(String.fromCodePoint(cp));
      if (!g || !g.path || !g.path.commands.length) return null;
      return { commands: g.path.commands, advanceWidth: g.advanceWidth, upm: APP.originalFont.unitsPerEm };
    },

    /* 合并全局 + 指定调整参数 */
    paramsFor(cp) {
      const p = Object.assign({}, DEFAULTS, APP.edits.global);
      if (APP.edits.specific[cp]) Object.assign(p, APP.edits.specific[cp]);
      return p;
    },

    /* 计算最终字形（含变换），返回可用于绘制的 path */
    glyphFor(cp) {
      const base = this.baseGlyph(cp);
      if (!base) return null;
      const p = this.paramsFor(cp);
      let cmds = base.commands.map(c => Object.assign({}, c));
      const upm = base.upm;

      // 缩放与横向比例
      const s = (p.size / 100) * (upm / upm);
      const ws = p.widthScale / 100;
      const sx = s * ws, sy = s;
      cmds.forEach(c => {
        if (c.x !== undefined) c.x *= sx;
        if (c.y !== undefined) c.y *= sy;
        if (c.x1 !== undefined) { c.x1 *= sx; c.y1 *= sy; }
        if (c.x2 !== undefined) { c.x2 *= sx; c.y2 *= sy; }
      });

      // 加粗（轮廓膨胀）：统一使用 weightDelta，避免预览比导出粗一倍
      if (p.weight !== 400 && Math.abs(p.weight - 400) > 10) {
        const delta = engine.weightDelta(p, upm);
        cmds = engine.offsetPath(cmds, delta);
      }

      // 斜体（沿 y 轴倾斜，基线不动）
      if (p.italic && p.italicAngle) {
        const tan = Math.tan(p.italicAngle * Math.PI / 180);
        cmds.forEach(c => {
          if (c.x !== undefined) c.x += tan * c.y;
          if (c.x1 !== undefined) c.x1 += tan * c.y1;
          if (c.x2 !== undefined) c.x2 += tan * c.y2;
        });
      }

      // 左右偏移 & 上浮下沉（按 em 比例）
      const dx = (p.xOffset / 100) * upm;
      const dy = (p.baseline / 100) * upm;
      cmds.forEach(c => {
        if (c.x !== undefined) c.x += dx;
        if (c.y !== undefined) c.y += dy;
        if (c.x1 !== undefined) { c.x1 += dx; c.y1 += dy; }
        if (c.x2 !== undefined) { c.x2 += dx; c.y2 += dy; }
      });

      const path = new opentype.Path();
      path.commands = cmds;
      const ls = (p.letterSpacing / 100) * upm;
      let adv = (base.advanceWidth || upm * 0.5) * s + dx + ls;
      if (p.widthScale !== 100) adv = (base.advanceWidth || upm * 0.5) * sx + dx + ls;
      return { path, advanceWidth: adv, upm, params: p };
    },

    /* 完全原始的字形（不含修符与任何调整），供单字形对比使用 */
    rawGlyph(cp) {
      if (!APP.originalFont) return null;
      const g = APP.originalFont.charToGlyph(String.fromCodePoint(cp));
      if (!g || !g.path || !g.path.commands.length) return null;
      const path = new opentype.Path();
      path.commands = g.path.commands.map(c => Object.assign({}, c));
      return { path, advanceWidth: g.advanceWidth, upm: APP.originalFont.unitsPerEm };
    },

    /* 统一的字重膨胀量：预览与导出共用，避免两侧加粗量不一致 */
    weightDelta(p, upm) {
      const d = Math.round((p.weight - 400) * upm / 20000);
      return Math.abs(d) < 2 ? 0 : d;
    },

    /* 轮廓膨胀：Clipper 多边形 offset + 布尔清理自相交，圆角连接避免尖刺与虚影 */
    offsetPath(cmds, delta) {
      if (!delta || !window.ClipperLib) return cmds;
      const polys = engine.cmdsToPolys(cmds);
      const out = engine.clipOffset(polys, delta);
      return out.length ? engine.polysToCmds(out) : cmds;
    },

    /* Clipper 多边形 offset：外轮廓外扩、孔洞内缩，布尔 union 清理自相交 */
    clipOffset(polys, delta, arcTolerance) {
      const Lib = window.ClipperLib;
      if (!Lib || !polys || !polys.length || !delta) return [];
      const co = new Lib.ClipperOffset(2, arcTolerance == null ? 1 : arcTolerance);
      const valid = polys
        .filter(p => p && p.length >= 3)
        .map(p => p.map(pt => new Lib.IntPoint(Math.round(pt.x), Math.round(pt.y))));
      if (!valid.length) return [];
      co.AddPaths(valid, Lib.JoinType.jtRound, Lib.EndType.etClosedPolygon);
      const solution = new Lib.Paths();
      co.Execute(solution, Math.round(delta));
      const out = [];
      for (let i = 0; i < solution.length; i++) {
        const path = solution[i], pts = [];
        for (let j = 0; j < path.length; j++) {
          if (j === 0 || path[j].X !== path[j - 1].X || path[j].Y !== path[j - 1].Y) {
            pts.push({ x: path[j].X, y: path[j].Y });
          }
        }
        if (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts.pop();
        if (pts.length >= 3) out.push(pts);
      }
      return out;
    },

    /* path commands → 多边形集合（Q 8 段、C 12 段采样） */
    cmdsToPolys(cmds) {
      const polys = [];
      let cur = null;
      (cmds || []).forEach(c => {
        if (c.type === 'M') {
          if (cur && cur.length >= 3) polys.push(cur);
          cur = [{ x: c.x, y: c.y }];
        } else if (c.type === 'L') {
          if (cur) cur.push({ x: c.x, y: c.y });
        } else if (c.type === 'Q' && cur) {
          const p0 = cur[cur.length - 1];
          for (let j = 1; j <= 8; j++) {
            const t = j / 8, u = 1 - t;
            cur.push({ x: u * u * p0.x + 2 * u * t * c.x1 + t * t * c.x, y: u * u * p0.y + 2 * u * t * c.y1 + t * t * c.y });
          }
        } else if (c.type === 'C' && cur) {
          const p0 = cur[cur.length - 1];
          for (let j = 1; j <= 12; j++) {
            const t = j / 12, u = 1 - t;
            cur.push({ x: u * u * u * p0.x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
                       y: u * u * u * p0.y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y });
          }
        } else if (c.type === 'Z') {
          if (cur && cur.length >= 3) polys.push(cur);
          cur = null;
        }
      });
      if (cur && cur.length >= 3) polys.push(cur);
      return polys;
    },

    /* 多边形集合 → path commands（直线段，闭合） */
    polysToCmds(polys) {
      const out = [];
      (polys || []).forEach(poly => {
        if (!poly || poly.length < 3) return;
        out.push({ type: 'M', x: poly[0].x, y: poly[0].y });
        for (let i = 1; i < poly.length; i++) out.push({ type: 'L', x: poly[i].x, y: poly[i].y });
        out.push({ type: 'Z' });
      });
      return out;
    },

    /* TrueType 二次曲线轮廓（含 onCurve 控制点）→ 采样多边形 */
    contourToPoly(contour) {
      const n = contour.length;
      if (n < 2) return null;
      const on = i => contour[(i % n + n) % n].onCurve === true;
      let s = 0;
      while (s < n && !on(s)) s++;
      let start, i;
      if (s < n) {
        start = { x: contour[s].x, y: contour[s].y };
        i = (s + 1) % n;
      } else {
        start = { x: (contour[n - 1].x + contour[0].x) / 2, y: (contour[n - 1].y + contour[0].y) / 2 };
        i = 0;
      }
      const pts = [{ x: start.x, y: start.y }];
      let guard = 0;
      while (guard++ <= n + 2) {
        if (s < n && i === s) break;
        const cur = contour[i];
        if (on(i)) {
          pts.push({ x: cur.x, y: cur.y });
          i = (i + 1) % n;
          continue;
        }
        const ctrl = { x: cur.x, y: cur.y };
        const ni = (i + 1) % n;
        let end, nextI;
        if (on(ni)) {
          end = { x: contour[ni].x, y: contour[ni].y };
          nextI = (ni + 1) % n;
        } else {
          end = { x: (contour[ni].x + contour[(ni + 1) % n].x) / 2,
                  y: (contour[ni].y + contour[(ni + 1) % n].y) / 2 };
          nextI = ni;
        }
        const p0 = pts[pts.length - 1];
        for (let j = 1; j <= 8; j++) {
          const t = j / 8, u = 1 - t;
          pts.push({ x: u * u * p0.x + 2 * u * t * ctrl.x + t * t * end.x,
                     y: u * u * p0.y + 2 * u * t * ctrl.y + t * t * end.y });
        }
        i = nextI;
      }
      while (pts.length > 1) {
        const a = pts[0], b = pts[pts.length - 1];
        if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5) pts.pop(); else break;
      }
      return pts.length >= 3 ? pts : null;
    },

    /* 将 M/L/Q/C 子路径采样为点列（Q 取 8 段、C 取 12 段） */
    sampleSubpath(sub) {
      const pts = [];
      let cx = 0, cy = 0;
      sub.forEach(c => {
        if (c.type === 'M' || c.type === 'L') {
          cx = c.x; cy = c.y; pts.push({ x: cx, y: cy });
        } else if (c.type === 'Q') {
          const n = 8;
          for (let j = 1; j <= n; j++) {
            const t = j / n, u = 1 - t;
            pts.push({ x: u * u * cx + 2 * u * t * c.x1 + t * t * c.x, y: u * u * cy + 2 * u * t * c.y1 + t * t * c.y });
          }
          cx = c.x; cy = c.y;
        } else if (c.type === 'C') {
          const n = 12;
          for (let j = 1; j <= n; j++) {
            const t = j / n, u = 1 - t;
            pts.push({ x: u * u * u * cx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x, y: u * u * u * cy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y });
          }
          cx = c.x; cy = c.y;
        }
      });
      const first = pts[0], last = pts[pts.length - 1];
      if (first && last && Math.abs(first.x - last.x) < 0.01 && Math.abs(first.y - last.y) < 0.01) pts.pop();
      return pts;
    },

    /* 多边形偏移：角平分线方向 + miter 限制，避免尖角拉出长刺 */
    offsetPolygon(pts, delta, dir) {
      const n = pts.length;
      const sign = delta < 0 ? -1 : 1;
      const mag = Math.abs(delta);
      return pts.map((cur, i) => {
        const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
        const n1 = engine.normal(prev, cur, dir), n2 = engine.normal(cur, next, dir);
        let nx = n1.x + n2.x, ny = n1.y + n2.y;
        const len = Math.hypot(nx, ny);
        if (len < 1e-9) return { x: cur.x, y: cur.y };
        nx /= len; ny /= len;
        const cos = Math.max(0.35, nx * n1.x + ny * n1.y);
        const m = Math.min(mag / cos, mag * 3) * sign;
        return { x: cur.x + nx * m, y: cur.y + ny * m };
      });
    },
    pointCoord(cmds, keys) {
      return keys.map(key => {
        const [i, s] = String(key).split('_');
        const c = cmds[i];
        if (!s) return { x: c.x, y: c.y };
        return s === '1' ? { x: c.x1, y: c.y1 } : { x: c.x2, y: c.y2 };
      });
    },
    normal(a, b, dir) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: dir * dy / len, y: -dir * dx / len };
    },
    signedArea(cmds) {
      const pts = cmds.filter(c => c.x !== undefined).map(c => ({ x: c.x, y: c.y }));
      let a = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        a += p.x * q.y - q.x * p.y;
      }
      return a / 2;
    },

    /* 将 opentype path 绘制到 2D 上下文（调用前已设置变换） */
    drawPath(ctx, path, color) {
      ctx.beginPath();
      path.commands.forEach(c => {
        switch (c.type) {
          case 'M': ctx.moveTo(c.x, c.y); break;
          case 'L': ctx.lineTo(c.x, c.y); break;
          case 'Q': ctx.quadraticCurveTo(c.x1, c.y1, c.x, c.y); break;
          case 'C': ctx.bezierCurveTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y); break;
          case 'Z': ctx.closePath(); break;
        }
      });
      ctx.fillStyle = color;
      ctx.fill();
    },

    /* 通用文本渲染：返回最终行信息，供边界绘制复用 */
    layout(text, edited, maxWidth = 1160) {
      const font = APP.originalFont;
      const upm = font ? font.unitsPerEm : 1000;
      const baseSize = APP.baseSize;
      const maxW = Math.max(120, maxWidth);
      const chars = Array.from(text);
      const fallback = () => ({ adv: baseSize * 0.55, asc: baseSize * 0.8, desc: -baseSize * 0.2 });
      const metricsOf = (g) => {
        if (!g) return fallback();
        const scale = baseSize / upm;
        const b = g.path && g.path.getBoundingBox ? g.path.getBoundingBox() : null;
        const advance = (Number(g.advanceWidth) || 0) * scale;
        const visual = b ? (b.x2 - b.x1) * scale : 0;
        return {
          // 同时考虑字宽、实际轮廓宽度与最小占位，避免中文/加宽字形按 0.55em 估算后超出画布。
          adv: Math.max(advance, visual, baseSize * 0.55),
          asc: b ? b.y2 * scale : upm * 0.8 * scale,
          desc: b ? b.y1 * scale : -upm * 0.2 * scale
        };
      };
      const sizes = chars.map(ch => {
        const cp = ch.codePointAt(0);
        if (!edited) {
          const g = font && font.charToGlyph ? font.charToGlyph(ch) : null;
          const m = metricsOf(g);
          return { ...m, size: baseSize, width: baseSize, ch, cp };
        }
        const g = engine.glyphFor(cp);
        if (!g) return { ...fallback(), size: baseSize, width: baseSize, ch, cp };
        const m = metricsOf(g);
        return { ...m, ch, cp, glyph: g, size: baseSize * (g.params.size / 100), width: baseSize };
      });
      const lines = [[]];
      let w = 0;
      sizes.forEach(item => {
        const adv = item.adv;
        if (item.ch === '\n' || w + adv > maxW) { lines.push([]); w = 0; if (item.ch === '\n') return; }
        lines[lines.length - 1].push({ item, adv });
        w += adv;
      });
      return { lines, upm, baseSize };
    },

    /* 平台模拟：各平台常见的文本渲染观感（颜色 / 字重描边 / 字距系数）。
       仅用于预览对照，不改变字体文件本身。 */
    platformStyle(platform) {
      const styles = {
        ios: { color: '#1c1c1e', weightStroke: 0.006, spacing: 1.02, label: 'iOS' },
        android: { color: '#202124', weightStroke: 0.004, spacing: 0.99, label: 'Android' },
        windows: { color: '#000000', weightStroke: 0.010, spacing: 1.0, label: 'Windows' },
      };
      return styles[platform] || { color: null, weightStroke: 0, spacing: 1, label: '' };
    },

    /* 渲染预览画布 */
    render(canvas, text, edited, zoom, showBounds, platform) {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const z = Math.max(0.1, Number(zoom) || 1);
      const ps = this.platformStyle(platform);
      const wrap = canvas.parentElement;
      const cssW = Math.max(320, wrap.clientWidth - 20);
      // 画布始终铺满窗口；缩放只作用于字形与行高，排版宽度需换算回未缩放坐标系。
      const layout = this.layout(text || ' ', edited, (cssW - 32) / z);
      const lineH = layout.baseSize * 1.85;
      const cssH = Math.max(140, layout.lines.length * lineH * z + 30);
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cssW, cssH);

      const font = APP.originalFont;
      const upm = font ? font.unitsPerEm : 1000;
      ctx.save();
      ctx.translate(16, 24 + layout.baseSize * z);
      ctx.scale(z, z);

      let y = 0;
      layout.lines.forEach(line => {
        let x = 0;
        line.forEach(({ item, adv }) => {
          const cp = item.cp;
          const sizeScale = layout.baseSize / upm;
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(sizeScale, -sizeScale);
          if (edited && item.glyph) {
            const p = item.glyph.params;
            const rgb = util.hexToRgb(p.color);
            let color = util.adjustColor(rgb, p.fine, p.brightness, p.hue);
            if (platform) color = ps.color || color;
            this.drawPath(ctx, item.glyph.path, color);
            // 平台字重模拟：叠加一层极细同色描边，近似 iOS/Android/Windows 的渲染差异。
            if (platform && ps.weightStroke) {
              ctx.save();
              ctx.lineWidth = ps.weightStroke / sizeScale;
              ctx.strokeStyle = color;
              ctx.lineJoin = 'round';
              const cmds = item.glyph.path.commands;
              ctx.beginPath();
              cmds.forEach(c => {
                switch (c.type) {
                  case 'M': ctx.moveTo(c.x, c.y); break;
                  case 'L': ctx.lineTo(c.x, c.y); break;
                  case 'Q': ctx.quadraticCurveTo(c.x1, c.y1, c.x, c.y); break;
                  case 'C': ctx.bezierCurveTo(c.x1, c.y1, c.x2, c.y2, c.x, c.y); break;
                  case 'Z': ctx.closePath(); break;
                }
              });
              ctx.stroke();
              ctx.restore();
            }
            if (showBounds) {
              const b = item.glyph.path.getBoundingBox();
              ctx.save();
              ctx.strokeStyle = '#ef4444';
              ctx.lineWidth = 1 / (z * sizeScale);
              ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
              ctx.restore();
            }
          } else if (font) {
            const g = font.charToGlyph(item.ch);
            if (g && g.path) this.drawPath(ctx, g.path, platform ? (ps.color || '#000') : '#000');
          }
          ctx.restore();
          x += adv * (platform ? ps.spacing : 1);
        });
        y += lineH;
      });
      ctx.restore();
    },

    /* 将命令数组构造为 opentype.Path */
    toPath(cmds) {
      const p = new opentype.Path();
      p.commands = cmds.map(c => Object.assign({}, c));
      return p;
    },

    /* 从 SVG path d 字符串解析为命令数组（支持 M L H V C S Q T Z，绝对/相对） */
    svgToCommands(d) {
      if (!d) return [];
      const tokens = d.match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
      const cmds = [];
      let i = 0, cx = 0, cy = 0, sx = 0, sy = 0, cmd = '', prevCtrl = null;
      const num = () => parseFloat(tokens[i++]);
      const isRel = c => c === c.toLowerCase();
      while (i < tokens.length) {
        const t = tokens[i];
        if (/[A-Za-z]/.test(t)) { cmd = t; i++; if (cmd === 'M' || cmd === 'm' || cmd === 'L' || cmd === 'l' || cmd === 'C' || cmd === 'c' || cmd === 'Q' || cmd === 'q' || cmd === 'S' || cmd === 's' || cmd === 'T' || cmd === 't' || cmd === 'H' || cmd === 'h' || cmd === 'V' || cmd === 'v' || cmd === 'Z' || cmd === 'z') { /* ok */ } }
        const upper = cmd.toUpperCase(), rel = isRel(cmd);
        if (upper === 'Z') { cmds.push({ type: 'Z' }); cx = sx; cy = sy; prevCtrl = null; cmd = rel ? 'm' : 'M'; continue; }
        if (upper === 'M') {
          let x = num(), y = num();
          if (rel) { x += cx; y += cy; }
          cmds.push({ type: 'M', x, y }); cx = sx = x; cy = sy = y; prevCtrl = null;
          cmd = rel ? 'l' : 'L'; continue;
        }
        if (upper === 'L') {
          let x = num(), y = num(); if (rel) { x += cx; y += cy; }
          cmds.push({ type: 'L', x, y }); cx = x; cy = y; prevCtrl = null; continue;
        }
        if (upper === 'H') {
          let x = num(); if (rel) x += cx;
          cmds.push({ type: 'L', x, y: cy }); cx = x; prevCtrl = null; continue;
        }
        if (upper === 'V') {
          let y = num(); if (rel) y += cy;
          cmds.push({ type: 'L', x: cx, y }); cy = y; prevCtrl = null; continue;
        }
        if (upper === 'C') {
          let x1 = num(), y1 = num(), x2 = num(), y2 = num(), x = num(), y = num();
          if (rel) { x1 += cx; y1 += cy; x2 += cx; y2 += cy; x += cx; y += cy; }
          cmds.push({ type: 'C', x1, y1, x2, y2, x, y }); cx = x; cy = y; prevCtrl = { x: x2, y: y2 }; continue;
        }
        if (upper === 'S') {
          let x2 = num(), y2 = num(), x = num(), y = num();
          if (rel) { x2 += cx; y2 += cy; x += cx; y += cy; }
          const x1 = prevCtrl ? 2 * cx - prevCtrl.x : cx, y1 = prevCtrl ? 2 * cy - prevCtrl.y : cy;
          cmds.push({ type: 'C', x1, y1, x2, y2, x, y }); cx = x; cy = y; prevCtrl = { x: x2, y: y2 }; continue;
        }
        if (upper === 'Q') {
          let x1 = num(), y1 = num(), x = num(), y = num();
          if (rel) { x1 += cx; y1 += cy; x += cx; y += cy; }
          cmds.push({ type: 'Q', x1, y1, x, y }); cx = x; cy = y; prevCtrl = { x: x1, y: y1 }; continue;
        }
        if (upper === 'T') {
          let x = num(), y = num(); if (rel) { x += cx; y += cy; }
          const x1 = prevCtrl ? 2 * cx - prevCtrl.x : cx, y1 = prevCtrl ? 2 * cy - prevCtrl.y : cy;
          cmds.push({ type: 'Q', x1, y1, x, y }); cx = x; cy = y; prevCtrl = { x: x1, y: y1 }; continue;
        }
        if (/[A-Za-z]/.test(t)) { cmd = t; i++; continue; }
        i++;
      }
      return cmds;
    },

    /* ===== 导出：基于 fonteditor-core，直接操作 glyf contours ===== */
    pathToContours(cmds) {
      const d = engine.toPath(cmds).toPathData(3);
      const obj = window.FontEditorCore.svg2ttfobject('<svg xmlns="http://www.w3.org/2000/svg"><path d="' + d + '"/></svg>', { combinePath: true });
      if (!obj || !obj.glyf || !obj.glyf.length) return null;
      const g = obj.glyf.find(x => x.contours && x.contours.length);
      return g ? g.contours : null;
    },

    /* 将变换后的 path 写成一个 glyf 字形对象 */
    makeGlyphFromPath(cms, cp, upm, adv, name) {
      let contours = engine.pathToContours(cms);
      if (!contours) return null;
      // svg2ttfobject 输出 1000 单位坐标系，需归一化到字体 upm
      const ratio = upm / 1000;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      contours = contours.map(c => c.map(p => {
        p.x = Math.round(p.x * ratio); p.y = Math.round(p.y * ratio);
        x1 = Math.min(x1, p.x); x2 = Math.max(x2, p.x);
        y1 = Math.min(y1, p.y); y2 = Math.max(y2, p.y);
        return p;
      }));
      return {
        name: name || (cp <= 0xFFFF ? 'uni' : 'u') + cp.toString(16).toUpperCase().padStart(4, '0'),
        unicode: [cp], contours,
        xMin: x1, xMax: x2, yMin: y1, yMax: y2,
        leftSideBearing: x1, advanceWidth: Math.max(1, Math.round(adv))
      };
    },

    /* 对已有 glyf 施加数值变换（不经过 path 中转，速度快、保真） */
    transformGlyph(g, rawP, upm) {
      if (!g || !g.contours || !g.contours.length) return false;
      const p = Object.assign({}, DEFAULTS, rawP);
      let changed = false;
      const sx = (p.size / 100) * (p.widthScale / 100);
      const sy = (p.size / 100);
      // 缩放：尺寸 + 横向比例
      if (sx !== 1 || sy !== 1) {
        g.contours.forEach(c => c.forEach(pt => { pt.x = Math.round(pt.x * sx); pt.y = Math.round(pt.y * sy); }));
        if (g.advanceWidth) g.advanceWidth = Math.round(g.advanceWidth * sx);
        changed = true;
      }
      // 左右 / 上浮下沉（按 upm 比例）
      const dx = Math.round((p.xOffset / 100) * upm);
      const dy = Math.round((p.baseline / 100) * upm);
      if (dx || dy) {
        g.contours.forEach(c => c.forEach(pt => { pt.x += dx; pt.y += dy; }));
        if (g.advanceWidth) g.advanceWidth += dx;
        changed = true;
      }
      // 加粗：Clipper 多边形 offset，外轮廓放大 / 孔洞收缩，布尔清理自相交
      if (Math.abs(p.weight - 400) > 10) {
        const delta = engine.weightDelta(p, upm);
        if (delta && window.ClipperLib) {
          const polys = g.contours.map(c => engine.contourToPoly(c)).filter(Boolean);
          const out = engine.clipOffset(polys, delta);
          if (out.length) {
            g.contours = out.map(poly => poly.map(pt => ({ x: pt.x, y: pt.y, onCurve: true })));
            changed = true;
          }
        }
      }
      // 斜体：沿基线切变
      if (p.italic && p.italicAngle) {
        const tan = Math.tan(p.italicAngle * Math.PI / 180);
        g.contours.forEach(c => c.forEach(pt => { pt.x = Math.round(pt.x + tan * pt.y); }));
        changed = true;
      }
      // 字距
      if (p.letterSpacing) {
        if (g.advanceWidth) g.advanceWidth = Math.max(1, Math.round(g.advanceWidth + (p.letterSpacing / 100) * upm));
        changed = true;
      }
      if (changed) engine.recalcGlyphBounds(g);
      return changed;
    },

    /* 重算 glyf 边界字段（writer 依赖这些字段） */
    recalcGlyphBounds(g) {
      if (!g || !g.contours || !g.contours.length) return;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      g.contours.forEach(c => c.forEach(pt => {
        x1 = Math.min(x1, pt.x); x2 = Math.max(x2, pt.x);
        y1 = Math.min(y1, pt.y); y2 = Math.max(y2, pt.y);
      }));
      if (!isFinite(x1)) return;
      g.xMin = x1; g.xMax = x2; g.yMin = y1; g.yMax = y2;
      g.leftSideBearing = x1;
      if (g.advanceWidth !== undefined) g.rightSideBearing = g.advanceWidth - x2;
    },

    /* 二次贝塞尔轮廓的法向偏移：与预览共用 miter 限制算法，避免控制点平移造成扭曲 */
    offsetContour(contour, delta) {
      const pts = contour;
      if (pts.length < 3) return;
      const shifted = engine.offsetPolygon(pts, delta, 1);
      pts.forEach((pt, i) => { pt.x = Math.round(shifted[i].x); pt.y = Math.round(shifted[i].y); });
    },

    /* 生成指定字重的静态母版（供 VF 编译）：临时改写引擎的 edits 镜像，编译完恢复。
       React 状态由 store 管理、不读 window.APP，因此这里改写镜像不会触发界面重绘。 */
    async buildMasterAtWeight(weight) {
      const savedEdits = APP.edits;
      const restore = [];
      try {
        const global = Object.assign({}, savedEdits.global || {}, { weight });
        const specific = Object.assign({}, savedEdits.specific || {});
        Object.keys(specific).forEach(key => {
          const v = specific[key];
          if (!v || typeof v !== 'object') return;
          const had = Object.prototype.hasOwnProperty.call(v, 'weight');
          const base = Number.isFinite(Number(v.weight)) ? Number(v.weight) : 400;
          restore.push([v, had, v.weight]);
          specific[key] = Object.assign({}, v, { weight: Math.min(900, Math.max(100, weight + (base - 400))) });
        });
        APP.edits = Object.assign({}, savedEdits, { global, specific });
        return await engine.buildExportFont(null);
      } finally {
        APP.edits = savedEdits;
        for (const [v, had, old] of restore) { if (had) v.weight = old; }
      }
    },

    /* 导出 TTF 字节数组 */
    async buildExportFont(onProgress) {
      const yieldFrame = () => new Promise(resolve => window.setTimeout(resolve, 24));
      if (!APP.originalBuffer) throw new Error('尚未导入字体');
      const core = window.FontEditorCore;
      if (!core) throw new Error('导出核心未就绪');
      const editor = core.createFont(APP.originalBuffer.slice(0), { type: 'ttf', hinting: true, kerning: true });
      const fo = editor.get();
      const upm = fo.head.unitsPerEm || 1000;
      if (onProgress) { onProgress(1, 10); await yieldFrame(); }

      // 码点 → glyf 索引映射
      const cmap = fo.cmap || {};
      const unicodeToGlyph = {};
      Object.keys(cmap).forEach(k => { unicodeToGlyph[Number(k)] = cmap[k]; });

      const overrides = APP.overrides || {};
      const specific = APP.edits.specific || {};
      const globalEdit = APP.edits.global || {};
      const hasGlobal = Object.keys(globalEdit).length > 0;
      const touched = new Set();

      // 1) 修符 / 替换覆盖：整字形替换
      Object.keys(overrides).forEach(key => {
        const cp = Number(key), ov = overrides[key];
        const params = engine.paramsFor(cp);
        // 在原始 commands 上叠加参数变换，再转 contours
        let cmds = ov.commands.map(c => Object.assign({}, c));
        cmds = engine.transformCommands(cmds, params, ov.upm || upm);
        const glyph = engine.makeGlyphFromPath(cmds, cp, upm, ov.advanceWidth * (params.size / 100), (fo.glyf[unicodeToGlyph[cp]] || {}).name);
        if (!glyph) return;
        let idx = unicodeToGlyph[cp];
        if (idx === undefined) {
          idx = fo.glyf.length;
          fo.glyf.push(glyph);
          unicodeToGlyph[cp] = idx;
        } else {
          fo.glyf[idx] = glyph;
        }
        touched.add(cp);
      });
      if (onProgress) { onProgress(3, 10); await yieldFrame(); }

      // 2) 全局调整（对所有已有字符施加数值变换）
      if (hasGlobal) {
        Object.keys(unicodeToGlyph).forEach(k => {
          const cp = Number(k);
          if (touched.has(cp) || cp < 32) return;
          if (util.isExcluded && util.isExcluded(cp)) return;
          const idx = unicodeToGlyph[cp];
          engine.transformGlyph(fo.glyf[idx], globalEdit, upm);
          touched.add(cp);
        });
      }
      if (onProgress) { onProgress(6, 10); await yieldFrame(); }

      // 3) 指定字符调整（未被覆盖的）
      Object.keys(specific).forEach(key => {
        const cp = Number(key);
        if (touched.has(cp)) return;
        const idx = unicodeToGlyph[cp];
        if (idx === undefined) return;
        engine.transformGlyph(fo.glyf[idx], specific[cp], upm);
        touched.add(cp);
      });
      if (onProgress) { onProgress(7, 10); await yieldFrame(); }

      // 4) 新增 cmap 映射（对原本不存在的码点）
      Object.keys(overrides).forEach(key => {
        const cp = Number(key);
        if (cp < 32) return;
        const idx = unicodeToGlyph[cp];
        if (idx === undefined || idx >= fo.glyf.length) return;
        if (!fo.cmap) fo.cmap = {};
        fo.cmap[cp] = idx;
      });
      if (onProgress) { onProgress(8, 10); await yieldFrame(); }

      // 5) 内部名称
      if (APP.fontFamily && fo.name) {
        fo.name.fontFamily = APP.fontFamily;
        fo.name.preferredFamily = APP.fontFamily;
        fo.name.fullName = APP.fontFamily + ' ' + (APP.fontStyle || 'Regular');
      }
      if (APP.fontStyle && fo.name) fo.name.fontSubfamily = APP.fontStyle;

      // 6) 字体垂直度量覆盖（hhea + OS/2）。null 保持原样；写入后影响行高与排版。
      const metrics = APP.metrics || {};
      const applyMetric = (value, hheaKey, os2Key) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return;
        if (fo.hhea && hheaKey in fo.hhea) fo.hhea[hheaKey] = Math.round(value);
        const os2 = fo['OS/2'];
        if (os2 && os2Key) os2[os2Key] = Math.round(value);
      };
      applyMetric(metrics.ascender, 'ascent', 'sTypoAscender');
      applyMetric(metrics.descender, 'descent', 'sTypoDescender');
      applyMetric(metrics.lineGap, 'lineGap', 'sTypoLineGap');

      if (onProgress) { onProgress(9, 10); await yieldFrame(); }
      const buffer = editor.write({ type: 'ttf', hinting: true, kerning: true });
      if (onProgress) onProgress(10, 10);
      return buffer;
    },

    /* 对命令数组施加变换（导出用，与 glyphFor 预览保持一致） */
    transformCommands(cmds, rawP, upm) {
      const p = Object.assign({}, DEFAULTS, rawP);
      const sx = (p.size / 100) * (p.widthScale / 100), sy = p.size / 100;
      const dx = (p.xOffset / 100) * upm, dy = (p.baseline / 100) * upm;
      const tan = (p.italic && p.italicAngle) ? Math.tan(p.italicAngle * Math.PI / 180) : 0;
      let out = cmds.map(c => {
        const n = Object.assign({}, c);
        ['x', 'x1', 'x2'].forEach(k => { if (n[k] !== undefined) n[k] = n[k] * sx; });
        ['y', 'y1', 'y2'].forEach(k => { if (n[k] !== undefined) n[k] = n[k] * sy; });
        return n;
      });
      if (tan) out.forEach(c => { ['x', 'x1', 'x2'].forEach(k => { const c2 = c[k === 'x' ? 'y' : k === 'x1' ? 'y1' : 'y2']; if (c[k] !== undefined && c2 !== undefined) c[k] += tan * c2; }); });
      out.forEach(c => {
        if (c.x !== undefined) c.x += dx; if (c.y !== undefined) c.y += dy;
        if (c.x1 !== undefined) c.x1 += dx; if (c.y1 !== undefined) c.y1 += dy;
        if (c.x2 !== undefined) c.x2 += dx; if (c.y2 !== undefined) c.y2 += dy;
      });
      if (Math.abs(p.weight - 400) > 10) {
        const d = engine.weightDelta(p, upm);
        if (d) out = engine.offsetPath(out, d);
      }
      return out;
    },

    download(buffer, filename) {
      const blob = new Blob([buffer], { type: 'font/ttf' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      a.remove();
    }
  };

  global.engine = engine;
})(window);
