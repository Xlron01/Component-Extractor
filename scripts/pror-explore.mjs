// Explore https://pro.reactbits.dev: enumerate candidate components for the CRR
// matrix (headings, canvases, WebGL contexts, interactive elements).
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/crr-2026-12/pro-explore');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const page = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: page.context, url: (function () {
    const arg = process.argv.find(a => a.startsWith('--url='));
    if (arg) return arg.slice(6);
    return process.argv.includes('--bg') ? 'https://pro.reactbits.dev/docs/components?category=Backgrounds' : 'https://pro.reactbits.dev';
  })(), wait: 'complete' });
await sleep(10000);

const info = await evaluate(bidi, page.context, `
  (function () {
    var out = { title: document.title, url: location.href, links: [],
                headings: [], canvases: [], interactive: [], sections: [] };
    Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (a) {
      var h = a.getAttribute('href');
      if (h && (h.indexOf('animation') !== -1 || h.indexOf('background') !== -1 || h.indexOf('component') !== -1)) {
        out.links.push(h + ' :: ' + a.textContent.trim().slice(0, 40));
      }
    });
    out.links = out.links.slice(0, 25);
    Array.prototype.forEach.call(document.querySelectorAll('h1,h2,h3'), function (h) {
      if (h.textContent.trim()) out.headings.push(h.tagName + ': ' + h.textContent.trim().slice(0, 60));
    });
    Array.prototype.forEach.call(document.querySelectorAll('canvas'), function (c, i) {
      var g = null;
      try { g = c.getContext('webgl2'); } catch (e) {}
      if (!g) { try { g = c.getContext('webgl'); } catch (e) {} }
      if (!g) { try { g = c.getContext('2d'); } catch (e) {} }
      var r = c.getBoundingClientRect();
      var path = [];
      var el = c;
      while (el && el !== document.body && path.length < 5) {
        path.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''));
        el = el.parentElement;
      }
      out.canvases.push({ i: i, size: Math.round(r.width) + 'x' + Math.round(r.height),
        ctx: g ? g.constructor.name : 'none-yet', path: path,
        inView: r.top < window.innerHeight && r.bottom > 0 });
    });
    Array.prototype.forEach.call(document.querySelectorAll('button,a[role=button],[data-interactive]'), function (b) {
      if (b.textContent.trim()) out.interactive.push(b.tagName + ':' + b.textContent.trim().slice(0, 40));
    });
    Array.prototype.slice.call(document.querySelectorAll('section,main > div'), 0, 12).forEach(function (s, i) {
      var r = s.getBoundingClientRect();
      out.sections.push(i + ':' + (s.className || s.tagName).toString().slice(0, 40) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    out.cards = (function () {
      var out = [];
      Array.prototype.slice.call(document.querySelectorAll('h3'), 0, 5).forEach(function (h) {
        var card = h.closest('a') || h.closest('[class*="group"]') || h.parentElement;
        while (card && card !== document.body && card.getBoundingClientRect().height < 60) card = card.parentElement;
        if (!card || card === document.body) return;
        var r = card.getBoundingClientRect();
        out.push({ heading: h.textContent.trim().slice(0, 30),
          selector: card.tagName.toLowerCase() + (card.id ? '#' + card.id : '') +
            (typeof card.className === 'string' && card.className.trim() ? '.' + card.className.trim().split(/\s+/).slice(0, 4).join('.') : ''),
          size: Math.round(r.width) + 'x' + Math.round(r.height),
          hasCanvas: !!card.querySelector('canvas'),
          clickable: (function () { var hit = document.elementFromPoint(Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 4)); return !!hit && (hit === card || card.contains(hit)); })() });
      });
      return out;
    })();
    out.firstCardHref = (function () {
      var a = document.querySelector('a.group') || document.querySelector('a[href*="/docs/components/"]');
      return a ? a.getAttribute('href') : null;
    })();
    out.demo = (function () {
      var out = [];
      Array.prototype.slice.call(document.querySelectorAll('section, div[class*="rounded"], main *'), 0, 400).forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.width < 200 || r.height < 80 || r.width > 1400) return;
        var has = { canvas: !!el.querySelector('canvas'), svg: !!el.querySelector('svg'),
                    img: !!el.querySelector('img'), video: !!el.querySelector('video'),
                    text: (el.textContent || '').trim().length > 0 };
        if (has.canvas || has.svg || has.video || (has.img && has.text)) {
          out.push({ cls: (el.className || el.tagName).toString().slice(0, 70),
            tag: el.tagName.toLowerCase(),
            size: Math.round(r.width) + 'x' + Math.round(r.height),
            depth: (function () { var d = 0, n = el; while (n.parentElement) { d++; n = n.parentElement; } return d; })(),
            has: Object.keys(has).filter(function (k) { return has[k]; }) });
        }
      });
      return out.slice(0, 8);
    })();
    out.target = (function () {
      var el = document.querySelector('h1');
      // find the largest exactly-clickable descendant for a precise test target
      var candidates = [];
      Array.prototype.forEach.call(el.querySelectorAll('*'), function (n) {
        var r = n.getBoundingClientRect();
        if (r.width < 100 || r.height < 80) return;
        var exact = null;
        for (var gy = 0.2; gy <= 0.8 && !exact; gy += 0.1) {
          for (var gx = 0.2; gx <= 0.8 && !exact; gx += 0.1) {
            var x = Math.round(r.x + r.width * gx), y = Math.round(r.y + r.height * gy);
            if (x < 1 || y < 1 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
            var hit = document.elementFromPoint(x, y);
            var path = (hit && hit.composedPath && hit.composedPath()) || (hit ? [hit] : []);
            if (path[0] === n) exact = { x: x, y: y };
          }
        }
        if (exact) candidates.push({ cls: (n.className || n.tagName).toString().slice(0, 60),
          tag: n.tagName.toLowerCase(), size: Math.round(r.width) + 'x' + Math.round(r.height),
          svgs: n.querySelectorAll('svg').length, canvases: n.querySelectorAll('canvas').length,
          point: exact });
      });
      candidates.sort(function (a, b) { return (b.size.split('x')[0] * b.size.split('x')[1]) - (a.size.split('x')[0] * a.size.split('x')[1]); });
      out.clickableDescendants = candidates.slice(0, 6);
      if (!el) return { found: false };
      var r = el.getBoundingClientRect();
      el.scrollIntoView({ block: 'center' });
      r = el.getBoundingClientRect();
      var exact = null;
      for (var gy = 0.1; gy <= 0.95 && !exact; gy += 0.08) {
        for (var gx = 0.05; gx <= 0.95 && !exact; gx += 0.08) {
          var x = Math.round(r.x + r.width * gx), y = Math.round(r.y + r.height * gy);
          if (x < 1 || y < 1 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
          var hit = document.elementFromPoint(x, y);
          var path = (hit && hit.composedPath && hit.composedPath()) || (hit ? [hit] : []);
          if (path[0] === el) exact = { x: x, y: y };
        }
      }
      var cs = getComputedStyle(el);
      return { found: true, size: Math.round(r.width) + 'x' + Math.round(r.height),
        cls: (el.className || '').toString().slice(0, 60),
        parentSel: (function () { var p = el.parentElement; return p ? (p.tagName.toLowerCase() + (typeof p.className === 'string' && p.className.trim() ? '.' + p.className.trim().split(/\s+/).slice(0, 3).join('.') : '')) : null; })(),
        svgs: el.querySelectorAll('svg').length, canvases: el.querySelectorAll('canvas').length,
        imgs: el.querySelectorAll('img').length, videos: el.querySelectorAll('video').length,
        animationName: cs.animationName, exactClick: !!exact, point: exact,
        childText: (el.textContent || '').trim().slice(0, 60) };
    })();
    out.docHeight = document.documentElement.scrollHeight;
// clickability: for each canvas, find a point where it is the exact target
out.clickable = (function () {
  var out = [];
  Array.prototype.forEach.call(document.querySelectorAll('canvas'), function (c, i) {
    var r = c.getBoundingClientRect();
    c.scrollIntoView({ block: 'center' });
    r = c.getBoundingClientRect();
    var found = null;
    for (var gy = 0.2; gy <= 0.8 && !found; gy += 0.1) {
      for (var gx = 0.1; gx <= 0.9 && !found; gx += 0.1) {
        var x = Math.round(r.x + r.width * gx), y = Math.round(r.y + r.height * gy);
        if (x < 1 || y < 1 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
        var hit = document.elementFromPoint(x, y);
        if (hit === c) found = { x: x, y: y };
      }
    }
    out.push({ i: i, size: Math.round(r.width) + 'x' + Math.round(r.height),
               clickable: !!found, point: found });
  });
  return out;
})();

    return out;
  })()`);
console.log(JSON.stringify(info).replace(/[\u0000-\u001f]/g, " "));
await killFirefox(bidi);
process.exit(0);