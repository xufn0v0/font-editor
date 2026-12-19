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

      // 加粗剪细：V6 逐点法线偏移，保留二次曲线控制点，预览与导出同一套算法
      if (p.weight !== 400 && Math.abs(p.weight - 400) > 10) {
        const delta = engine.weightDelta(p, upm);
        if (delta) {
          const holder = { contours: engine.cmdsToContours(cmds), advanceWidth: base.advanceWidth };
          engine.boldContours(holder, delta, {});
          cmds = engine.contoursToCmds(holder.contours);
        }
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
      // 加粗剪细：V6 逐点法线偏移，直接改控制点保留曲线，逐轮廓判方向 + 防自交/反绕/左边界裁切
      if (Math.abs(p.weight - 400) > 10) {
        const delta = engine.weightDelta(p, upm);
        if (delta && engine.boldContours(g, delta, {}).boldShiftX !== undefined) changed = true;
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

    /* ===== V6 加粗剪细算法（逐点法线偏移，保留 TrueType 二次曲线控制点） ===== */
    clamp(v, min, max) { return Math.min(max, Math.max(min, v)); },

    /* 按轮廓左法线偏移，直接改变笔画厚度；防短边/锐角翻转自交、孔洞反绕。
       distance 符号由调用方按轮廓方向给出；onCurve 控制点与端点一起平移，曲线形状得以保留。 */
    offsetContour(contour, distance, miterFactor = 1.65) {
      if (!distance || contour.length < 3) return;
      const src = contour.map(p => ({ x: p.x, y: p.y }));
      const n = src.length;
      let origArea = 0;
      for (let i = 0; i < n; i++) {
        const p = src[i], q = src[(i + 1) % n];
        origArea += p.x * q.y - q.x * p.y;
      }
      const disp = new Array(n);
      for (let i = 0; i < n; i++) {
        const p = src[i];
        let prev = null, next = null, al = 0, bl = 0;
        for (let step = 1; step < n; step++) {
          const cand = src[(i - step + n) % n];
          const len = Math.hypot(p.x - cand.x, p.y - cand.y);
          if (len >= 0.5) { prev = cand; al = len; break; }
        }
        for (let step = 1; step < n; step++) {
          const cand = src[(i + step) % n];
          const len = Math.hypot(cand.x - p.x, cand.y - p.y);
          if (len >= 0.5) { next = cand; bl = len; break; }
        }
        if (!prev || !next) { disp[i] = { x: 0, y: 0 }; continue; }
        const ax = p.x - prev.x, ay = p.y - prev.y, bx = next.x - p.x, by = next.y - p.y;
        const n1x = -ay / al, n1y = ax / al, n2x = -by / bl, n2y = bx / bl;
        let nx = n1x + n2x, ny = n1y + n2y, nl = Math.hypot(nx, ny);
        if (nl < 0.01) { nx = n1x; ny = n1y; }
        else { nx /= nl; ny /= nl; }
        const dot = nx * n1x + ny * n1y;
        let move = Math.abs(dot) > 0.25 ? distance / dot : distance;
        let limit = Math.abs(distance) * miterFactor;
        // 细笔画端头保护：尖角处 miter 位移会被放大到约 delta 的 1.4 倍甚至更高，
        // 当该点相邻两条边较短（细笔画的端头/拐角），两端反向撑开会把短边膨胀数倍，
        // 与邻近笔画穿插形成三角缺口与错位。因此按较短邻边限制 miter 位移上限，
        // 保留一个 delta 比例的下限以维持正常加粗幅度（低字重时位移小，不受影响）。
        const shortNeighbor = Math.min(al, bl);
        if (shortNeighbor > 0) limit = Math.min(limit, Math.max(shortNeighbor, Math.abs(distance) * 0.55));
        move = engine.clamp(move, -limit, limit);
        disp[i] = { x: nx * move, y: ny * move };
      }
      // 防折角自交：偏移后端点使该边缩短超过 95% 或反向时，仅对该边两端按比例收敛偏移
      const scales = new Array(n).fill(1);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const odx = src[j].x - src[i].x, ody = src[j].y - src[i].y;
          const l2 = odx * odx + ody * ody;
          if (l2 < 1) continue;
          const ddx = disp[j].x * scales[j] - disp[i].x * scales[i];
          const ddy = disp[j].y * scales[j] - disp[i].y * scales[i];
          const proj = (odx * ddx + ody * ddy) / l2;
          if (proj < -0.95) {
            const factor = engine.clamp(0.95 / (-proj), 0, 1);
            scales[i] *= factor;
            scales[j] *= factor;
          }
        }
      }
      // 内孔收缩过度导致轮廓整体反绕（面积变号）时，二分回退该轮廓偏移，防止穿透挖空笔画
      let globalScale = 1;
      const areaAt = (gs) => {
        let a = 0;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const px = src[i].x + disp[i].x * scales[i] * gs, py = src[i].y + disp[i].y * scales[i] * gs;
          const qx = src[j].x + disp[j].x * scales[j] * gs, qy = src[j].y + disp[j].y * scales[j] * gs;
          a += px * qy - qx * py;
        }
        return a;
      };
      if (origArea !== 0 && areaAt(1) * origArea <= 0) {
        let lo = 0, hi = 1;
        for (let k = 0; k < 8; k++) {
          const mid = (lo + hi) / 2;
          if (areaAt(mid) * origArea > 0) lo = mid; else hi = mid;
        }
        globalScale = lo * 0.9;
      }
      for (let i = 0; i < n; i++) {
        contour[i].x = Math.round(src[i].x + disp[i].x * scales[i] * globalScale);
        contour[i].y = Math.round(src[i].y + disp[i].y * scales[i] * globalScale);
      }
    },

    /* 采样轮廓各段真实中点（含二次曲线中点），用于区分真正嵌套的孔与跨过空白的横杠 */
    contourSampleMidpoints(contour) {
      const pts = [];
      const n = contour.length;
      if (!n) return pts;
      const last = contour[n - 1], first = contour[0];
      let cursor = first.onCurve ? first : last.onCurve ? last : { x: (last.x + first.x) / 2, y: (last.y + first.y) / 2 };
      for (let i = 0; i < n; i++) {
        const cur = contour[i], next = contour[(i + 1) % n];
        if (cur.onCurve && next.onCurve) {
          pts.push({ x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 });
          cursor = next;
        } else if (!cur.onCurve) {
          const end = next.onCurve ? next : { x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 };
          pts.push({
            x: 0.25 * cursor.x + 0.5 * cur.x + 0.25 * end.x,
            y: 0.25 * cursor.y + 0.5 * cur.y + 0.25 * end.y
          });
          cursor = end;
        }
      }
      return pts;
    },

    /* 射线法判断点是否在真实二次曲线轮廓内（控制点不当顶点） */
    contourContainsPoint(contour, point) {
      const y = point.y + 1e-7;
      let inside = false;
      const crossLine = (a, b) => {
        if ((a.y > y) !== (b.y > y) && point.x < a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)) inside = !inside;
      };
      const last = contour[contour.length - 1], first = contour[0];
      let cursor = first.onCurve ? first : last.onCurve ? last : { x: (last.x + first.x) / 2, y: (last.y + first.y) / 2 };
      for (let i = 0; i < contour.length; i++) {
        const cur = contour[i], next = contour[(i + 1) % contour.length];
        if (cur.onCurve && next.onCurve) {
          crossLine(cur, next); cursor = next;
        } else if (!cur.onCurve) {
          const end = next.onCurve ? next : { x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 };
          const a = cursor.y - 2 * cur.y + end.y, b = 2 * (cur.y - cursor.y), c = cursor.y - y;
          const roots = Math.abs(a) < 1e-9 ? (b ? [-c / b] : []) : (() => {
            const d = b * b - 4 * a * c;
            return d > 0 ? [(-b - Math.sqrt(d)) / (2 * a), (-b + Math.sqrt(d)) / (2 * a)] : [];
          })();
          for (const t of roots) {
            if (t < 0 || t >= 1) continue;
            const m = 1 - t, x = m * m * cursor.x + 2 * m * t * cur.x + t * t * end.x;
            if (point.x < x) inside = !inside;
          }
          cursor = end;
        }
      }
      return inside;
    },

    /* 二次曲线轮廓的精确包围盒（含曲线极值点），用于嵌套判断 */
    contoursGeomBox(contours) {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      const add = (x, y) => { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; };
      const bezT = (a, b, c) => { const d = a + c - 2 * b; return d === 0 ? 0.5 : Math.max(0, Math.min(1, (a - b) / d)); };
      const bezAt = (a, b, c, t) => { const m = 1 - t; return m * m * a + 2 * m * t * b + t * t * c; };
      for (const contour of contours) {
        const l = contour.length;
        if (!l) continue;
        let cursorPoint;
        for (let i = 0; i < l; i++) {
          const curPoint = contour[i];
          const prevPoint = i === 0 ? contour[l - 1] : contour[i - 1];
          const nextPoint = i === l - 1 ? contour[0] : contour[i + 1];
          if (i === 0) {
            cursorPoint = curPoint.onCurve ? curPoint
              : prevPoint.onCurve ? prevPoint
              : { x: (prevPoint.x + curPoint.x) / 2, y: (prevPoint.y + curPoint.y) / 2 };
          }
          if (curPoint.onCurve && nextPoint.onCurve) {
            add(curPoint.x, curPoint.y); add(nextPoint.x, nextPoint.y);
            cursorPoint = nextPoint;
          } else if (!curPoint.onCurve) {
            const end = nextPoint.onCurve ? nextPoint : { x: (curPoint.x + nextPoint.x) / 2, y: (curPoint.y + nextPoint.y) / 2 };
            const t1 = bezT(cursorPoint.x, curPoint.x, end.x), t2 = bezT(cursorPoint.y, curPoint.y, end.y);
            add(bezAt(cursorPoint.x, curPoint.x, end.x, t1), bezAt(cursorPoint.y, curPoint.y, end.y, t1));
            add(bezAt(cursorPoint.x, curPoint.x, end.x, t2), bezAt(cursorPoint.y, curPoint.y, end.y, t2));
            add(end.x, end.y);
            cursorPoint = end;
          }
        }
      }
      return { x1, y1, x2, y2 };
    },

    /* V6 加粗剪细主入口：直接改 g.contours（保留控制点），逐轮廓判方向后偏移，并防左边界裁切。
       delta > 0 加粗、< 0 剪细；opts.isColorLayer 时收紧 miter、不做左边界平移。返回 { boldShiftX }。 */
    boldContours(g, delta, opts) {
      opts = opts || {};
      if (!g || !g.contours || !g.contours.length || !delta) return { boldShiftX: 0 };
      let preBoldXMin = Infinity;
      for (const contour of g.contours) for (const p of contour) if (p.x < preBoldXMin) preBoldXMin = p.x;
      const shapes = g.contours.map(contour => {
        let area = 0;
        for (let i = 0; i < contour.length; i++) {
          const p = contour[i], q = contour[(i + 1) % contour.length];
          area += p.x * q.y - q.x * p.y;
        }
        const box = engine.contoursGeomBox([contour]);
        return { contour, area, minX: box.x1, maxX: box.x2, minY: box.y1, maxY: box.y2, mids: engine.contourSampleMidpoints(contour) };
      });
      for (const shape of shapes) {
        if (!shape.area) continue;
        const points = shape.contour;
        const p = points.find(v => v.onCurve) || { x: (points[0].x + points[points.length - 1].x) / 2, y: (points[0].y + points[points.length - 1].y) / 2 };
        let depth = 0;
        for (const parent of shapes) {
          if (parent === shape) continue;
          const enclosed = parent.minX < shape.minX && parent.maxX > shape.maxX &&
            parent.minY < shape.minY && parent.maxY > shape.maxY;
          if (!enclosed) {
            if (shape.area > 0 || parent.area * shape.area >= 0 || parent.minX >= shape.maxX || parent.maxX <= shape.minX ||
                parent.minY >= shape.maxY || parent.maxY <= shape.minY) continue;
            const onCurve = points.filter(v => v.onCurve);
            if (!onCurve.length) continue;
            const inside = onCurve.filter(v => engine.contourContainsPoint(parent.contour, v)).length;
            if (inside * 2 < onCurve.length) {
              const middle = onCurve.filter((v, i) => {
                const next = onCurve[(i + 1) % onCurve.length];
                return engine.contourContainsPoint(parent.contour, { x: (v.x + next.x) / 2, y: (v.y + next.y) / 2 });
              }).length;
              if (inside + middle <= onCurve.length) continue;
            }
          } else {
            if (!engine.contourContainsPoint(parent.contour, p)) continue;
            if (shape.mids.some(m => !engine.contourContainsPoint(parent.contour, m))) continue;
            if (parent.area * shape.area > 0 && points.some(v => v.onCurve && !engine.contourContainsPoint(parent.contour, v))) continue;
          }
          depth++;
        }
        shape.direction = (shape.area > 0 ? -1 : 1) * (depth % 2 ? -1 : 1);
      }
      const miterFactor = opts.isColorLayer ? 1.0 : 1.65;
      for (const shape of shapes) if (shape.direction) engine.offsetContour(shape.contour, delta * shape.direction, miterFactor);

      // 清理偏移后退化成点/线的轮廓：孔洞（内轮廓）在加粗时被收缩过头，塌成极小的闭合环，
      // 光栅化时在笔画内部形成噪点/伪影。这类孔洞在视觉上本应消失（笔画合并），直接丢弃即可。
      // 判定用「原始尺寸」与「偏移后尺寸」双重条件：字体本就存在的小装饰点（原始宽或高 <8）保留，
      // 原本正常（宽高都 ≥8）却收缩到宽或高 ≤3 单位的才清理，避免误删字形细节。
      const kept = [];
      for (const shape of shapes) {
        // shape.minX/maxX 等是偏移前包围盒（构造 shapes 时采集）
        const origW = shape.maxX - shape.minX, origH = shape.maxY - shape.minY;
        let nx1 = Infinity, ny1 = Infinity, nx2 = -Infinity, ny2 = -Infinity;
        for (const p of shape.contour) {
          if (p.x < nx1) nx1 = p.x; if (p.x > nx2) nx2 = p.x;
          if (p.y < ny1) ny1 = p.y; if (p.y > ny2) ny2 = p.y;
        }
        const newW = nx2 - nx1, newH = ny2 - ny1;
        // 原始是正常的轮廓（宽高都 ≥8），偏移后塌成极小环 → 丢弃
        if (origW >= 8 && origH >= 8 && (newW <= 3 || newH <= 3)) continue;
        kept.push(shape.contour);
      }
      if (kept.length !== g.contours.length) {
        g.contours = kept;
        engine.recalcGlyphBounds(g);
      }

      let boldShiftX = Number(opts.boldShiftX) || 0;
      if (delta > 0 && !opts.isColorLayer && Number.isFinite(preBoldXMin) && preBoldXMin >= 0) {
        let postBoldXMin = Infinity;
        for (const contour of g.contours) for (const p of contour) if (p.x < postBoldXMin) postBoldXMin = p.x;
        if (Number.isFinite(postBoldXMin) && postBoldXMin < 0) boldShiftX = -postBoldXMin;
      }
      if (boldShiftX > 0) {
        for (const contour of g.contours) for (const p of contour) p.x += boldShiftX;
        if (g.advanceWidth) g.advanceWidth = Math.max(1, g.advanceWidth + boldShiftX);
      }
      return { boldShiftX };
    },

    /* opentype path commands → contours（保留 Q 的控制点为 offCurve；C 三次曲线采样降级为折线） */
    cmdsToContours(cmds) {
      const contours = [];
      let cur = null;
      (cmds || []).forEach(c => {
        if (c.type === 'M') {
          if (cur && cur.length) contours.push(cur);
          cur = [{ x: c.x, y: c.y, onCurve: true }];
        } else if (c.type === 'L') {
          if (cur) cur.push({ x: c.x, y: c.y, onCurve: true });
        } else if (c.type === 'Q') {
          if (cur) {
            cur.push({ x: c.x1, y: c.y1, onCurve: false });
            cur.push({ x: c.x, y: c.y, onCurve: true });
          }
        } else if (c.type === 'C' && cur) {
          const p0 = cur[cur.length - 1];
          for (let j = 1; j <= 12; j++) {
            const t = j / 12, u = 1 - t;
            cur.push({
              x: u * u * u * p0.x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
              y: u * u * u * p0.y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
              onCurve: true
            });
          }
        } else if (c.type === 'Z') {
          if (cur && cur.length) contours.push(cur);
          cur = null;
        }
      });
      if (cur && cur.length) contours.push(cur);
      return contours.map(ct => {
        while (ct.length > 1) {
          const a = ct[0], b = ct[ct.length - 1];
          if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && a.onCurve && b.onCurve) ct.pop();
          else break;
        }
        return ct;
      }).filter(ct => ct.length >= 2);
    },

    /* contours → opentype path commands（保留二次曲线：offCurve 控制点 + 隐含中点） */
    contoursToCmds(contours) {
      const out = [];
      (contours || []).forEach(ct => {
        if (!ct || ct.length < 2) return;
        let s = ct.findIndex(p => p.onCurve);
        if (s < 0) return;
        const pts = ct.slice(s).concat(ct.slice(0, s));
        out.push({ type: 'M', x: pts[0].x, y: pts[0].y });
        let i = 1;
        const n = pts.length;
        let guard = 0;
        while (i < n && guard++ <= n + 2) {
          const cur = pts[i % n];
          if (cur.onCurve) {
            // 仅当末点确实与起点重合时才跳过（cmdsToContours 通常已去掉重合末点，
            // 若在此无条件 break 会丢掉轮廓最后一个真实顶点，导致孔洞缺边、渲染成黑块）
            if (i === n - 1 && Math.abs(cur.x - pts[0].x) < 0.5 && Math.abs(cur.y - pts[0].y) < 0.5) break;
            out.push({ type: 'L', x: cur.x, y: cur.y });
            i++;
          } else {
            const next = pts[(i + 1) % n];
            let end, step;
            if (next && !next.onCurve) {
              end = { x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 };
              step = 1;
            } else {
              end = (i + 1) < n ? next : pts[0];
              step = 2;
            }
            out.push({ type: 'Q', x1: cur.x, y1: cur.y, x: end.x, y: end.y });
            i += step;
          }
        }
        out.push({ type: 'Z' });
      });
      return out;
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
        if (d) {
          const holder = { contours: engine.cmdsToContours(out), advanceWidth: 0 };
          engine.boldContours(holder, d, {});
          out = engine.contoursToCmds(holder.contours);
        }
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
