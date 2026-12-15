// The blueprint editor: a top-down grid of 5-foot squares, one storey at a time, drawn on a 2D
// canvas. Drag to draw a room, a tower or a yard; select a room to move it, pull its edges to
// resize it, or add a part to make an L; tap a wall for a door, an arch, a window or a gate; tap
// a square for stairs. It works with a mouse and with fingers (two fingers pan and zoom), and
// never changes the bastion itself: every change is a command it hands to the page (`onCommand`),
// which applies it (or sends it to the online room) like any other.
import { roomList, cellsOf, storeyMap, enclosed, rectCells, shapeProblem, openingProblem, stairsProblem, edgeOf, roomAt, boundsOf } from '../blueprint.js';

const COL = {
  paper: '#efe6d0', grid: 'rgba(90,70,40,0.13)', grid5: 'rgba(90,70,40,0.3)', edge: '#8a7550',
  wall: '#2e251b', planned: 'rgba(255,250,235,0.75)', built: '#d8cdb6', tower: '#c9c0d6', yard: '#d7e3bd',
  ready: '#c4dcb2', building: '#f1d695', damaged: '#e7aa98', sel: '#d99a1e', ok: 'rgba(80,160,70,0.35)', bad: 'rgba(200,60,50,0.35)',
  door: '#7a4a22', window: '#3b78b5', gate: '#111', below: 'rgba(80,70,60,0.35)', text: '#2a2118',
};

export class PlanEditor {
  /**
   * `getState()`: the bastion; `onCommand(cmd)`: a plan command to apply; `onSelect(id|null)`;
   * `onHint(text, bad)`: a line for the player; `words`: { kind names, labels, messages };
   * `label(room)`: the text written in a room; `insets()`: { top, bottom } px covered by bars.
   */
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    Object.assign(this, opts);
    this.storey = 0;
    this.tool = 'select';
    this.sel = null;
    this.zoom = 28;
    this.ox = 0;
    this.oy = 0;
    this.pointers = new Map();
    this.drag = null;
    this.hover = null;
    this.ready = false;
    this.dirty = true;
    this.bind();
    const loop = () => { requestAnimationFrame(loop); if (this.dirty && !this.canvas.hidden) { this.dirty = false; this.draw(); } };
    loop();
    window.addEventListener('resize', () => { this.resize(); });
    this.resize();
  }

  get plan() { return this.getState()?.plan; }
  redraw() { this.dirty = true; }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(window.innerWidth * dpr);
    this.canvas.height = Math.round(window.innerHeight * dpr);
    this.dpr = dpr;
    this.redraw();
  }

  /** Fits the plan's rooms (or the middle of the grid) in the free part of the screen. */
  fit() {
    const plan = this.plan;
    if (!plan) return;
    const cells = roomList(plan).flatMap((r) => cellsOf(r, true));
    const b = cells.length ? boundsOf(cells) : { x0: plan.w / 2 - 6, y0: plan.h / 2 - 6, x1: plan.w / 2 + 6, y1: plan.h / 2 + 6 };
    const pad = 3;
    const { top, bottom } = this.insets ? this.insets() : { top: 0, bottom: 0 };
    const W = window.innerWidth; const Hh = Math.max(120, window.innerHeight - top - bottom);
    this.zoom = Math.max(10, Math.min(48, Math.min(W / (b.x1 - b.x0 + pad * 2), Hh / (b.y1 - b.y0 + pad * 2))));
    this.ox = W / 2 - ((b.x0 + b.x1) / 2) * this.zoom;
    this.oy = top + Hh / 2 - ((b.y0 + b.y1) / 2) * this.zoom;
    this.redraw();
  }

  setStorey(s) { this.storey = s; this.sel = null; this.onSelect?.(null); this.redraw(); }
  setTool(t) { this.tool = t; this.drag = null; this.redraw(); }
  select(id) { this.sel = id; const r = id && this.plan?.rooms[id]; if (r) this.storey = r.s; this.redraw(); }

  // ---- coordinates
  toPlan(px, py) { return { x: (px - this.ox) / this.zoom, y: (py - this.oy) / this.zoom }; }
  cellOf(px, py) { const p = this.toPlan(px, py); return { x: Math.floor(p.x), y: Math.floor(p.y), fx: p.x - Math.floor(p.x), fy: p.y - Math.floor(p.y) }; }
  /** The wall edge nearest a point inside a cell: its canonical { x, y, d }. */
  edgeNear(c) {
    const dists = [['n', c.fy], ['s', 1 - c.fy], ['w', c.fx], ['e', 1 - c.fx]].sort((a, b) => a[1] - b[1]);
    return { ...edgeOf(c.x, c.y, dists[0][0]), dist: dists[0][1] };
  }

  // ---- input
  bind() {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e, true));
    c.addEventListener('pointerleave', () => { this.hover = null; this.redraw(); });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  }

  zoomAt(px, py, k) {
    const z = Math.max(8, Math.min(90, this.zoom * k));
    const p = this.toPlan(px, py);
    this.zoom = z;
    this.ox = px - p.x * z;
    this.oy = py - p.y * z;
    this.redraw();
  }

  down(e) {
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      // Two fingers: pan and zoom, and whatever one finger started is dropped.
      const [a, b] = [...this.pointers.values()];
      this.drag = { t: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: this.zoom, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, p: this.toPlan((a.x + b.x) / 2, (a.y + b.y) / 2) };
      this.redraw();
      return;
    }
    if (this.pointers.size > 2) return;
    const touch = e.pointerType === 'touch';
    const cell = this.cellOf(e.clientX, e.clientY);
    const plan = this.plan;
    if (e.button === 1 || e.button === 2) { this.drag = { t: 'pan', x0: e.clientX, y0: e.clientY, ox: this.ox, oy: this.oy }; return; }
    const start = { x0: e.clientX, y0: e.clientY, cell, moved: false, touch };
    if (['room', 'tower', 'yard', 'add'].includes(this.tool)) { this.drag = { t: 'draw', ...start, a: cell, b: cell }; return; }
    if (this.tool === 'select') {
      const sel = this.sel && plan.rooms[this.sel];
      const handle = sel && sel.s === this.storey ? this.handleAt(sel, e.clientX, e.clientY, touch) : null;
      if (handle) { this.drag = { t: 'resize', ...start, room: sel, ...handle, rects: sel.rects.map((r) => r.slice()) }; return; }
      const r = roomAt(plan, this.storey, cell.x, cell.y);
      if (r && r.id === this.sel) { this.drag = { t: 'move', ...start, room: r, dx: 0, dy: 0 }; return; }
      this.drag = { t: 'pan', ...start, ox: this.ox, oy: this.oy, tap: true };
      return;
    }
    this.drag = { t: 'tap', ...start };
  }

  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = this.drag;
    if (!d) { const c = this.cellOf(e.clientX, e.clientY); this.hover = c; this.redraw(); return; }
    if (d.t === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.zoom = Math.max(8, Math.min(90, d.z0 * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, d.d0)));
      this.ox = mid.x - d.p.x * this.zoom;
      this.oy = mid.y - d.p.y * this.zoom;
      this.redraw();
      return;
    }
    const far = Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > (d.touch ? 8 : 4);
    if (far) d.moved = true;
    const cell = this.cellOf(e.clientX, e.clientY);
    if (d.t === 'pan') { if (d.moved) { this.ox = d.ox + e.clientX - d.x0; this.oy = d.oy + e.clientY - d.y0; this.redraw(); } return; }
    if (d.t === 'draw') { d.b = cell; this.hover = cell; this.preview(); this.redraw(); return; }
    if (d.t === 'move') { d.dx = cell.x - d.cell.x; d.dy = cell.y - d.cell.y; this.preview(); this.redraw(); return; }
    if (d.t === 'resize') {
      const p = this.toPlan(e.clientX, e.clientY);
      const r = d.rects[d.i].slice();
      const [x, y, w, h] = d.room.rects[d.i];
      let x0 = x; let y0 = y; let x1 = x + w; let y1 = y + h;
      if (d.sides.includes('w')) x0 = Math.min(x1 - 1, Math.round(p.x));
      if (d.sides.includes('e')) x1 = Math.max(x0 + 1, Math.round(p.x));
      if (d.sides.includes('n')) y0 = Math.min(y1 - 1, Math.round(p.y));
      if (d.sides.includes('s')) y1 = Math.max(y0 + 1, Math.round(p.y));
      r.splice(0, 4, x0, y0, x1 - x0, y1 - y0);
      d.rects[d.i] = r;
      this.preview();
      this.redraw();
    }
  }

  up(e, cancel = false) {
    this.pointers.delete(e.pointerId);
    const d = this.drag;
    if (!d) return;
    if (d.t === 'pinch') { if (this.pointers.size === 0) this.drag = null; return; }
    this.drag = null;
    this.redraw();
    if (cancel) return;
    const plan = this.plan;
    if (d.t === 'pan') {
      if (!d.moved && d.tap) {
        const r = roomAt(plan, this.storey, d.cell.x, d.cell.y);
        this.sel = r ? r.id : null;
        this.onSelect?.(this.sel);
      }
      return;
    }
    if (d.t === 'draw') {
      const p = this.drawn(d);
      if (!d.moved && this.tool !== 'add') {
        // A tap with a drawing tool: open what is there, or say how to draw.
        const r = roomAt(plan, this.storey, d.cell.x, d.cell.y);
        if (r) { this.sel = r.id; this.onSelect?.(r.id); } else this.onHint?.(this.words.dragToDraw);
        return;
      }
      if (p.problem) { this.onHint?.(this.problemText(p.problem), true); return; }
      this.onCommand(p.cmd);
      return;
    }
    if (d.t === 'move') {
      if (!d.moved) { this.onSelect?.(d.room.id); return; }
      const rects = d.room.rects.map(([x, y, w, h]) => [x + d.dx, y + d.dy, w, h]);
      const p = shapeProblem(plan, { id: d.room.id, s: d.room.s, kind: d.room.kind, rects });
      if (p) { this.onHint?.(this.problemText(p), true); return; }
      if (d.dx || d.dy) this.onCommand({ op: 'plan', do: 'shape', id: d.room.id, rects });
      return;
    }
    if (d.t === 'resize') {
      const p = shapeProblem(plan, { id: d.room.id, s: d.room.s, kind: d.room.kind, rects: d.rects });
      if (p) { this.onHint?.(this.problemText(p), true); return; }
      if (JSON.stringify(d.rects) !== JSON.stringify(d.room.rects)) this.onCommand({ op: 'plan', do: 'shape', id: d.room.id, rects: d.rects });
      return;
    }
    if (d.t === 'tap' && !d.moved) this.tap(d.cell);
  }

  /** What a drag with a drawing tool would make: { cmd, problem, rect }. */
  drawn(d) {
    const plan = this.plan;
    const x0 = Math.min(d.a.x, d.b.x); const y0 = Math.min(d.a.y, d.b.y);
    const rect = [x0, y0, Math.abs(d.a.x - d.b.x) + 1, Math.abs(d.a.y - d.b.y) + 1];
    if (this.tool === 'add') {
      const r = this.sel && plan.rooms[this.sel];
      if (!r) return { rect, problem: { code: 'noSel' } };
      const rects = [...r.rects, rect];
      return { rect, rects, cmd: { op: 'plan', do: 'shape', id: r.id, rects }, problem: shapeProblem(plan, { id: r.id, s: r.s, kind: r.kind, rects }) };
    }
    const kind = this.tool;
    return { rect, cmd: { op: 'plan', do: 'room', s: this.storey, kind, rects: [rect] }, problem: shapeProblem(plan, { s: this.storey, kind, rects: [rect] }) };
  }

  preview() {
    const d = this.drag;
    if (!d) return;
    if (d.t === 'draw') {
      const p = this.drawn(d);
      const n = rectCells(p.rects || [p.rect]).length;
      this.onHint?.(p.problem ? this.problemText(p.problem) : `${p.rect[2]} × ${p.rect[3]} = ${p.rect[2] * p.rect[3]} ${this.words.sq}${p.rects ? ` (${this.words.total} ${n})` : ''}`, !!p.problem);
    } else if (d.t === 'move' || d.t === 'resize') {
      const rects = d.t === 'move' ? d.room.rects.map(([x, y, w, h]) => [x + d.dx, y + d.dy, w, h]) : d.rects;
      const p = shapeProblem(this.plan, { id: d.room.id, s: d.room.s, kind: d.room.kind, rects });
      this.onHint?.(p ? this.problemText(p) : `${rectCells(rects).length} ${this.words.sq}`, !!p);
    }
  }

  problemText(p) {
    const w = this.words.problems;
    const name = p.with ? this.label(this.plan.rooms[p.with]) : '';
    return (w[p.code] || w.other).replace('{n}', p.min ?? '').replace('{room}', name);
  }

  tap(cell) {
    const plan = this.plan;
    const s = this.storey;
    const t = this.tool;
    if (['door', 'window', 'arch', 'gate'].includes(t)) {
      const e = this.edgeNear(cell);
      const cur = plan.open.find((o) => o.s === s && o.x === e.x && o.y === e.y && o.d === e.d);
      if (cur && cur.t === t) { this.onCommand({ op: 'plan', do: 'open', s, x: e.x, y: e.y, d: e.d, t: null }); return; }
      const why = openingProblem(plan, { s, x: e.x, y: e.y, d: e.d, t });
      if (why) { this.onHint?.(this.words.openings[why] || this.words.problems.other, true); return; }
      this.onCommand({ op: 'plan', do: 'open', s, x: e.x, y: e.y, d: e.d, t });
      return;
    }
    if (t === 'stairs') {
      const on = plan.stairs.some((st) => st.s === s && st.x === cell.x && st.y === cell.y);
      if (on) { this.onCommand({ op: 'plan', do: 'stairs', s, x: cell.x, y: cell.y, on: false }); return; }
      const down = plan.stairs.find((st) => st.s + 1 === s && st.x === cell.x && st.y === cell.y);
      const why = stairsProblem(plan, { s, x: cell.x, y: cell.y });
      // Where a flight comes up and none can go on up, a tap takes the flight away.
      if (why && down) { this.onCommand({ op: 'plan', do: 'stairs', s: s - 1, x: cell.x, y: cell.y, on: false }); return; }
      if (why) { this.onHint?.(this.words.stairs[why] || this.words.problems.other, true); return; }
      this.onCommand({ op: 'plan', do: 'stairs', s, x: cell.x, y: cell.y, on: true });
      return;
    }
    if (t === 'erase') {
      const e = this.edgeNear(cell);
      const o = e.dist < 0.3 && plan.open.find((q) => q.s === s && q.x === e.x && q.y === e.y && q.d === e.d);
      if (o) { this.onCommand({ op: 'plan', do: 'open', s, x: e.x, y: e.y, d: e.d, t: null }); return; }
      const st = plan.stairs.find((q) => q.s === s && q.x === cell.x && q.y === cell.y);
      if (st) { this.onCommand({ op: 'plan', do: 'stairs', s, x: cell.x, y: cell.y, on: false }); return; }
      const r = roomAt(plan, s, cell.x, cell.y);
      if (r) this.onCommand({ op: 'plan', do: 'remove', id: r.id });
    }
  }

  /** A resize handle of the selected room under the pointer: { i (its rectangle), sides }. */
  handleAt(room, px, py, touch) {
    const p = this.toPlan(px, py);
    const tol = (touch ? 22 : 10) / this.zoom;
    let best = null;
    room.rects.forEach(([x, y, w, h], i) => {
      if (p.x < x - tol || p.x > x + w + tol || p.y < y - tol || p.y > y + h + tol) return;
      const sides = [];
      if (Math.abs(p.x - x) < tol) sides.push('w');
      if (Math.abs(p.x - (x + w)) < tol) sides.push('e');
      if (Math.abs(p.y - y) < tol) sides.push('n');
      if (Math.abs(p.y - (y + h)) < tol) sides.push('s');
      if (sides.length && (!best || sides.length > best.sides.length)) best = { i, sides };
    });
    return best;
  }

  // ---- drawing
  draw() {
    const g = this.g;
    const plan = this.plan;
    const st = this.getState();
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = COL.paper;
    g.fillRect(0, 0, window.innerWidth, window.innerHeight);
    if (!plan) return;
    const z = this.zoom;
    const X = (x) => this.ox + x * z;
    const Y = (y) => this.oy + y * z;
    // The grid.
    const vx0 = Math.max(0, Math.floor(-this.ox / z)); const vx1 = Math.min(plan.w, Math.ceil((window.innerWidth - this.ox) / z));
    const vy0 = Math.max(0, Math.floor(-this.oy / z)); const vy1 = Math.min(plan.h, Math.ceil((window.innerHeight - this.oy) / z));
    g.lineWidth = 1;
    for (let x = vx0; x <= vx1; x++) { g.strokeStyle = x % 5 ? COL.grid : COL.grid5; g.beginPath(); g.moveTo(X(x) + 0.5, Y(vy0)); g.lineTo(X(x) + 0.5, Y(vy1)); g.stroke(); }
    for (let y = vy0; y <= vy1; y++) { g.strokeStyle = y % 5 ? COL.grid : COL.grid5; g.beginPath(); g.moveTo(X(vx0), Y(y) + 0.5); g.lineTo(X(vx1), Y(y) + 0.5); g.stroke(); }
    g.strokeStyle = COL.edge; g.lineWidth = 2; g.strokeRect(X(0), Y(0), plan.w * z, plan.h * z);
    const fac = new Map();
    for (const f of Object.values(st.facilities)) if (f.at[0].startsWith('r:')) fac.set(Number(f.at[0].slice(2)), f);
    // The storey below, as a guide.
    g.setLineDash([4, 4]);
    g.strokeStyle = COL.below; g.lineWidth = 1.5;
    for (const r of roomList(plan).filter((q) => q.s === this.storey - 1 && q.kind !== 'yard')) for (const [x, y, w, h] of r.rects) g.strokeRect(X(x) + 2, Y(y) + 2, w * z - 4, h * z - 4);
    g.setLineDash([]);
    const rooms = roomList(plan).filter((q) => q.s === this.storey);
    const map = storeyMap(plan, this.storey);
    const moving = this.drag && (this.drag.t === 'move' || this.drag.t === 'resize') ? this.drag : null;
    for (const r of rooms) {
      const f = fac.get(r.id);
      let fill = r.kind === 'yard' ? COL.yard : r.kind === 'tower' ? COL.tower : COL.built;
      if (f) fill = COL[f.status === 'repairing' ? 'building' : f.status] || COL.ready;
      if (!r.built && !f) fill = COL.planned;
      g.fillStyle = fill;
      for (const [x, y] of cellsOf(r, true)) g.fillRect(X(x), Y(y), z + 0.5, z + 0.5);
      if (r.kind === 'yard') { g.fillStyle = 'rgba(70,90,40,0.25)'; for (const [x, y] of cellsOf(r)) for (const [a, b] of [[0.25, 0.25], [0.75, 0.75]]) g.fillRect(X(x + a) - 1, Y(y + b) - 1, 2, 2); }
      if (r.grow) { g.fillStyle = 'rgba(240,200,90,0.45)'; const had = new Set(cellsOf(r).map(String)); for (const [x, y] of cellsOf(r, true)) if (!had.has(`${x},${y}`)) g.fillRect(X(x), Y(y), z, z); }
    }
    // Walls: every edge between a room and something else.
    const open = new Map(plan.open.filter((o) => o.s === this.storey).map((o) => [`${o.x},${o.y},${o.d}`, o]));
    for (const r of rooms) {
      const planned = !r.built && !fac.get(r.id);
      for (const [x, y] of cellsOf(r, true)) {
        for (const [dx, dy, d, ex, ey] of [[1, 0, 'e', x, y], [0, 1, 's', x, y], [-1, 0, 'e', x - 1, y], [0, -1, 's', x, y - 1]]) {
          const n = map.get(`${x + dx},${y + dy}`);
          if (n === r) continue;
          if (n && n.id < r.id) continue;
          const outer = !n;
          const o = open.get(`${ex},${ey},${d}`);
          const [ax, ay, bx, by] = d === 'e' ? [ex + 1, ey, ex + 1, ey + 1] : [ex, ey + 1, ex + 1, ey + 1];
          const lw = Math.max(2, z * (outer ? (r.kind === 'yard' ? 0.22 : 0.17) : 0.1));
          g.strokeStyle = COL.wall; g.lineWidth = lw; g.lineCap = 'square';
          g.setLineDash(planned ? [z * 0.25, z * 0.15] : []);
          const line = (p, q) => { g.beginPath(); g.moveTo(X(ax + (bx - ax) * p), Y(ay + (by - ay) * p)); g.lineTo(X(ax + (bx - ax) * q), Y(ay + (by - ay) * q)); g.stroke(); };
          if (!o) { line(0, 1); continue; }
          g.setLineDash([]);
          if (o.t === 'window') {
            line(0, 0.2); line(0.8, 1);
            g.strokeStyle = COL.window; g.lineWidth = Math.max(2, lw * 0.5);
            line(0.2, 0.8);
          } else if (o.t === 'gate') {
            line(0, 0.06); line(0.94, 1);
            g.fillStyle = COL.gate;
            for (const p of [0, 1]) g.fillRect(X(ax + (bx - ax) * p) - lw * 0.8, Y(ay + (by - ay) * p) - lw * 0.8, lw * 1.6, lw * 1.6);
            g.strokeStyle = COL.door; g.lineWidth = Math.max(1.5, lw * 0.35); g.setLineDash([3, 3]); line(0.08, 0.92); g.setLineDash([]);
          } else {
            line(0, 0.15); line(0.85, 1);
            if (o.t === 'door') {
              g.strokeStyle = COL.door; g.lineWidth = Math.max(1.5, z * 0.06);
              const px = X(ax + (bx - ax) * 0.15); const py = Y(ay + (by - ay) * 0.15);
              const hor = d === 's';
              g.beginPath(); g.moveTo(px, py); g.lineTo(px + (hor ? 0 : -0.7 * z), py + (hor ? -0.7 * z : 0)); g.stroke();
              g.lineWidth = 1; g.beginPath();
              if (hor) g.arc(px, py, 0.7 * z, -Math.PI / 2, 0); else g.arc(px, py, 0.7 * z, Math.PI / 2, Math.PI);
              g.stroke();
            }
          }
        }
      }
    }
    g.setLineDash([]);
    // Stairs.
    for (const s of plan.stairs) {
      const up = s.s === this.storey; const down = s.s + 1 === this.storey;
      if (!up && !down) continue;
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(X(s.x) + 2, Y(s.y) + 2, z - 4, z - 4);
      g.strokeStyle = COL.wall; g.lineWidth = 1;
      for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(X(s.x + 0.15), Y(s.y + i * 0.2)); g.lineTo(X(s.x + 0.85), Y(s.y + i * 0.2)); g.stroke(); }
      g.fillStyle = COL.text; g.font = `bold ${Math.max(10, z * 0.42)}px Fredoka, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(up ? '▲' : '▼', X(s.x + 0.5), Y(s.y + 0.5));
    }
    // Names.
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const r of rooms) {
      const cs = cellsOf(r);
      const b = boundsOf(cs);
      const cx = cs.reduce((a, c) => a + c[0] + 0.5, 0) / cs.length;
      const cy = cs.reduce((a, c) => a + c[1] + 0.5, 0) / cs.length;
      const [l1, l2] = this.label(r, fac.get(r.id));
      const fs = Math.max(10, Math.min(16, z * 0.42));
      const maxW = (b.x1 - b.x0) * z - 6;
      g.font = `600 ${fs}px Fredoka, sans-serif`;
      g.fillStyle = COL.text;
      if (maxW > 20) {
        g.fillText(fit(g, l1, maxW), X(cx), Y(cy) - (l2 ? fs * 0.55 : 0));
        if (l2) { g.font = `${Math.max(9, fs * 0.8)}px Fredoka, sans-serif`; g.fillStyle = '#5a4a36'; g.fillText(fit(g, l2, maxW), X(cx), Y(cy) + fs * 0.6); }
      }
    }
    // The selected room: its outline and handles.
    const sel = this.sel && plan.rooms[this.sel];
    if (sel && sel.s === this.storey) {
      const rects = moving && moving.room.id === sel.id ? (moving.t === 'move' ? sel.rects.map(([x, y, w, h]) => [x + moving.dx, y + moving.dy, w, h]) : moving.rects) : sel.rects;
      const bad = moving && shapeProblem(plan, { id: sel.id, s: sel.s, kind: sel.kind, rects });
      if (moving) { g.fillStyle = bad ? COL.bad : COL.ok; for (const [x, y] of rectCells(rects)) g.fillRect(X(x), Y(y), z, z); }
      g.strokeStyle = COL.sel; g.lineWidth = 3; g.setLineDash([]);
      for (const [x, y, w, h] of rects) g.strokeRect(X(x) - 1, Y(y) - 1, w * z + 2, h * z + 2);
      if (this.tool === 'select') {
        const hs = Math.max(8, Math.min(14, z * 0.35));
        g.fillStyle = '#fff'; g.strokeStyle = COL.sel; g.lineWidth = 2;
        for (const [x, y, w, h] of rects) {
          for (const [hx, hy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y], [x + w / 2, y + h], [x, y + h / 2], [x + w, y + h / 2]]) {
            g.beginPath(); g.rect(X(hx) - hs / 2, Y(hy) - hs / 2, hs, hs); g.fill(); g.stroke();
          }
        }
      }
    }
    // What is being drawn.
    if (this.drag?.t === 'draw') {
      const p = this.drawn(this.drag);
      g.fillStyle = p.problem ? COL.bad : COL.ok;
      const [x, y, w, h] = p.rect;
      g.fillRect(X(x), Y(y), w * z, h * z);
      g.strokeStyle = p.problem ? '#b0302a' : '#2f7a2a'; g.lineWidth = 2; g.strokeRect(X(x), Y(y), w * z, h * z);
      g.font = `bold ${Math.max(11, z * 0.45)}px Fredoka, sans-serif`; g.fillStyle = COL.text;
      g.fillText(`${w}×${h}`, X(x + w / 2), Y(y + h / 2));
    }
    // Where a tap would land.
    if (this.hover && !this.drag) {
      const c = this.hover;
      if (['door', 'window', 'arch', 'gate', 'erase'].includes(this.tool)) {
        const e = this.edgeNear(c);
        const [ax, ay, bx, by] = e.d === 'e' ? [e.x + 1, e.y, e.x + 1, e.y + 1] : [e.x, e.y + 1, e.x + 1, e.y + 1];
        g.strokeStyle = 'rgba(217,154,30,0.9)'; g.lineWidth = Math.max(4, z * 0.22); g.lineCap = 'round';
        g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(bx), Y(by)); g.stroke();
      } else if (this.tool !== 'select') {
        g.strokeStyle = 'rgba(217,154,30,0.9)'; g.lineWidth = 2; g.strokeRect(X(c.x) + 1, Y(c.y) + 1, z - 2, z - 2);
      }
    }
    // A scale: four squares, 20 feet.
    const sx = 14; const sy = window.innerHeight - (this.insets ? this.insets().bottom : 0) - 18;
    g.strokeStyle = COL.text; g.lineWidth = 2;
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + 4 * z, sy); g.stroke();
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(sx + i * z, sy - 4); g.lineTo(sx + i * z, sy + 4); g.stroke(); }
    g.font = '12px Fredoka, sans-serif'; g.fillStyle = COL.text; g.textAlign = 'left';
    g.fillText(this.words.scale, sx + 4 * z + 6, sy);
  }
}

function fit(g, text, w) {
  if (g.measureText(text).width <= w) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > w) t = t.slice(0, -1);
  return `${t}…`;
}

export { enclosed };
