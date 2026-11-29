// Pointer Response Recovery — calibration + response surface.
// Pure logic (no engine internals); used by orchestrator, testable from Node.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SuidPointer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STATUS = Object.freeze({
    Pending: 'Calibration Pending',
    Calibrating: 'Calibrating',
    Verified: 'Calibration Verified',
    Ambiguous: 'Calibration Ambiguous',
    Failed: 'Calibration Failed',
    Unsupported: 'Calibration Unsupported'
  });

  const clamp01 = v => Math.max(0, Math.min(1, v));
  const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
  const range = a => a.length ? Math.max(...a) - Math.min(...a) : 0;

  function pickCanvas(ev) {
    const list = Array.isArray(ev.canvases) ? ev.canvases : [];
    const inside = list.filter(c => ev.clientX >= c.x && ev.clientX <= c.x + c.w &&
                                   ev.clientY >= c.y && ev.clientY <= c.y + c.h);
    const pool = inside.length ? inside : list;
    if (!pool.length) return null;
    return pool.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
  }

  function numericValues(entry) {
    return (entry.a || []).slice(1).map(v => typeof v === 'number' ? v : null);
  }

  // Build samples: each numeric uniform value is paired with the most recent
  // pointer position (within 2 s). Name/program come from the enriched dump.
  function buildSamples(recording) {
    const pointers = (recording.pointers || []).filter(p => p.type === 'pointermove' && p.t);
    const samples = [];
    for (const e of (recording.log || [])) {
      if (!e || !e.m || e.m.indexOf('uniform') !== 0 || !e.uName) continue;
      if (!e.a || !e.a[0] || !e.a[0].__obj) continue;
      const values = numericValues(e);
      const pointer = pointers.filter(p => p.t <= e.t).sort((a, b) => b.t - a.t)[0];
      if (!pointer || e.t - pointer.t > 2000) continue;
      const canvas = pickCanvas(pointer);
      if (!canvas || !canvas.w || !canvas.h) continue;
      const fx = clamp01((pointer.clientX - canvas.x) / canvas.w);
      const fy = clamp01((pointer.clientY - canvas.y) / canvas.h);
      values.forEach((v, comp) => {
        if (typeof v !== 'number') return;
        samples.push({ key: e.uName + '@' + e.program, name: e.uName, program: e.program,
          loc: e.a[0].__obj, method: e.m, comp, v, fx, fy, t: e.t });
      });
    }
    return samples;
  }

  function pointsFor(samples, axis) {
    const buckets = new Map();
    samples.forEach(s => {
      const key = Math.round(s[axis] * 20) / 20; // 0.05 buckets
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(s.v);
    });
    return Array.from(buckets.entries()).sort((a, b) => a[0] - b[0])
      .map(([x, vals]) => [x, mean(vals)]);
  }

  function predict(points, x) {
    if (!points || !points.length) return null;
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      if (x <= points[i][0]) {
        const a = points[i - 1], b = points[i];
        const t = (x - a[0]) / (b[0] - a[0] || 1);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return points[points.length - 1][1]; // clamp at boundary
  }

  function looError(points) {
    if (!points || points.length < 3) return Infinity;
    let errs = [];
    for (let i = 0; i < points.length; i++) {
      const train = points.filter((_, j) => j !== i);
      const pred = predict(train, points[i][0]);
      if (pred !== null) errs.push(Math.abs(pred - points[i][1]));
    }
    return errs.length ? mean(errs) : Infinity;
  }

  function timeModelError(samples) {
    const sorted = samples.slice().sort((a, b) => a.t - b.t);
    if (sorted.length < 3) return Infinity;
    const t0 = sorted[0].t, span = sorted[sorted.length - 1].t - t0 || 1;
    let errs = [];
    for (let i = 0; i < sorted.length; i++) {
      const train = sorted.filter((_, j) => j !== i);
      const a = train[0], b = train[train.length - 1];
      const pred = a.v + (b.v - a.v) * ((sorted[i].t - a.t) / ((b.t - a.t) || span));
      errs.push(Math.abs(pred - sorted[i].v));
    }
    return mean(errs);
  }

  function calibrate(recording, options) {
    const opts = options || {};
    const samples = buildSamples(recording);
    const keys = Array.from(new Set(samples.map(s => s.key)));
    const overrides = [];
    let best = STATUS.Unsupported;

    for (const key of keys) {
      const group = samples.filter(s => s.key === key);
      const comps = Array.from(new Set(group.map(s => s.comp)));
      for (const comp of comps) {
        const rows = group.filter(s => s.comp === comp);
        if (rows.length < 4) continue;
        const xPts = pointsFor(rows, 'fx');
        const yPts = pointsFor(rows, 'fy');
        const xRange = range(rows.map(r => r.fx));
        const yRange = range(rows.map(r => r.fy));
        const vRange = range(rows.map(r => r.v));
        const noise = Math.max(1e-4, vRange * 0.02);
        const timeErr = timeModelError(rows);
        const axes = [];
        if (xPts.length >= 3 && xRange >= 0.3 && vRange > 3 * noise &&
            looError(xPts) < 0.2 * vRange && looError(xPts) < timeErr) {
          axes.push({ points: xPts, heldOutError: +looError(xPts).toFixed(5) });
        }
        if (yPts.length >= 3 && yRange >= 0.3 && vRange > 3 * noise &&
            looError(yPts) < 0.2 * vRange && looError(yPts) < timeErr) {
          axes.push({ points: yPts, heldOutError: +looError(yPts).toFixed(5) });
        }
        if (!axes.length) continue;
        const err = Math.max(...axes.map(a => a.heldOutError));
        const status = err <= 0.2 * vRange ? STATUS.Verified : STATUS.Ambiguous;
        if (status === STATUS.Verified) best = STATUS.Verified;
        else if (best !== STATUS.Verified) best = STATUS.Ambiguous;
        overrides.push({ program: group[0].program, loc: group[0].loc,
          method: group[0].method, name: group[0].name, comp,
          axes, status, samples: rows.length, valueRange: +vRange.toFixed(5),
          timeModelError: +timeErr.toFixed(5) });
      }
    }
    if (!overrides.length) best = samples.length < 4 ? STATUS.Unsupported : STATUS.Failed;
    return { status: best, sampleCount: samples.length, overrides,
      note: opts.note || '' };
  }

  function toDispatcherModel(calibration) {
    if (!calibration || calibration.status !== STATUS.Verified) return null;
    const byLoc = new Map();
    for (const o of calibration.overrides) {
      if (!byLoc.has(o.loc)) byLoc.set(o.loc, {
        loc: o.loc, program: o.program, method: o.method, name: o.name,
        components: [], evidence: { sampleCount: o.samples, heldOutError: o.axes.map(a => a.heldOutError) }
      });
      byLoc.get(o.loc).components[o.comp] = { points: o.axes[0] && o.axes[0].points || [] };
    }
    return Array.from(byLoc.values());
  }

  return { STATUS, calibrate, toDispatcherModel, pointsFor, predict };
});
