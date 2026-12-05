// games/chip.js (게임용 소리: 옛날 게임기 같은 칩튠 효과음 · 배경음 — 소리 파일 없이 Web Audio 로 바로 만든다)
//   Chip.sfx("coin") · Chip.play(song) · Chip.stop() · Chip.mute(bool)
//   곡 형식: { bpm, loop:true, tracks:[{ wave:"square"|"triangle"|"sawtooth"|"noise", vol, notes:"E5:1 B4:.5 ..." }] }
//     음표 "이름옥타브:박자" (예 C#4:.5), 쉼표 "-:1", 박자 단위 = 4분음표
"use strict";
(function () {
    let ac = null, master = null, musicGain = null, sfxGain = null, timer = 0, playing = null;
    let muted = false, musicVol = 0.25, sfxVol = 0.5;
    try { muted = localStorage.getItem("game.mute") === "1"; } catch { /* 무시 */ }
    function ctx() {
        if (!ac) {
            ac = new (window.AudioContext || window.webkitAudioContext)();
            master = ac.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ac.destination);
            musicGain = ac.createGain(); musicGain.gain.value = musicVol; musicGain.connect(master);
            sfxGain = ac.createGain(); sfxGain.gain.value = sfxVol; sfxGain.connect(master);
        }
        if (ac.state === "suspended") ac.resume();
        return ac;
    }
    const NOTE = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
    function freq(n) { const m = /^([A-G])(#|b)?(\d)$/.exec(n); if (!m) return 0; const s = NOTE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) - 4) * 12; return 440 * Math.pow(2, s / 12); }
    let noiseBuf = null;
    function noise() { if (!noiseBuf) { const c = ctx(); noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return noiseBuf; }
    // 한 음 내기 (wave, 시작 시각, 길이, 주파수 또는 주파수 변화, 크기, 출력)
    function tone(wave, t, dur, f, vol, out, f2) {
        const c = ctx(), g = c.createGain();
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.setValueAtTime(vol, Math.max(t + 0.006, t + dur - 0.03)); g.gain.linearRampToValueAtTime(0, t + dur);
        g.connect(out);
        if (wave === "noise") { const s = c.createBufferSource(); s.buffer = noise(); s.loop = true; const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f || 3000; s.connect(bp); bp.connect(g); s.start(t); s.stop(t + dur + 0.02); return; }
        const o = c.createOscillator(); o.type = wave; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
        o.connect(g); o.start(t); o.stop(t + dur + 0.02);
    }
    // ---------------------------------------------------------------- 효과음 (T: 지금부터 off 초 뒤에 한 음)
    let base = 0;
    const T = (wave, off, dur, f, vol, f2) => tone(wave, base + off, dur, f, vol, sfxGain, f2);
    const SFX = {
        move: () => T("square", 0, 0.04, 330, 0.25),
        rotate: () => T("square", 0, 0.06, 520, 0.25, 700),
        drop: () => T("triangle", 0, 0.12, 220, 0.5, 90),
        line: () => [523, 659, 784, 1047].forEach((f, i) => T("square", i * 0.06, 0.08, f, 0.3)),
        coin: () => { T("square", 0, 0.06, 988, 0.3); T("square", 0.06, 0.18, 1319, 0.3); },
        merge: () => T("square", 0, 0.08, 440, 0.25, 880),
        click: () => T("square", 0, 0.03, 880, 0.2),
        flag: () => T("triangle", 0, 0.08, 660, 0.4, 990),
        boom: () => { T("noise", 0, 0.5, 400, 0.7); T("square", 0, 0.4, 150, 0.4, 40); },
        win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => T("square", i * 0.1, 0.12, f, 0.3)),
        lose: () => [392, 330, 262, 196].forEach((f, i) => T("triangle", i * 0.15, 0.18, f, 0.5)),
        error: () => T("square", 0, 0.12, 180, 0.3),
        shoot: () => T("square", 0, 0.08, 1200, 0.2, 300),
        hit: () => T("noise", 0, 0.12, 1500, 0.5),
        jump: () => T("square", 0, 0.12, 300, 0.25, 700),
        place: () => T("triangle", 0, 0.05, 700, 0.5),
        card: () => T("noise", 0, 0.05, 5000, 0.3),
    };
    function sfx(name) { if (muted || !SFX[name]) return; base = ctx().currentTime + 0.01; SFX[name](); }

    // ---------------------------------------------------------------- 배경음 (간단한 여러 트랙 악보 재생)
    function parse(s) { return String(s).trim().split(/\s+/).map((x) => { const [n, b] = x.split(":"); return { n, b: Number(b || 1) }; }); }
    function play(song) {
        stop(); if (!song) return; ctx();
        const spb = 60 / (song.bpm || 120), tracks = song.tracks.map((t) => ({ ...t, seq: parse(t.notes), i: 0, at: 0 }));
        const len = Math.max(...tracks.map((t) => t.seq.reduce((a, x) => a + x.b, 0)));
        let start = ac.currentTime + 0.1;
        playing = { song, tracks, start, len, spb };
        const sched = () => {
            if (!playing) return;
            const horizon = ac.currentTime + 0.3;
            for (const t of tracks) {
                while (true) {
                    if (t.i >= t.seq.length) { if (song.loop === false) break; t.i = 0; t.loopN = (t.loopN || 0) + 1; }
                    const at = playing.start + (t.at + (t.loopN || 0) * len) * spb;   // 박 단위 시각
                    if (at > horizon) break;
                    const nt = t.seq[t.i];
                    if (nt.n !== "-") tone(t.wave || "square", at, Math.max(0.03, nt.b * spb * (t.gate || 0.85)), t.wave === "noise" ? (Number(nt.n) || freq(nt.n) || 4000) : freq(nt.n), t.vol || 0.3, musicGain);
                    t.at += nt.b; t.i++;
                    if (t.i >= t.seq.length) t.at = 0;
                }
            }
        };
        sched(); timer = setInterval(sched, 100);
    }
    function stop() { clearInterval(timer); timer = 0; playing = null; }
    function mute(m) {
        muted = m == null ? !muted : !!m; try { localStorage.setItem("game.mute", muted ? "1" : "0"); } catch { /* 무시 */ }
        if (master) master.gain.value = muted ? 0 : 1; return muted;
    }
    window.Chip = { sfx, play, stop, mute, isMuted: () => muted };
})();
