/* MP3 A — MODO DJ · composición v2.
   No toca el motor de audio: reubica los canvases de onda que dj.js ya dibuja
   (zoom de cada deck arriba, overview de cada deck en la barra dual) y agrega
   el panel de estado, el radar y los títulos de cola/biblioteca.
   Se activa solo en escritorio (>900 px) y se revierte solo al achicar la ventana. */
(() => {
    'use strict';
    const MQ = window.matchMedia('(min-width: 901px)');
    const $ = id => document.getElementById(id);
    const mk = (cls, html) => { const d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; };
    let S = null, bpmNum = 120, tickTimer = 0;
    const last = { a: '', b: '' };

    function build(root) {
        const main = root.querySelector('.djx-main'), studio = main && main.querySelector('.djx-studio');
        const oA = $('djx-ov-a'), oB = $('djx-ov-b'), zA = $('djx-zoom-a'), zB = $('djx-zoom-b');
        if (!studio || !oA || !oB || !zA || !zB) return null;
        const orig = [oA, zA, oB, zB].map(node => ({ node, parent: node.parentNode, next: node.nextSibling }));

        const top = mk('djx-v2-top');
        const status = mk('djx-v2-panel djx-v2-status', `<span class="djx-v2-tag">ESTADO // SISTEMA</span><dl>
            <dt>LINK</dt><dd id="v2-st">STANDBY</dd><dt>RELOJ</dt><dd id="v2-clk">--:-- / --:--</dd>
            <dt>BPM</dt><dd id="v2-bpm">---</dd><dt>XFADE</dt><dd id="v2-xf">A 50% · B 50%</dd></dl>`);
        const waveA = mk('djx-v2-panel djx-v2-wave', '<span class="djx-v2-tag">DECK A</span>');
        const waveB = mk('djx-v2-panel djx-v2-wave', '<span class="djx-v2-tag">DECK B</span>');
        const radar = mk('djx-v2-panel djx-v2-radar', '<span class="djx-v2-tag">RADAR</span><canvas id="djx-v2-rad" aria-hidden="true"></canvas>');
        top.append(status, waveA, radar, waveB);
        const dual = mk('djx-v2-panel djx-v2-dual');
        main.insertBefore(top, studio);
        studio.after(dual);

        const qp = $('djx-qpane'), lp = $('djx-libpane');
        if (qp) qp.prepend(mk('djx-v2-head', '<span>COLA // PLAYLIST ACTIVA</span>'));
        if (lp) lp.prepend(mk('djx-v2-head', '<span>BIBLIOTECA // REPOSITORIO</span>'));

        return { top, waveA, waveB, dual, orig, zA, zB, oA, oB, rad: $('djx-v2-rad') };
    }

    function place(on) {
        if (on) { S.waveA.append(S.zA); S.waveB.append(S.zB); S.dual.append(S.oA, S.oB); return; }
        for (let i = S.orig.length - 1; i >= 0; i--) { const o = S.orig[i]; o.parent.insertBefore(o.node, o.next); }
    }

    function apply(on) {
        const root = $('dj-mode');
        if (!root) return;
        if (on) {
            if (!S) { S = build(root); if (!S) return; }
            place(true); root.classList.add('v2'); startTick();
        } else if (S) {
            place(false); root.classList.remove('v2'); clearInterval(tickTimer);
        }
        window.dispatchEvent(new Event('resize'));   // dj.js reajusta sus canvases
    }

    function startTick() {
        clearInterval(tickTimer);
        tickTimer = setInterval(() => {
            const root = $('dj-mode');
            if (!S || !root || !root.classList.contains('is-open')) return;
            const g = id => { const n = $(id); return n ? n.textContent.trim() : ''; };
            const play = {};
            ['a', 'b'].forEach(s => { const t = g('djx-time-' + s); play[s] = t !== last[s]; last[s] = t; });
            const lead = play.a ? 'a' : play.b ? 'b' : 'a';
            $('v2-st').textContent = play.a || play.b ? 'LINK ACTIVO // EN VIVO' : 'STANDBY';
            $('v2-clk').textContent = `${g('djx-time-' + lead)} / ${g('djx-rem-' + lead)}`;
            $('v2-bpm').textContent = g('djx-bpm-' + lead) || '---';
            bpmNum = parseFloat(g('djx-bpm-' + lead)) || 120;
            const x = $('djx-x');
            if (x) $('v2-xf').textContent = `A ${Math.round((1 - x.value) * 100)}% · B ${Math.round(x.value * 100)}%`;
        }, 250);
    }

    function radar(now) {
        requestAnimationFrame(radar);
        const root = $('dj-mode');
        if (!S || !MQ.matches || !root || !root.classList.contains('is-open') || document.hidden) return;
        const cv = S.rad, w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
        const cs = getComputedStyle(cv);
        const col = (cs.getPropertyValue('--k-a') || cs.getPropertyValue('--accent')).trim() || '#3b82f6';
        const cx = w / 2, cy = h / 2, R = Math.max(10, Math.min(w, h) / 2 - 8);
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
        for (let i = 1; i <= 3; i++) { g.globalAlpha = .18 + .1 * i; g.beginPath(); g.arc(cx, cy, R * i / 3, 0, 6.2832); g.stroke(); }
        g.globalAlpha = .2; g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
        const a = (now / 1000) * (bpmNum / 60) * 6.2832 / 8;         // una vuelta cada 8 beats
        g.globalAlpha = .26; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a - .75, a); g.closePath(); g.fill();
        g.globalAlpha = .95; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
        g.globalAlpha = 1;
    }

    function init() {
        const root = $('dj-mode');
        if (!root) return false;
        if (!root.querySelector('.djx-main')) return false;
        apply(MQ.matches);
        MQ.addEventListener('change', e => apply(e.matches));
        requestAnimationFrame(radar);
        return true;
    }

    if (!init()) {
        const obs = new MutationObserver(() => { if (init()) obs.disconnect(); });
        obs.observe(document.documentElement, { childList: true, subtree: true });
    }
})();
