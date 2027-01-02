/* ==========================================================================
   MP3 A — CONSOLA DJ VIVA del reproductor normal / celular
   Dibuja una consola (jog con espectro circular, vúmetros LED, ondas y 6 perillas)
   que reacciona a la música de verdad y que SÍ funciona:
     GAIN = volumen · LOW / MID / HIGH = ecualizador de 3 bandas · FILTER = pasa-bajos / pasa-altos
     SPEED = velocidad de reproducción · JOG = arrastra para adelantar o atrasar, toca el centro para play/pausa
   No toca el código de la página: lee sus variables (audioCtx, analyser, customAudioEl...) y usa sus funciones.
   ========================================================================== */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const PREF_KEY = 'mp3a_deck_strip';
    const SKINS = {
        default:   { title: 'DECK 1 // AUDIO BUFFER // STUDIO MIXER',   labels: ['GAIN', 'LOW', 'MID', 'HIGH', 'FILTER', 'SPEED'] },
        retro:     { title: 'CHIPTUNE SYNTH // 8-BIT DECK',             labels: ['VOL', 'BASS', 'MID', 'TREBLE', 'FILTER', 'SPEED'] },
        futbool:   { title: 'ESTADIO // MEZCLADOR DE LA HINCHADA',      labels: ['VOL', 'GRAVES', 'MEDIOS', 'AGUDOS', 'FILTRO', 'RITMO'] },
        hacker:    { title: 'DECK 1 // AUDIO BUFFER // FX MATRIX',      labels: ['GAIN', 'LOW', 'MID', 'HIGH', 'FILTER', 'SPEED'] },
        synthwave: { title: 'DECK 1 // AUDIO BUFFER // SYNTHWAVE MIXER', labels: ['GAIN', 'LOW', 'MID', 'HIGH', 'FILTER', 'SPEED'] },
        comic:     { title: '¡POW! // MEZCLADOR POP',                   labels: ['VOL', 'BAJOS', 'MEDIOS', 'AGUDOS', 'FILTRO', 'VELOZ'] }
    };
    const LEDS = 12;
    const st = { skin: 'default', saved: {}, eq: null, raf: 0, visible: true, angle: 0, peakL: 0, peakR: 0, drag: null, lastTime: 0, colors: null, knobs: {} };

    const readPrefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch (_) { return {}; } };
    const writePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(st.saved)); } catch (_) { /* sin almacenamiento */ } };
    // variables de la página (declaradas con let/const en su script): se leen sin eval
    const G = {
        audioCtx: () => (typeof audioCtx !== 'undefined' ? audioCtx : undefined),
        analyser: () => (typeof analyser !== 'undefined' ? analyser : undefined),
        customAudioEl: () => (typeof customAudioEl !== 'undefined' ? customAudioEl : undefined),
        isPlaying: () => (typeof isPlaying !== 'undefined' ? isPlaying : undefined),
        playbackRate: () => (typeof playbackRate !== 'undefined' ? playbackRate : undefined)
    };
    const g = name => G[name]();

    /* ----------------------------------------------------------- perillas */
    const KNOBS = [
        { id: 'gain',   side: 'l', min: 0,   max: 1,   def: 0.8, fmt: v => Math.round(v * 100) + '%' },
        { id: 'low',    side: 'l', min: -12, max: 12,  def: 0,   fmt: v => (v > 0 ? '+' : '') + v.toFixed(0) + 'dB', eq: 'low' },
        { id: 'mid',    side: 'l', min: -12, max: 12,  def: 0,   fmt: v => (v > 0 ? '+' : '') + v.toFixed(0) + 'dB', eq: 'mid' },
        { id: 'high',   side: 'r', min: -12, max: 12,  def: 0,   fmt: v => (v > 0 ? '+' : '') + v.toFixed(0) + 'dB', eq: 'high' },
        { id: 'filter', side: 'r', min: -1,  max: 1,   def: 0,   fmt: v => (Math.abs(v) < 0.03 ? 'OFF' : (v < 0 ? 'LP ' : 'HP ') + Math.round(Math.abs(v) * 100)), eq: 'filter' },
        { id: 'speed',  side: 'r', min: 0.5, max: 1.5, def: 1,   fmt: v => v.toFixed(2) + 'x' }
    ];

    function getVal(k) {
        if (k.id === 'gain') { const s = $('volume-slider'); return s ? +s.value : k.def; }
        if (k.id === 'speed') { const r = g('playbackRate'); return typeof r === 'number' ? r : k.def; }
        return typeof st.saved[k.id] === 'number' ? st.saved[k.id] : k.def;
    }
    function setVal(k, v, persist = true) {
        v = clamp(v, k.min, k.max);
        if (k.id === 'gain') { const s = $('volume-slider'); if (s) { s.value = v; s.dispatchEvent(new Event('input')); } }
        else if (k.id === 'speed') { if (typeof changePlaybackRate === 'function') changePlaybackRate(v.toFixed(2)); }
        else { st.saved[k.id] = v; if (persist) writePrefs(); applyEq(); }
        paintKnob(k);
    }
    function paintKnob(k) {
        const el = st.knobs[k.id];
        if (!el) return;
        const v = getVal(k), n = (v - k.min) / (k.max - k.min);
        el.style.setProperty('--ang', (-135 + n * 270).toFixed(1) + 'deg');
        el.setAttribute('aria-valuenow', v.toFixed(2));
        el.setAttribute('aria-valuetext', k.fmt(v));
        el.dataset.on = (k.id === 'gain' || k.id === 'speed' ? Math.abs(v - k.def) > 0.02 : Math.abs(v) > 0.02) ? '1' : '0';
    }
    function flashLabel(k) {
        const el = st.knobs[k.id], lab = el && el.querySelector('.ds-klabel');
        if (!lab) return;
        lab.textContent = k.fmt(getVal(k));
        clearTimeout(lab._t);
        lab._t = setTimeout(() => { lab.textContent = labelFor(k); }, 900);
    }
    const labelFor = k => (SKINS[st.skin] || SKINS.default).labels[KNOBS.indexOf(k)];

    function buildKnob(k) {
        const el = document.createElement('div');
        el.className = 'ds-knob'; el.dataset.k = k.id; el.tabIndex = 0; el.setAttribute('role', 'slider');
        el.setAttribute('aria-label', labelFor(k)); el.setAttribute('aria-valuemin', k.min); el.setAttribute('aria-valuemax', k.max);
        el.innerHTML = '<div class="ds-dial"><i class="ds-ind"></i></div><span class="ds-klabel"></span>';
        st.knobs[k.id] = el;
        const step = (k.max - k.min) / 24;
        let drag = null;
        el.addEventListener('pointerdown', e => {
            drag = { y: e.clientY, x: e.clientX, v: getVal(k) };
            el.setPointerCapture && el.setPointerCapture(e.pointerId);
            el.classList.add('active'); e.preventDefault();
        });
        el.addEventListener('pointermove', e => {
            if (!drag) return;
            const d = (drag.y - e.clientY) + (e.clientX - drag.x) * 0.5;
            setVal(k, drag.v + d / 140 * (k.max - k.min)); flashLabel(k);
        });
        const end = () => { drag = null; el.classList.remove('active'); };
        el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
        el.addEventListener('dblclick', () => { setVal(k, k.def); flashLabel(k); });
        el.addEventListener('keydown', e => {
            const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
            if (dir) { setVal(k, getVal(k) + dir * step); flashLabel(k); e.preventDefault(); e.stopPropagation(); }
            else if (e.key === 'Home') { setVal(k, k.min); flashLabel(k); e.preventDefault(); }
            else if (e.key === 'End') { setVal(k, k.max); flashLabel(k); e.preventDefault(); }
            else if (e.key === '0') { setVal(k, k.def); flashLabel(k); e.preventDefault(); }
        });
        return el;
    }

    /* --------------------------------------------------------- ecualizador */
    function ensureEq() {
        if (st.eq) return true;
        const ctx = g('audioCtx'), an = g('analyser');
        if (!ctx || !an || typeof ctx.createBiquadFilter !== 'function') return false;
        try {
            const mk = (type, f) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; return n; };
            const low = mk('lowshelf', 200), mid = mk('peaking', 1000), high = mk('highshelf', 4000), filt = mk('lowpass', 22000);
            mid.Q.value = 0.8;
            an.disconnect();
            an.connect(low); low.connect(mid); mid.connect(high); high.connect(filt); filt.connect(ctx.destination);
            st.eq = { ctx, low, mid, high, filt };
            applyEq();
            return true;
        } catch (e) { console.warn('Ecualizador no disponible:', e); return false; }
    }
    function applyEq() {
        if (!st.eq) return;
        const { ctx, low, mid, high, filt } = st.eq, t = ctx.currentTime, set = (p, v) => { try { p.setTargetAtTime(v, t, 0.02); } catch (_) { p.value = v; } };
        set(low.gain, st.saved.low || 0); set(mid.gain, st.saved.mid || 0); set(high.gain, st.saved.high || 0);
        const f = st.saved.filter || 0;
        if (f < -0.03) { filt.type = 'lowpass'; set(filt.frequency, 22000 * Math.pow(0.012, -f)); }
        else if (f > 0.03) { filt.type = 'highpass'; set(filt.frequency, 20 * Math.pow(150, f)); }
        else { filt.type = 'lowpass'; set(filt.frequency, 22000); }
    }

    /* -------------------------------------------------------------- dibujo */
    const hex = (c, fb) => {
        let m = String(c || '').trim().replace('#', '');
        if (m.length === 3) m = m.split('').map(x => x + x).join('');
        if (!/^[0-9a-f]{6}$/i.test(m)) return fb;
        const n = parseInt(m, 16); return [n >> 16, (n >> 8) & 255, n & 255];
    };
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    function readColors() {
        const cs = getComputedStyle($('deck-strip'));
        st.colors = { a: hex(cs.getPropertyValue('--ds-a'), [185, 103, 255]), b: hex(cs.getPropertyValue('--ds-b'), [1, 205, 254]), c: hex(cs.getPropertyValue('--ds-c'), [255, 113, 206]) };
    }
    function fitCanvas(cv, pixel) {
        const w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h) return null;
        const dpr = pixel ? 0 : Math.min(2, window.devicePixelRatio || 1);
        const pw = pixel ? Math.max(24, Math.round(w / 3)) : Math.round(w * dpr), ph = pixel ? Math.max(12, Math.round(h / 3)) : Math.round(h * dpr);
        if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
        return cv.getContext('2d');
    }
    const freq = { arr: null }, time = { arr: null };
    function sample(playing) {
        const an = g('analyser');
        if (!an || !playing) return { f: null, t: null, level: 0, bass: 0 };
        if (!freq.arr || freq.arr.length !== an.frequencyBinCount) freq.arr = new Uint8Array(an.frequencyBinCount);
        if (!time.arr || time.arr.length !== an.fftSize) time.arr = new Uint8Array(an.fftSize);
        an.getByteFrequencyData(freq.arr); an.getByteTimeDomainData(time.arr);
        let sum = 0, bass = 0; const n = freq.arr.length;
        for (let i = 0; i < n; i++) sum += freq.arr[i];
        for (let i = 0; i < 4; i++) bass += freq.arr[i];
        return { f: freq.arr, t: time.arr, level: sum / (n * 255) * 1.7, bass: bass / (4 * 255) };
    }
    const PLATOS = {};
    ['default:oscuro', 'hacker:hacker', 'retro:retro', 'futbool:futbool', 'synthwave:synthwave', 'comic:comic'].map(x => x.split(':')).forEach(([skin, f]) => { PLATOS[skin] = new Image(); PLATOS[skin].src = './' + f + '-platillo.webp'; });
    function drawJog(cv, S, playing, now) {
        const c = st.colors, pixel = st.skin === 'retro', ctx = fitCanvas(cv, pixel);
        if (!ctx) return;
        const W = cv.width, cx = W / 2, R = W / 2 * 0.97;
        ctx.clearRect(0, 0, W, W);
        const img = PLATOS[st.skin];
        if (img && img.complete && img.naturalWidth) {
            ctx.save(); ctx.translate(cx, cx); ctx.rotate(st.angle); ctx.drawImage(img, -R, -R, R * 2, R * 2); ctx.restore();
            return;
        }
        // aro metálico
        const metal = ctx.createRadialGradient(cx, cx, R * 0.78, cx, cx, R);
        metal.addColorStop(0, '#1b1d22'); metal.addColorStop(0.55, '#454952'); metal.addColorStop(0.8, '#1a1c20'); metal.addColorStop(1, '#2d3036');
        ctx.fillStyle = metal; ctx.beginPath(); ctx.arc(cx, cx, R, 0, Math.PI * 2); ctx.fill();
        // hoyuelos del aro
        const dots = pixel ? 18 : 36; ctx.fillStyle = 'rgba(0,0,0,.55)';
        for (let i = 0; i < dots; i++) { const a = i / dots * Math.PI * 2; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R * 0.89, cx + Math.sin(a) * R * 0.89, Math.max(1, R * 0.028), 0, Math.PI * 2); ctx.fill(); }
        // plato oscuro y aros de color
        ctx.fillStyle = '#0a0b10'; ctx.beginPath(); ctx.arc(cx, cx, R * 0.79, 0, Math.PI * 2); ctx.fill();
        const ring = ctx.createLinearGradient(0, 0, W, W); ring.addColorStop(0, rgba(c.b, 0.95)); ring.addColorStop(1, rgba(c.c, 0.95));
        ctx.strokeStyle = ring; ctx.lineWidth = Math.max(1, R * 0.03); ctx.beginPath(); ctx.arc(cx, cx, R * 0.77, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = rgba(c.a, 0.55); ctx.lineWidth = Math.max(1, R * 0.015); ctx.beginPath(); ctx.arc(cx, cx, R * 0.28, 0, Math.PI * 2); ctx.stroke();
        // espectro circular
        const N = pixel ? 36 : 72, r0 = R * 0.34, maxLen = R * 0.36, idle = 0.06 + 0.04 * Math.sin(now / 700);
        ctx.lineCap = pixel ? 'butt' : 'round'; ctx.lineWidth = Math.max(1.5, (Math.PI * 2 * r0 / N) * 0.55);
        for (let i = 0; i < N; i++) {
            const a = i / N * Math.PI * 2 - Math.PI / 2, m = Math.abs(i - N / 2) / (N / 2);   // simétrico
            let v = S.f ? S.f[Math.min(S.f.length - 1, Math.floor(Math.pow(1 - m, 1.4) * S.f.length * 0.62))] / 255 : idle * (0.6 + 0.4 * Math.sin(i * 0.7 + now / 500));
            v = pixel ? Math.round(v * 6) / 6 : v;
            const len = Math.max(R * 0.025, v * maxLen), col = i % 2 ? c.b : c.c;
            ctx.strokeStyle = rgba(col, 0.55 + v * 0.45);
            ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cx + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * (r0 + len), cx + Math.sin(a) * (r0 + len)); ctx.stroke();
        }
        // aguja que gira con la canción
        const ang = st.angle - Math.PI / 2;
        ctx.strokeStyle = rgba(c.c, 1); ctx.lineWidth = Math.max(1.5, R * 0.035); ctx.lineCap = 'round';
        ctx.shadowColor = rgba(c.c, 0.9); ctx.shadowBlur = pixel ? 0 : R * 0.08;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(ang) * R * 0.18, cx + Math.sin(ang) * R * 0.18); ctx.lineTo(cx + Math.cos(ang) * R * 0.74, cx + Math.sin(ang) * R * 0.74); ctx.stroke();
        ctx.shadowBlur = 0;
        // centro
        ctx.fillStyle = '#07080c'; ctx.beginPath(); ctx.arc(cx, cx, R * 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgba(c.b, 0.9); ctx.lineWidth = Math.max(1, R * 0.02); ctx.stroke();
    }
    function drawScope(cv, S, now) {
        const c = st.colors, pixel = st.skin === 'retro', ctx = fitCanvas(cv, pixel);
        if (!ctx) return;
        const W = cv.width, H = cv.height;
        ctx.clearRect(0, 0, W, H);
        ctx.strokeStyle = rgba(c.b, 0.95); ctx.lineWidth = pixel ? 1 : 1.6; ctx.shadowColor = rgba(c.b, 0.9); ctx.shadowBlur = pixel ? 0 : 6;
        ctx.beginPath();
        const n = S.t ? S.t.length : 64;
        for (let i = 0; i < n; i++) {
            const x = i / (n - 1) * W, v = S.t ? (S.t[i] - 128) / 128 : Math.sin(i * 0.5 + now / 400) * 0.08;
            const y = H / 2 + v * H * 0.46 * (S.t ? 1.4 : 1);
            if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke(); ctx.shadowBlur = 0;
    }
    function drawBars(cv, S, now) {
        const c = st.colors, pixel = st.skin === 'retro', ctx = fitCanvas(cv, pixel);
        if (!ctx) return;
        const W = cv.width, H = cv.height, N = pixel ? 12 : 28, bw = W / N;
        ctx.clearRect(0, 0, W, H);
        for (let i = 0; i < N; i++) {
            let v = S.f ? S.f[Math.min(S.f.length - 1, Math.floor(Math.pow(i / N, 1.6) * S.f.length * 0.7))] / 255 : 0.1 + 0.06 * Math.sin(i * 0.8 + now / 450);
            v = pixel ? Math.round(v * 8) / 8 : v;
            const h = Math.max(2, v * H * 0.9), gr = ctx.createLinearGradient(0, H / 2 - h / 2, 0, H / 2 + h / 2);
            gr.addColorStop(0, rgba(c.c, 1)); gr.addColorStop(1, rgba(c.a, 1));
            ctx.fillStyle = gr; ctx.fillRect(i * bw + bw * 0.15, H / 2 - h / 2, bw * 0.7, h);
        }
    }
    function setLeds(id, level, peak) {
        const box = $(id);
        if (!box) return;
        const n = Math.round(clamp(level, 0, 1) * LEDS), p = Math.round(clamp(peak, 0, 1) * LEDS) - 1;
        const key = n + ':' + p;
        if (box._k === key) return;
        box._k = key;
        for (let i = 0; i < LEDS; i++) {
            const on = i < n || i === p, zone = i >= 10 ? 'r' : i >= 8 ? 'y' : 'g';
            box.children[i].className = 'ds-led' + (on ? ' on ' + zone : '');
        }
    }

    /* -------------------------------------------------------------- bucle */
    function frame(now) {
        st.raf = requestAnimationFrame(frame);
        if (!st.visible || document.hidden) return;
        if (now - (st.lastDraw || 0) < 33) return;          // ~30 fps
        st.lastDraw = now;
        const audio = g('customAudioEl'), playing = !!(audio && !audio.paused && !audio.ended && g('isPlaying'));
        if (!st.eq && audio) ensureEq();
        if (!st.colors) readColors();
        const S = sample(playing);
        if (playing) st.angle = (audio.currentTime * 3.4) % (Math.PI * 2);          // un giro cada ~1,8 s, como un vinilo
        drawJog($('ds-jog-canvas'), S, playing, now);
        drawScope($('ds-scope'), S, now);
        drawBars($('ds-bars'), S, now);
        const lvl = clamp(S.level, 0, 1), bs = clamp(S.bass * 1.15, 0, 1);
        st.peakL = Math.max(lvl, st.peakL - 0.03); st.peakR = Math.max(bs, st.peakR - 0.03);
        ['ds-vu-l', 'ds-vu-l2'].forEach((id, i) => setLeds(id, lvl * (i ? 0.92 : 1), st.peakL));
        ['ds-vu-r', 'ds-vu-r2'].forEach((id, i) => setLeds(id, bs * (i ? 0.92 : 1), st.peakR));
        const stateEl = $('ds-state'), txt = !audio ? 'SIN AUDIO' : playing ? 'EN VIVO' : 'PAUSA';
        if (stateEl && stateEl.textContent !== txt) { stateEl.textContent = txt; stateEl.dataset.s = playing ? 'live' : 'idle'; }
        const tm = $('ds-time'), ts = audio ? fmt(audio.currentTime) : '00:00';
        if (tm && tm.textContent !== ts) tm.textContent = ts;
        KNOBS.forEach(k => { if (k.id === 'gain' || k.id === 'speed') paintKnob(k); });
    }
    const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

    /* --------------------------------------------------------------- jog */
    function wireJog(jog) {
        const hub = jog.querySelector('.ds-hub');
        let d = null;
        const angleAt = e => { const r = jog.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
        jog.addEventListener('pointerdown', e => {
            if (e.target.closest('.ds-hub')) return;
            d = { a: angleAt(e), moved: 0 };
            jog.setPointerCapture && jog.setPointerCapture(e.pointerId); jog.classList.add('scrub'); e.preventDefault();
        });
        jog.addEventListener('pointermove', e => {
            if (!d) return;
            const a = angleAt(e); let da = a - d.a;
            if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
            d.a = a; d.moved += Math.abs(da);
            const audio = g('customAudioEl');
            if (audio && Number.isFinite(audio.duration)) audio.currentTime = clamp(audio.currentTime + da / (Math.PI * 2) * 1.8, 0, audio.duration);
        });
        const end = () => { d = null; jog.classList.remove('scrub'); };
        jog.addEventListener('pointerup', end); jog.addEventListener('pointercancel', end);
        hub.addEventListener('click', () => { if (typeof togglePlay === 'function') togglePlay(); });
        jog.addEventListener('keydown', e => {
            const audio = g('customAudioEl');
            if (e.key === 'ArrowRight' && audio) { audio.currentTime = clamp(audio.currentTime + 5, 0, audio.duration || 0); e.stopPropagation(); }
            else if (e.key === 'ArrowLeft' && audio) { audio.currentTime = clamp(audio.currentTime - 5, 0, audio.duration || 0); e.stopPropagation(); }
        });
    }

    /* ------------------------------------------------------------ montaje */
    function leds(id) { return `<div class="ds-vucol" id="${id}">${'<i class="ds-led"></i>'.repeat(LEDS)}</div>`; }
    function build(root) {
        root.innerHTML = `
        <span class="ds-screw tl"></span><span class="ds-screw tr"></span><span class="ds-screw bl"></span><span class="ds-screw br"></span>
        <div class="ds-head"><span id="ds-title"></span><span class="ds-state" id="ds-state" data-s="idle">SIN AUDIO</span></div>
        <div class="ds-main">
            <div class="ds-vu ds-vu-l" aria-hidden="true"><div class="ds-vucols">${leds('ds-vu-l')}${leds('ds-vu-l2')}</div><span class="ds-vulab">ALL</span></div>
            <div class="ds-knobs ds-knobs-l" id="ds-knobs-l"></div>
            <div class="ds-jogwrap">
                <div class="ds-jog" id="ds-jog" tabindex="0" role="group" aria-label="Jog: arrastra para adelantar o atrasar la canción">
                    <canvas id="ds-jog-canvas" aria-hidden="true"></canvas>
                    <button type="button" class="ds-hub" aria-label="Reproducir o pausar"><span id="ds-time">00:00</span></button>
                </div>
            </div>
            <div class="ds-knobs ds-knobs-r" id="ds-knobs-r"></div>
            <div class="ds-vu ds-vu-r" aria-hidden="true"><div class="ds-vucols">${leds('ds-vu-r')}${leds('ds-vu-r2')}</div><span class="ds-vulab">LOW</span></div>
        </div>
        <div class="ds-screens" aria-hidden="true">
            <div class="ds-screen ds-screen-l"><canvas id="ds-scope"></canvas></div>
            <div class="ds-screen ds-screen-r"><canvas id="ds-bars"></canvas></div>
        </div>`;
        KNOBS.forEach(k => $(k.side === 'l' ? 'ds-knobs-l' : 'ds-knobs-r').appendChild(buildKnob(k)));
        wireJog($('ds-jog'));
    }
    function skinFromBody() {
        const m = /theme-(retro|futbool|hacker|synthwave|comic)/.exec(document.body.className);
        return m ? m[1] : 'default';
    }
    function applySkin() {
        const root = $('deck-strip');
        st.skin = skinFromBody(); root.dataset.skin = st.skin;
        const sk = SKINS[st.skin];
        $('ds-title').textContent = sk.title;
        KNOBS.forEach(k => { const el = st.knobs[k.id]; el.querySelector('.ds-klabel').textContent = sk.labels[KNOBS.indexOf(k)]; el.setAttribute('aria-label', sk.labels[KNOBS.indexOf(k)]); paintKnob(k); });
        st.colors = null;
        requestAnimationFrame(() => { st.colors = null; try { readColors(); } catch (_) { /* aún sin estilos */ } });
    }
    function init() {
        let root = $('deck-strip');
        if (!root) {
            root = document.createElement('section'); root.id = 'deck-strip';
            const main = $('app-main'); (main && main.parentNode ? main.parentNode : document.body).insertBefore(root, main ? main.nextSibling : null);
        }
        root.className = 'deck-strip'; root.setAttribute('aria-label', 'Consola de audio');
        st.saved = readPrefs();
        build(root); applySkin();
        new MutationObserver(() => { if (skinFromBody() !== st.skin) applySkin(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        if ('IntersectionObserver' in window) new IntersectionObserver(es => { st.visible = es.some(e => e.isIntersecting); }, { threshold: 0.01 }).observe(root);
        st.raf = requestAnimationFrame(frame);
    }
    window.DeckStrip = { state: st, KNOBS, ensureEq, applyEq, setVal, getVal };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
