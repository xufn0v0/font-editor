/* apple-formats.js — iOS 系统字体替换用的导出格式：TTC / SFUI / 锁屏 TTC / VF。
   移植字造参考工具的结构化构建逻辑：字形轮廓完全来自用户编辑后的 TTF，
   这里只负责按苹果字体文件的结构重新封装（名字表 / 字重标记 / 表目录 / 可变轴）。
   SFUI / 锁屏 TTC / VF 需要 fontTools，使用随包内置的离线 Pyodide 运行时；TTC 为纯 JS。 */
(function (global) {
  'use strict';

  const PREFIX = 'https://pyodide.local/';
  let compilerPromise = null;
  let rostersPromise = null;

  function loadText(url) {
    return fetch(url, { cache: 'no-store' }).then(r => {
      if (!r.ok) throw new Error('资源加载失败：' + url);
      return r.text();
    });
  }

  async function inflate(b64) {
    if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器太旧，缺少本地解压能力，无法导出该格式');
    const bin = atob(b64), gz = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
    const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /* 按需启动离线 Pyodide + fontTools。整个运行时从内置压缩包解出，不联网。 */
  async function loadCompiler(onNote) {
    if (compilerPromise) return compilerPromise;
    compilerPromise = (async () => {
      onNote && onNote('正在启动本地字体引擎（第一次约需几秒）…');
      const payload = JSON.parse(await loadText('/js/vendor/vf-payload.json'));
      const blobs = {};
      const mime = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.zip': 'application/zip', '.json': 'application/json' };
      for (const [name, b64] of Object.entries(payload)) {
        if (name.endsWith('.whl')) continue;
        const ext = name.slice(name.lastIndexOf('.'));
        blobs[name] = URL.createObjectURL(new Blob([await inflate(b64)], { type: mime[ext] || 'application/octet-stream' }));
      }
      const origFetch = global.fetch;
      const realFetch = (input, init) => origFetch.call(global, input, init);
      global.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : (input instanceof Request ? input.url : String(input));
        const name = url.startsWith(PREFIX) ? url.slice(PREFIX.length).split('?')[0] : null;
        return name && blobs[name] ? realFetch(blobs[name]) : realFetch(input, init);
      };
      try {
        const mod = await import(/* @vite-ignore */ blobs['pyodide.mjs']);
        await import(/* @vite-ignore */ blobs['pyodide.asm.js']);
        const py = await mod.loadPyodide({
          indexURL: PREFIX,
          stdLibURL: blobs['python_stdlib.zip'],
          lockFileContents: await (await realFetch(blobs['pyodide-lock.json'])).json()
        });
        py.FS.writeFile('/fonttools.whl', await inflate(payload['fonttools-4.56.0-py3-none-any.whl']));
        const brotliKey = Object.keys(payload).find(k => k.startsWith('brotli-') && k.endsWith('.whl'));
        if (brotliKey) py.FS.writeFile('/brotli.whl', await inflate(payload[brotliKey]));
        await py.runPythonAsync("import sys\nsys.path.append('/fonttools.whl')\nimport fontTools");
        if (brotliKey) {
          try {
            await py.runPythonAsync(
              "import zipfile, os\n" +
              "os.makedirs('/brotli-pkg', exist_ok=True)\n" +
              "with zipfile.ZipFile('/brotli.whl') as z: z.extractall('/brotli-pkg')\n" +
              "sys.path.insert(0, '/brotli-pkg')\n" +
              "import brotli"
            );
          } catch (_) { /* WOFF2 不可用时仍可导出其他格式 */ }
        }
        for (const url of Object.values(blobs)) URL.revokeObjectURL(url);
        return py;
      } finally {
        global.fetch = origFetch;
      }
    })();
    try { return await compilerPromise; }
    catch (e) { compilerPromise = null; throw e; }
  }

  function loadRosters() {
    if (!rostersPromise) {
      rostersPromise = Promise.all([
        loadText('/js/vendor/apple-roster-main.json').then(JSON.parse),
        loadText('/js/vendor/apple-roster-sfui.json').then(JSON.parse),
        loadText('/js/vendor/apple-roster-clock.json').then(JSON.parse),
      ]).then(([main, sfui, clock]) => ({ main, sfui, clock }));
    }
    return rostersPromise;
  }

  /* ---------- SFNT 表目录工具 ---------- */
  function sfntDirectory(bytes, offset = 0) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (offset + 12 > bytes.length || ![0x00010000, 0x74727565].includes(dv.getUint32(offset))) throw new Error('字体不是 TrueType 格式');
    const n = dv.getUint16(offset + 4);
    if (!n || n > 128 || offset + 12 + n * 16 > bytes.length) throw new Error('字体目录损坏');
    const entries = new Map();
    for (let i = 0; i < n; i++) {
      const p = offset + 12 + i * 16;
      const tag = String.fromCharCode(...bytes.subarray(p, p + 4));
      const start = dv.getUint32(p + 8), length = dv.getUint32(p + 12);
      if (start > bytes.length || length > bytes.length - start) throw new Error('字体表超出边界');
      // fonteditor-core 导出偶尔会写入重复的 GPOS 表；与 fontTools 一致保留首个有效项。
      if (entries.has(tag)) continue;
      entries.set(tag, { start, length, data: bytes.subarray(start, start + length) });
    }
    for (const tag of ['head', 'name', 'OS/2', 'glyf', 'loca', 'cmap', 'hmtx', 'maxp']) if (!entries.has(tag)) throw new Error('字体缺少 ' + tag + ' 表');
    return entries;
  }

  function checksumOfBytes(bytes) {
    let sum = 0; const n = bytes.length; let i = 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (; i + 4 <= n; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
    let rem = 0;
    for (let j = i; j < n; j++) rem = (rem << 8) | bytes[j];
    for (let k = 0; k < ((4 - (n - i)) & 3); k++) rem <<= 8;
    return (sum + rem) >>> 0;
  }

  function nameTable(face) {
    const mac = [[1, face.fam], [2, face.sub], [4, face.full], [6, face.ps]].filter(([, s]) => s && /^[\x20-\x7e]*$/.test(s));
    const win = [[1, face.fam], [2, face.sub], [3, face.ps + ';1.000;builtin'], [4, face.full], [5, 'Version 1.000'], [6, face.ps], [16, face.tfam], [17, face.tsub]].filter(([, s]) => s);
    const records = [];
    for (const [id, s] of mac) records.push({ pid: 1, eid: 0, lid: 0, id, bytes: Uint8Array.from([...s].map(c => c.charCodeAt(0))) });
    for (const [id, s] of win) {
      const bytes = new Uint8Array(s.length * 2);
      for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); bytes[i * 2] = c >> 8; bytes[i * 2 + 1] = c & 255; }
      records.push({ pid: 3, eid: 1, lid: 0x409, id, bytes });
    }
    const head = 6 + records.length * 12, total = head + records.reduce((sum, r) => sum + r.bytes.length, 0);
    if (total > 0xffff) throw new Error('名称表超出 16 位上限');
    const out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint16(0, 0); dv.setUint16(2, records.length); dv.setUint16(4, head);
    let at = head;
    records.forEach((r, i) => {
      const p = 6 + i * 12;
      dv.setUint16(p, r.pid); dv.setUint16(p + 2, r.eid); dv.setUint16(p + 4, r.lid); dv.setUint16(p + 6, r.id);
      dv.setUint16(p + 8, r.bytes.length); dv.setUint16(p + 10, at - head);
      out.set(r.bytes, at); at += r.bytes.length;
    });
    return out;
  }

  function cmapCoverage(data) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength), found = new Set();
    if (data.length < 4) throw new Error('字体 cmap 损坏');
    const n = dv.getUint16(2);
    if (4 + n * 8 > data.length) throw new Error('字体 cmap 目录损坏');
    let supported = false, visited = 0;
    for (let i = 0; i < n; i++) {
      const r = 4 + i * 8, platform = dv.getUint16(r), encoding = dv.getUint16(r + 2), p = dv.getUint32(r + 4);
      if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) || p + 4 > data.length) continue;
      const fmt = dv.getUint16(p);
      if (fmt === 12 && p + 16 <= data.length) {
        const length = dv.getUint32(p + 4), groups = dv.getUint32(p + 12);
        if (length < 16 || length > data.length - p || groups > (length - 16) / 12) throw new Error('字体 cmap 格式 12 损坏');
        supported = true;
        for (let j = 0; j < groups; j++) {
          const q = p + 16 + j * 12, start = dv.getUint32(q), end = dv.getUint32(q + 4), glyph = dv.getUint32(q + 8);
          if (end < start || end > 0x10ffff || (visited += end - start + 1) > 1000000) throw new Error('字体 cmap 范围异常');
          for (let cp = start; cp <= end; cp++) if (glyph + cp - start) found.add(cp);
        }
      } else if (fmt === 4 && p + 16 <= data.length) {
        const length = dv.getUint16(p + 2), segments = dv.getUint16(p + 6) / 2;
        if (length < 16 || length > data.length - p || !segments || p + 16 + segments * 8 > p + length) throw new Error('字体 cmap 格式 4 损坏');
        supported = true;
        const ends = p + 14, starts = ends + 2 * segments + 2, deltas = starts + 2 * segments, ranges = deltas + 2 * segments;
        for (let j = 0; j < segments; j++) {
          const start = dv.getUint16(starts + 2 * j), end = dv.getUint16(ends + 2 * j), delta = dv.getInt16(deltas + 2 * j), range = dv.getUint16(ranges + 2 * j);
          if (end < start || (visited += end - start + 1) > 1000000) throw new Error('字体 cmap 范围异常');
          for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
            const at = ranges + 2 * j + range + 2 * (cp - start);
            if (range && at + 2 > p + length) throw new Error('字体 cmap 字形索引越界');
            const glyph = range ? (dv.getUint16(at) ? (dv.getUint16(at) + delta) & 0xffff : 0) : (cp + delta) & 0xffff;
            if (glyph) found.add(cp);
          }
        }
      }
    }
    if (!supported) throw new Error('字体缺少可核对的 Unicode cmap');
    return found;
  }

  /* 把单个 TTF 包成多字面 TTC：字形/度量等表共享，只有 name 与 OS/2 每面独立 */
  function makeTtc(ttf, faces) {
    const source = new Uint8Array(ttf);
    const base = sfntDirectory(source);
    if (base.has('fvar') || base.has('gvar')) throw new Error('请先把可变字体固化为普通字体');
    if (!Array.isArray(faces) || !faces.length || faces.length > 256) throw new Error('面名册不可用');
    const os2 = base.get('OS/2');
    if (!os2 || os2.length < 64) throw new Error('字体度量表损坏');
    const tags = [...base.keys()].sort();
    const n = faces.length, dirSize = 12 + tags.length * 16;
    let cursor = (12 + 4 * n + 12 + 3) & ~3;
    const dirOffsets = faces.map(() => { const pos = cursor; cursor = (cursor + dirSize + 3) & ~3; return pos; });
    const shared = new Map(), perFace = [];
    const place = (key, bytes) => {
      if (shared.has(key)) return shared.get(key);
      if (bytes.length > 96 * 1024 * 1024 - cursor) throw new Error('输出超过 96MB，请使用更小的字体');
      const entry = { offset: cursor, bytes, sum: checksumOfBytes(bytes) };
      cursor = (cursor + bytes.length + 3) & ~3;
      shared.set(key, entry);
      return entry;
    };
    for (let i = 0; i < n; i++) {
      const face = faces[i], faceOs2 = os2.data.slice();
      faceOs2[4] = face.w >> 8; faceOs2[5] = face.w & 255;
      faceOs2[6] = face.wd >> 8; faceOs2[7] = face.wd & 255;
      faceOs2[62] = face.sel >> 8; faceOs2[63] = face.sel & 255;
      const faceName = nameTable(face);
      const records = tags.map(tag => {
        let data = tag === 'name' ? faceName : tag === 'OS/2' ? faceOs2 : base.get(tag).data;
        if (tag === 'head') { data = data.slice(); new DataView(data.buffer).setUint32(8, 0); }
        const key = (tag === 'name' || tag === 'OS/2') ? tag + ':' + i : tag;
        return { tag, ...place(key, data) };
      });
      perFace.push(records);
    }
    if (cursor > 96 * 1024 * 1024) throw new Error('输出超过 96MB');
    const out = new Uint8Array(cursor), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x74746366); dv.setUint32(4, 0x00020000); dv.setUint32(8, n);
    dirOffsets.forEach((offset, i) => {
      dv.setUint32(12 + i * 4, offset);
      dv.setUint32(offset, 0x00010000); dv.setUint16(offset + 4, tags.length);
      const power = 1 << Math.floor(Math.log2(tags.length));
      dv.setUint16(offset + 6, power * 16); dv.setUint16(offset + 8, Math.log2(power)); dv.setUint16(offset + 10, tags.length * 16 - power * 16);
      perFace[i].forEach(({ tag, offset: at, bytes, sum }, j) => {
        const p = offset + 12 + j * 16;
        for (let k = 0; k < 4; k++) out[p + k] = tag.charCodeAt(k);
        dv.setUint32(p + 4, sum); dv.setUint32(p + 8, at); dv.setUint32(p + 12, bytes.length);
      });
    });
    for (const { offset, bytes } of shared.values()) out.set(bytes, offset);
    return out.buffer;
  }

  /* SFUI：用名册的固定字形顺序/码表/可变实例重建单文件 TTF（字形轮廓取自编辑后 TTF） */
  async function makeSfui(py, ttf, roster, onNote) {
    onNote && onNote('正在构建 SFUI 结构…');
    py.FS.writeFile('/sfui-source.ttf', new Uint8Array(ttf));
    py.globals.set('sfui_roster_json', JSON.stringify(roster));
    try {
      await py.runPythonAsync(`"""Offline SFUI structural prototype; no original sample outline/name/license is loaded."""
from __future__ import annotations
import json
from pathlib import Path
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
from fontTools.ttLib.tables._n_a_m_e import NameRecord
from fontTools.ttLib.tables._f_v_a_r import Axis, NamedInstance
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

spec = json.loads(sfui_roster_json)
order = spec['glyphOrder']
cmap = {int(cp): order[gid] for cp, gid in spec['cmap']}
def build(source: Path, output: Path) -> None:
    src = TTFont(source, lazy=False)
    srcmap = src.getBestCmap() or {}
    source_set = src.getGlyphSet()
    name_to_cp = {}
    for cp, name in cmap.items():
        if cp in srcmap and name not in name_to_cp:
            name_to_cp[name] = cp
    scale = 2048 / src['head'].unitsPerEm
    cubic = 'CFF ' in src or 'CFF2' in src
    builder = FontBuilder(2048, isTTF=True)
    builder.setupGlyphOrder(order)
    builder.setupCharacterMap(cmap)
    glyphs, metrics = {}, {}
    for name in order:
        pen = TTGlyphPen(None)
        target = TransformPen(pen, (scale, 0, 0, scale, 0, 0))
        if cubic:
            target = Cu2QuPen(target, 1.0, reverse_direction=True)
        cp = name_to_cp.get(name)
        srcname = srcmap.get(cp) if cp is not None else None
        if name == '.notdef' and '.notdef' in src.getGlyphOrder():
            srcname = '.notdef'
        if srcname:
            recording = DecomposingRecordingPen(source_set)
            source_set[srcname].draw(recording)
            recording.replay(target)
        glyph = pen.glyph()
        if glyph.numberOfContours > 0:
            glyph.recalcBounds(glyphs)
        glyphs[name] = glyph
        advance = round(src['hmtx'][srcname][0] * scale) if srcname else 1024
        metrics[name] = (advance, glyph.xMin if glyph.numberOfContours > 0 else 0)
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics(metrics)
    builder.setupHorizontalHeader(ascent=spec['hhea'][0], descent=spec['hhea'][1], lineGap=0)
    builder.setupNameTable({'familyName': 'System Font', 'styleName': 'Regular',
                            'fullName': 'System Font', 'psName': '.SFUI-Regular',
                            'uniqueFontIdentifier': '.SF UI;1.000;user supplied',
                            'version': 'Version 1.000'}, mac=False)
    universal = {1: '.SF UI', 2: 'Regular', 4: 'System Font'}
    leading = []
    for name_id, text in sorted(universal.items()):
        record = NameRecord()
        record.nameID, record.platformID, record.platEncID, record.langID = name_id, 0, 3, 0
        record.string = text.encode('utf-16-be')
        leading.append(record)
    builder.font['name'].names = leading + builder.font['name'].names
    cmap_table = builder.font['cmap']
    if not any(s.platformID == 0 and s.platEncID == 4 for s in cmap_table.tables):
        full = CmapSubtable.newSubtable(12)
        full.platformID, full.platEncID, full.language = 0, 4, 0
        full.cmap = dict(cmap)
        cmap_table.tables.insert(1, full)
    metrics_fix = {}
    if 'OS/2' in src:
        src_os2 = src['OS/2']
        for field in ('sxHeight', 'sCapHeight', 'yStrikeoutSize', 'yStrikeoutPosition',
                      'ySubscriptXSize', 'ySubscriptYSize', 'ySubscriptXOffset',
                      'ySubscriptYOffset', 'ySuperscriptXSize', 'ySuperscriptYSize',
                      'ySuperscriptXOffset', 'ySuperscriptYOffset'):
            value = getattr(src_os2, field, 0)
            if value:
                metrics_fix[field] = round(value * scale)
    builder.setupOS2(version=4, sTypoAscender=spec['hhea'][0], sTypoDescender=spec['hhea'][1],
                     usWinAscent=spec['hhea'][0], usWinDescent=-spec['hhea'][1], usWeightClass=400,
                     usWidthClass=5, achVendID='NONE', fsSelection=64, fsType=0, **metrics_fix)
    builder.setupPost(keepGlyphNames=True)
    variation = newTable('fvar')
    names = builder.font['name']
    for tag, lo, default, hi, flags, name_id in spec['axes']:
        axis = Axis()
        axis.axisTag, axis.minValue, axis.defaultValue, axis.maxValue = tag, lo, default, hi
        axis.flags, axis.axisNameID = flags, name_id
        variation.axes.append(axis)
        names.setName({'wdth': 'Width', 'opsz': 'Optical Size', 'GRAD': 'Grade', 'wght': 'Weight'}[tag], name_id, 3, 1, 0x409)
    for i, (style_id, ps_id, coords) in enumerate(spec['instances']):
        instance = NamedInstance()
        instance.subfamilyNameID, instance.postscriptNameID = style_id, ps_id
        instance.coordinates = {axis[0]: coords[j] for j, axis in enumerate(spec['axes'])}
        variation.instances.append(instance)
        names.setName('Variation ' + str(i + 1), style_id, 3, 1, 0x409)
        names.setName('SFUI-Variation' + str(i + 1), ps_id, 3, 1, 0x409)
    names.setName('.SFUI', 25, 3, 1, 0x409)
    builder.font['fvar'] = variation
    builder.font.save(output)

build(Path('/sfui-source.ttf'), Path('/sfui-output.ttf'))
`);
      return py.FS.readFile('/sfui-output.ttf').slice().buffer;
    } finally {
      for (const path of ['/sfui-source.ttf', '/sfui-output.ttf']) { try { py.FS.unlink(path); } catch (_) {} }
      py.globals.delete('sfui_roster_json');
    }
  }

  /* 锁屏 TTC：从编辑字体的 0-9 与冒号构建苹果时钟合集（多字面共享字形） */
  async function makeClockTtc(py, ttf, spec, version, onNote) {
    onNote && onNote('正在构建锁屏时钟合集…');
    py.FS.writeFile('/clock-source.ttf', new Uint8Array(ttf));
    py.globals.set('clock_roster', JSON.stringify(spec));
    try {
      await py.runPythonAsync(`
from io import BytesIO
import json
from fontTools.ttLib import TTFont, TTCollection
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
src = TTFont('/clock-source.ttf')
spec = json.loads(clock_roster)
source_map = src.getBestCmap() or {}
if any(cp not in source_map for cp in range(48, 59)):
    raise ValueError('编辑字体必须包含 0–9 和冒号，才能生成锁屏时钟')
source_set = src.getGlyphSet()
class _NoComponents:
    def __getitem__(self, name):
        raise KeyError(name)
upm = spec['upm']
scale = upm / src['head'].unitsPerEm
order = ['.notdef', 'space', 'comma', 'colon', 'zero', 'one', 'two', 'three', 'four',
         'five', 'six', 'seven', 'eight', 'nine']
cmap = {32: 'space', 44: 'comma', 58: 'colon'}
for index, name in enumerate(order[4:]):
    cmap[48 + index] = name
glyphs, metrics = {}, {}
for cp, name in sorted(cmap.items()):
    if cp not in source_map:
        glyphs[name] = TTGlyphPen(None).glyph()
        metrics[name] = (round(upm * 0.5), 0)
        continue
    source_name = source_map[cp]
    recorder = DecomposingRecordingPen(source_set)
    source_set[source_name].draw(recorder)
    pen = TTGlyphPen(None)
    recorder.replay(TransformPen(pen, (scale, 0, 0, scale, 0, 0)))
    glyph = pen.glyph()
    glyph.recalcBounds(_NoComponents())
    if (48 <= cp <= 57 or cp == 58) and glyph.numberOfContours == 0:
        raise ValueError('编辑字体的时钟数字或符号存在空白轮廓')
    glyphs[name] = glyph
    metrics[name] = (round(src['hmtx'][source_name][0] * scale), glyph.xMin)
glyphs['.notdef'] = TTGlyphPen(None).glyph()
metrics['.notdef'] = (upm, 0)
faces = []
for entry in spec['faces']:
    builder = FontBuilder(upm, isTTF=True)
    builder.setupGlyphOrder(order)
    builder.setupCharacterMap(cmap)
    builder.setupGlyf(dict(glyphs))
    builder.setupHorizontalMetrics(dict(metrics))
    builder.setupHorizontalHeader(ascent=spec['asc'], descent=spec['desc'], lineGap=spec['gap'])
    builder.setupNameTable({'familyName': entry['fam'], 'styleName': entry['sub'],
                            'uniqueFontIdentifier': entry['ps'] + ';1.000;builtin', 'fullName': entry['fam'],
                            'psName': entry['ps'], 'version': 'Version 1.000'})
    builder.setupOS2(sTypoAscender=spec['asc'], sTypoDescender=spec['desc'],
                     usWinAscent=spec['asc'], usWinDescent=-spec['desc'], usWeightClass=400, usWidthClass=5)
    builder.setupPost()
    faces.append(builder.font)
if len(faces) != len(spec['faces']): raise ValueError('锁屏名册不可用')
collection = TTCollection()
collection.fonts = faces
output = BytesIO()
collection.save(output, shareTables=True)
data = output.getvalue()
if len(data) > 32 * 1024 * 1024: raise ValueError('锁屏 TTC 输出超过 32MB')
open('/clock-output.ttc', 'wb').write(data)
`);
      return py.FS.readFile('/clock-output.ttc').slice().buffer;
    } finally {
      for (const path of ['/clock-source.ttf', '/clock-output.ttc', '/clock-reject-colour.txt']) { try { py.FS.unlink(path); } catch (_) {} }
      py.globals.delete('clock_roster');
    }
  }

  /* VF：把编辑结果按 min/400/max 三档字重各导出一份母版，再由 fontTools varLib 编译连续轴 */
  async function makeVf(py, buildMaster, range, onNote) {
    // wght 轴合法范围为 1–1000（CSS Fonts 4 / OpenType），clamp 兜底防止非法字重轴
    const lo = Math.max(1, Math.min(400, Math.round(range.min)))
    const hi = Math.min(1000, Math.max(400, Math.round(range.max)))
    range = { min: lo, max: Math.max(hi, lo + 1) }
    const weights = [...new Set([range.min, 400, range.max])].sort((a, b) => a - b);
    const paths = [];
    for (let i = 0; i < weights.length; i++) {
      onNote && onNote('正在生成母版 ' + (i + 1) + ' / ' + weights.length + '（粗细 ' + weights[i] + '）…');
      const buffer = await buildMaster(weights[i]);
      const path = '/vf-master-' + weights[i] + '.ttf';
      py.FS.writeFile(path, new Uint8Array(buffer));
      paths.push(path);
      await new Promise(r => setTimeout(r, 0));
    }
    const config = { min: range.min, max: range.max, masters: weights.map((w, i) => ({ weight: w, path: paths[i] })) };
    py.globals.set('vf_config_json', JSON.stringify(config));
    onNote && onNote('正在编译连续粗细轴…大字体可能需要几分钟，请不要关闭页面');
    try {
      await py.runPythonAsync(`
import json, re
from io import BytesIO
from fontTools.ttLib import TTFont
from fontTools.designspaceLib import DesignSpaceDocument, AxisDescriptor, SourceDescriptor, InstanceDescriptor
from fontTools import varLib
cfg = json.loads(vf_config_json)
ds = DesignSpaceDocument()
axis = AxisDescriptor(); axis.name = 'Weight'; axis.tag = 'wght'; axis.minimum = cfg['min']; axis.default = 400; axis.maximum = cfg['max']; axis.labelNames = {'en': 'Weight', 'zh-Hans': '粗细'}
ds.addAxis(axis)
def load_master(item):
    f = TTFont(item['path'], recalcBBoxes=False, recalcTimestamp=False)
    os2 = f['OS/2']
    for attr in ('sxHeight', 'sCapHeight'):
        if not hasattr(os2, attr): setattr(os2, attr, 0)
    return f
base_family = None
for item in cfg['masters']:
    w = int(item['weight']); f = load_master(item)
    if w == 400: base_family = f['name'].getBestFamilyName() or 'Variable Font'
    src = SourceDescriptor(); src.name = f'm{w}'; src.location = {'Weight': w}; src.font = f
    src.copyInfo = (w == 400); src.copyLib = (w == 400); src.copyFeatures = (w == 400)
    ds.addSource(src)
base_family = base_family or 'Variable Font'
vals = {cfg['min'], 400, cfg['max']}
vals.update(range(((cfg['min'] + 99) // 100) * 100, cfg['max'] + 1, 100))
ps_family = re.sub(r'[^A-Za-z0-9]', '', base_family) or 'VariableFont'
for w in sorted(vals):
    inst = InstanceDescriptor(); inst.familyName = base_family; inst.location = {'Weight': w}
    if w == 400: style, ps = 'Regular', 'Regular'
    elif w == cfg['min'] and w % 100: style, ps = f'最细 {w}', f'Min{w}'
    elif w == cfg['max'] and w % 100: style, ps = f'最粗 {w}', f'Max{w}'
    else: style, ps = f'字重 {w}', f'W{w}'
    inst.styleName = style; inst.postScriptFontName = f'{ps_family}-{ps}'
    ds.addInstance(inst)
vf, _, _ = varLib.build(ds, optimize=True)
name = vf['name']
for pid, eid, lid in ((3,1,0x409),(0,3,0)):
    name.setName(base_family, 16, pid, eid, lid)
    name.setName('Regular', 17, pid, eid, lid)
    name.setName(ps_family[:63], 25, pid, eid, lid)
out = BytesIO(); vf.save(out); open('/vf-output.ttf','wb').write(out.getvalue())
`);
      return py.FS.readFile('/vf-output.ttf').slice().buffer;
    } finally {
      for (const p of paths) { try { py.FS.unlink(p); } catch (_) {} }
      try { py.FS.unlink('/vf-output.ttf'); } catch (_) {}
      py.globals.delete('vf_config_json');
    }
  }

  /* VF 实例化：把导入的可变字体按指定轴值实例化为静态 TTF，用于预览与导出。
     axes 为 { '<axisTag>': value, ... }，例如 { wght: 700 }。 */
  async function instantiateVF(py, ttf, axes, onNote) {
    py.FS.writeFile('/vf-in-source.ttf', new Uint8Array(ttf));
    py.globals.set('vf_axes_json', JSON.stringify(axes));
    onNote && onNote('正在按轴向值实例化可变字体…');
    try {
      await py.runPythonAsync(`
import json
from io import BytesIO
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
f = TTFont('/vf-in-source.ttf')
axes = json.loads(vf_axes_json)
inst = instantiateVariableFont(f, axes, inplace=False, optimize=True)
# 全部轴都已固定：移除可变表，产出真正的静态 TTF。
for tag in ('fvar','gvar','avar','HVAR','VVAR','MVAR','STAT'):
    if tag in inst: del inst[tag]
out = BytesIO(); inst.save(out)
open('/vf-in-output.ttf', 'wb').write(out.getvalue())
`);
      return py.FS.readFile('/vf-in-output.ttf').slice().buffer;
    } finally {
      try { py.FS.unlink('/vf-in-source.ttf'); } catch (_) {}
      try { py.FS.unlink('/vf-in-output.ttf'); } catch (_) {}
      py.globals.delete('vf_axes_json');
    }
  }

  /* WOFF / WOFF2：用 fontTools 把编辑后的静态 TTF 压缩为 Web 字体。
     WOFF1 用 zlib（Python 内置）；WOFF2 用随包内置的 brotli。 */
  async function makeWoff(py, ttf, flavor, onNote) {
    py.FS.writeFile('/woff-source.ttf', new Uint8Array(ttf));
    py.globals.set('woff_flavor', flavor);
    onNote && onNote(flavor === 'woff2' ? '正在压缩为 WOFF2…' : '正在压缩为 WOFF…');
    try {
      await py.runPythonAsync(`
from io import BytesIO
from fontTools.ttLib import TTFont
f = TTFont('/woff-source.ttf', recalcBBoxes=False, recalcTimestamp=False)
f.flavor = woff_flavor
out = BytesIO(); f.save(out)
open('/woff-output.bin', 'wb').write(out.getvalue())
`);
      return py.FS.readFile('/woff-output.bin').slice().buffer;
    } finally {
      try { py.FS.unlink('/woff-source.ttf'); } catch (_) {}
      try { py.FS.unlink('/woff-output.bin'); } catch (_) {}
      py.globals.delete('woff_flavor');
    }
  }

  /* 只读校验：covers 检查缺字；返回缺失数量，不阻断（由 UI 决定是否提示） */
  function missingFor(ttf, format, roster) {
    const dir = sfntDirectory(new Uint8Array(ttf));
    const present = cmapCoverage(dir.get('cmap').data);
    const needed = [];
    if (format === 'sfui') {
      for (const [cp] of roster.cmap) needed.push(Number(cp));
    } else if (format === 'ttc') {
      const seen = new Set();
      for (const [lo, hi] of roster.ranges) for (let cp = lo; cp <= hi; cp++) seen.add(cp);
      needed.push(...seen);
    } else if (format === 'clockttc') {
      for (let cp = 48; cp <= 58; cp++) needed.push(cp);
    }
    return needed.filter(cp => !present.has(cp));
  }

  /* 字体健康校验：纯 JS 扫描结构，返回 {ok, errors[], warnings[], info{}}。
     previewText 非空时额外检查其中的字符是否被字体覆盖。 */
  function checkFont(ttf, previewText) {
    const issues = { errors: [], warnings: [], info: {} };
    const issue = (key, vars) => ({ key, vars: vars || undefined });
    let dir;
    try { dir = sfntDirectory(new Uint8Array(ttf)); }
    catch (e) { issues.errors.push(issue('字体结构解析失败：{detail}', { detail: String(e && e.message || e) })); return issues; }
    const dv = new DataView(ttf instanceof ArrayBuffer ? ttf : new Uint8Array(ttf).buffer);
    const has = t => dir.has(t);
    // 1) 必要表（sfntDirectory 已校验核心表，这里列出完整推荐表）
    const recommended = ['head', 'hhea', 'maxp', 'OS/2', 'hmtx', 'cmap', 'glyf', 'loca', 'name', 'post'];
    const missing = recommended.filter(t => !has(t));
    if (missing.length) issues.errors.push(issue('缺少必要表：{tables}', { tables: missing.join(', ') }));
    // 2) unitsPerEm
    if (has('head') && dir.get('head').length >= 18) {
      const upm = dv.getUint16(dir.get('head').start + 18);
      issues.info.unitsPerEm = upm;
      if (upm < 16 || upm > 16384) issues.errors.push(issue('unitsPerEm 超出合法范围（16–16384）：{upm}', { upm }));
      else if ((upm & (upm - 1)) !== 0) issues.warnings.push(issue('unitsPerEm 非 2 的幂，部分平台可能渲染异常：{upm}', { upm }));
    }
    // 3) 命名表：至少要有 family(1) 与 PostScript(6)
    if (has('name') && dir.get('name').length >= 6) {
      const d = dir.get('name').data, ndv = new DataView(d.buffer, d.byteOffset, d.byteLength);
      const count = ndv.getUint16(2);
      const ids = new Set();
      for (let i = 0; i < count && 6 + i * 12 + 12 <= d.length; i++) {
        const p = 6 + i * 12;
        ids.add(ndv.getUint16(p + 6));
      }
      issues.info.nameIds = [...ids].sort((a, b) => a - b);
      if (!ids.has(1)) issues.errors.push(issue('名称表缺少字体族名（name ID 1）'));
      if (!ids.has(6)) issues.warnings.push(issue('名称表缺少 PostScript 名（name ID 6），部分系统会回退'));
    }
    // 4) glyph 数
    if (has('maxp') && dir.get('maxp').length >= 6) {
      issues.info.glyphCount = dv.getUint16(dir.get('maxp').start + 4);
    }
    // 5) cmap 覆盖与预览文字缺字
    let present = new Set();
    if (has('cmap')) {
      try {
        present = cmapCoverage(dir.get('cmap').data);
        issues.info.cmapCount = present.size;
        if (!present.size) issues.warnings.push(issue('cmap 中没有任何可用字符映射'));
      } catch (e) { issues.errors.push(issue('cmap 解析失败：{detail}', { detail: String(e && e.message || e) })); }
    }
    if (previewText) {
      const missingChars = [...new Set(Array.from(previewText))]
        .filter(ch => ch.trim() && !present.has(ch.codePointAt(0)));
      if (missingChars.length) issues.warnings.push(issue('预览文字中缺少 {count} 个字符：{chars}', { count: missingChars.length, chars: missingChars.join('') }));
    }
    issues.ok = issues.errors.length === 0;
    return issues;
  }

  const api = {
    loadCompiler, loadRosters, sfntDirectory, makeTtc, missingFor, checkFont,

    /* 纯 JS TTC，无需 Pyodide */
    async buildTTC(ttf, onNote) {
      onNote && onNote('正在打包 TTC 合集…');
      const { main } = await loadRosters();
      return makeTtc(ttf, main.faces);
    },

    /* 其余三种需要 fontTools 运行时 */
    async buildSFUI(ttf, onNote) {
      const [{ sfui }, py] = await Promise.all([loadRosters(), loadCompiler(onNote)]);
      return makeSfui(py, ttf, sfui, onNote);
    },

    async buildClockTTC(ttf, version, onNote) {
      const [{ clock }, py] = await Promise.all([loadRosters(), loadCompiler(onNote)]);
      const spec = clock[version] || clock.clock16;
      return makeClockTtc(py, ttf, spec, version, onNote);
    },

    async buildVF(buildMaster, range, onNote) {
      const py = await loadCompiler(onNote);
      return makeVf(py, buildMaster, range, onNote);
    },

    async buildWoff(ttf, flavor, onNote) {
      const py = await loadCompiler(onNote);
      return makeWoff(py, ttf, flavor, onNote);
    },

    async buildVFInstance(ttf, axes, onNote) {
      const py = await loadCompiler(onNote);
      return instantiateVF(py, ttf, axes, onNote);
    }
  };

  global.AppleFormats = api;
})(window);
