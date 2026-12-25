// games/skyflight.js (스카이 벨로시티: 고전 게임 '터미널 벨로시티' 같은 미션형 로우폴리 3D 비행 슈팅)
//   모드 2개: 미션(행성 10곳 × 미션 3개) · 경주(행성마다 코스 1개 · 3바퀴 · 최고 기록 고스트). 미션마다 목표 목록(체크포인트 · 적 기지 파괴 · 드론 처치 · 땅속 터널 · 보스)을 차례로 끝내고 탈출 지점으로 간다.
//   시간 제한 없음 · 실드(막대) · 목숨 없음(파손되면 점수 -200 후 바로 재출격) · 무기 5종(1~5) · 부순 적의 잔해에서 아이템이 나온다.
//   외부 라이브러리 없이 직접 만든 작은 WebGL 렌더러로 그린다. 384×216 으로 그린 뒤 정수 배율로 키워 픽셀 느낌을 낸다.
//   ← → 돌기 · ↓ 기수 올리기 · ↑ 기수 내리기 · Shift 애프터버너 · Space 쏘기 · 1~5 / X 무기 · C 시점(뒤에서/조종석/위에서 2D) · P 멈춤
"use strict";
(function () {
    let VW = 384, VH = 307, SC = 1024 / 307, PT = false, PB = 0; let TREE_K = 1;   // PT 세로 화면 · PB 아래 터치 버튼 자리   // VW 는 창 비율에 맞춰 start 에서 정한다 (384~560) · TREE_K 나무 양   // 논리 화면 (5:4 · 실제 1280×1024)
    const N = 320, CELL = 58, HALF = (N * CELL) / 2, LIMIT = HALF - 250, S = 2.4;   // 세계 18560×18560 · S: 가운데 지형 배치 배율
    const V = {
        add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
        sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
        mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
        dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
        cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
        len: (a) => Math.hypot(a[0], a[1], a[2]),
        norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
        lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    };
    // ================================================================ 소리 (18차) — 소리 파일 없이 코드로 만든다
    //   배경음 6곡: 악보를 OfflineAudioContext 로 미리 한 번 구워(신스 · 드럼 · 울림) 이음매 없이 되풀이 → 달리는 동안 부담이 거의 없다
    //   효과음: 표본을 직접 계산해 만들고, 난 곳의 거리 · 좌우에 맞춰 들려준다 · 엔진 · 바람 · 애프터버너는 속도를 따라 바뀐다
    const SND = (() => {
        const SR = 44100, TAU = Math.PI * 2, VOL = [0, 0.45, 0.75, 1], VNAME = ["끔", "작게", "보통", "크게"];
        let ac = null, on = false, out, bMus, bFx, bEng, duck, rev, eng = null, wd = 0, lastStep = 0, idle = 0, slept = false, lis = null, want = "", cur = null, vm = 2, ve = 2, making = null, muteG;
        const buf = {}, songs = new Map(), rnd = () => Math.random() * 2 - 1, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
        // ---- 표본 계산 도구
        const SVF = (q = 0.7) => { let l = 0, b = 0; return (x, f, m) => { const g = Math.tan(Math.PI * clamp(f, 15, 16000) / SR), k = 1 / q, a = 1 / (1 + g * (g + k)), v3 = x - l, v1 = a * (b + g * v3), v2 = l + g * v1; b = 2 * v1 - b; l = 2 * v2 - l; return m === 1 ? v1 * k : m === 2 ? x - k * v1 - v2 : v2; }; };   // m: 0 저역 · 1 대역 · 2 고역
        const OSC = () => { let p = 0; return (f, w) => { p += f / SR; p -= Math.floor(p); return w === 1 ? p * 2 - 1 : w === 2 ? (p < 0.5 ? 1 : -1) : Math.sin(p * TAU); }; };
        const ex = (t, d) => Math.exp(-t / d), at = (t, a) => Math.min(1, t / a);
        function mk(dur, make, peak = 0.9) { const n = Math.round(dur * SR), d = new Float32Array(n), f = make(); let m = 0; for (let i = 0; i < n; i++) { const t = i / SR, v = f(t, i); d[i] = v; } const fade = Math.min(n, 1200); for (let i = 0; i < fade; i++) d[n - 1 - i] *= i / fade; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(d[i])); if (m) for (let i = 0; i < n; i++) d[i] *= peak / m; return d; }
        const bell = (fs, step, dec, bright = 0.3) => () => (t) => { let s = 0; fs.forEach((f, k) => { const u = t - k * step; if (u > 0) s += at(u, 0.003) * (Math.sin(TAU * f * u) * ex(u, dec) + bright * Math.sin(TAU * f * 2.001 * u) * ex(u, dec * 0.55) + bright * 0.5 * Math.sin(TAU * f * 3.99 * u) * ex(u, dec * 0.25)); }); return s; };
        const boom = (len, body, sub, crack) => () => { const f1 = SVF(0.8), f2 = SVF(1.1), f3 = SVF(2), o = OSC(); let br = 0, pop = 0; return (t) => {
            const w = rnd(); br = br * 0.97 + w * 0.13; if (Math.random() < 14 * ex(t, len * 0.35) / SR * (t > 0.08 ? 1 : 0)) pop = 1; pop *= 0.996;
            const s = f1(w * 1.5 + br, 260 + body * ex(t, len * 0.11), 0) * (ex(t, len * 0.05) * 1.3 + ex(t, len * 0.15) * 0.75) + f2(br * 2, 110 + 500 * ex(t, len * 0.15), 0) * ex(t, len * 0.17) * 0.8 + o(sub * 0.5 + sub * 1.4 * ex(t, 0.06)) * ex(t, len * 0.085) * 0.8 + w * ex(t, 0.014) * crack + f3(w, 1900, 1) * pop * 0.45;
            return Math.tanh(s * 1.7) * at(t, 0.0015); }; };
        const zap = (f0, f1, d, sat, nz) => () => { const a = OSC(), b = OSC(), c = OSC(), f = SVF(0.9); return (t) => { const q = f1 + (f0 - f1) * ex(t, d * 0.28), s = a(q, 1) * 0.5 + b(q * 1.007, 1) * 0.5 + c(q * 0.5) * 0.9; return at(t, 0.0015) * (Math.tanh(f(s * sat, 700 + q * 3.2, 0)) * ex(t, d * 0.42) + rnd() * ex(t, 0.006) * nz + Math.sin(TAU * 95 * t) * ex(t, 0.035) * 0.55); }; };
        const wind = (dur, f0, f1, q, sh) => () => { const f = SVF(q), g = SVF(0.7); return (t) => { const u = t / dur, w = rnd(); return (f(w, f0 + (f1 - f0) * u, 1) + g(w, 260, 0) * 0.5) * sh(u); }; };
        const FX = {
            laser: [0.14, zap(1150, 260, 0.13, 1, 0.06)], spread: [0.2, zap(820, 150, 0.18, 1.3, 0.12)], eshot: [0.24, zap(620, 130, 0.22, 1.3, 0.05)], turret: [0.45, () => { const z = zap(520, 70, 0.4, 3, 1)(), b = boom(0.5, 2600, 70, 0.6)(); return (t) => z(t) * 0.6 + b(t) * 0.8; }],
            plasma: [0.6, () => { const a = OSC(), b = OSC(), l = OSC(), f = SVF(2.4); return (t) => { const v = l(26 - t * 20), q = 210 - 110 * t; return Math.tanh(f(a(q, 1) + b(q * 1.5, 1) * 0.6 + rnd() * 0.25, 900 + 700 * v * ex(t, 0.3), 0) * 1.6) * at(t, 0.01) * ex(t, 0.17); }; }],
            missile: [1.5, () => { const f = SVF(1), g = SVF(0.7), h = SVF(3); let b = 0; return (t) => { const w = rnd(); b = b * 0.98 + w * 0.15; return Math.tanh(1.5 * (f(w, 500 + 2600 * at(t, 0.12) * ex(t, 0.7), 1) + g(b * 3, 330, 0) + h(w, 3200 - 1500 * t, 1) * 0.25)) * at(t, 0.02) * ex(t, 0.42) + w * ex(t, 0.01) * 0.6; }; }],
            boomS: [1.5, boom(1.5, 5200, 88, 0.9)], boomM: [2.3, boom(2.3, 4600, 70, 1)], boomL: [3.6, boom(3.8, 4000, 54, 1.1)],
            tick: [0.14, () => { const f = SVF(2.2); return (t) => (Math.sin(TAU * 1480 * t) * ex(t, 0.02) + Math.sin(TAU * 2370 * t) * ex(t, 0.013) * 0.7 + f(rnd(), 3600, 1) * ex(t, 0.012) * 1.6 + Math.sin(TAU * 210 * t) * ex(t, 0.02) * 0.7) * at(t, 0.001); }],
            hurt: [0.7, () => { const f = SVF(0.8), o = OSC(), m = [317, 742, 1163, 1891]; return (t) => { let r = 0; m.forEach((q, k) => { r += Math.sin(TAU * q * t) * ex(t, 0.13 / (1 + k * 0.5)); }); return Math.tanh(1.8 * (f(rnd(), 300 + 3800 * ex(t, 0.04), 0) * ex(t, 0.09) * 2 + o(62 + 130 * ex(t, 0.04)) * ex(t, 0.09) * 0.7 + r * 0.2)) * at(t, 0.001); }; }],
            scrape: [0.4, () => { const f = SVF(3), g = SVF(3); return (t) => (f(rnd(), 2300 + 500 * Math.sin(t * 90), 1) + g(rnd(), 900, 1)) * at(t, 0.03) * (1 - t / 0.4); }],
            ring: [1.0, () => { const b = bell([880, 1318.5], 0.055, 0.24, 0.25)(), w = wind(1, 900, 4200, 1.2, (u) => Math.sin(Math.PI * Math.min(1, u * 2.4)) * (u < 0.42 ? 1 : 0))(); return (t) => b(t) + w(t) * 0.5; }],
            goal: [1.5, bell([587.33, 739.99, 880, 1174.66], 0.085, 0.34, 0.22)], lap: [1.6, bell([659.26, 987.77, 1318.5], 0.1, 0.4, 0.25)], item: [0.6, () => { const b = bell([1046.5, 1568], 0.05, 0.15, 0.2)(), o = OSC(); return (t) => b(t) + o(300 + 1500 * t) * 0.3 * ex(t, 0.12); }],
            pass: [0.9, () => { const w = wind(0.9, 700, 3000, 0.9, (u) => Math.sin(Math.PI * Math.sqrt(u)))(), b = bell([783.99, 1174.66], 0.07, 0.2, 0.2)(); return (t) => w(t) * 1.3 + b(t) * 0.55; }],
            roll: [0.8, wind(0.8, 350, 1900, 1.1, (u) => Math.pow(Math.sin(Math.PI * u), 1.3))], gate: [1.8, () => { const w = wind(1.8, 2600, 130, 1, (u) => Math.sin(Math.PI * Math.pow(u, 0.6)))(), o = OSC(); return (t) => w(t) + o(140 - 45 * t) * 0.3 * at(t, 0.05) * ex(t, 0.6); }],
            nav: [0.07, () => (t) => (Math.sin(TAU * 1250 * t) * ex(t, 0.011) + rnd() * ex(t, 0.002) * 0.4) * at(t, 0.001)], ok: [0.5, bell([523.25, 783.99], 0.06, 0.13, 0.15)], no: [0.26, () => { const f = SVF(0.8), a = OSC(), b = OSC(); return (t) => f(a(t < 0.1 ? 208 : 156, 2) + b(t < 0.1 ? 209.5 : 157, 2), 720, 0) * at(t % 0.1 + (t > 0.2 ? 1 : 0), 0.006) * ex(t, 0.14); }],
            beep: [0.32, () => (t) => (Math.sin(TAU * 659.26 * t) + 0.25 * Math.sin(TAU * 1318.5 * t)) * at(t, 0.004) * (t < 0.14 ? 1 : ex(t - 0.14, 0.03))], go: [1.1, () => { const b = OSC(), c = OSC(), d = OSC(), f = SVF(0.8); return (t) => f(b(1318.5) + c(1318.5 * 1.004, 1) * 0.4 + d(659.26, 1) * 0.4, 3800, 0) * at(t, 0.004) * (t < 0.45 ? 1 : ex(t - 0.45, 0.13)); }],
            warn: [0.62, () => { const o = OSC(), f = SVF(0.8); return (t) => { const u = t % 0.31; return f(o(u < 0.15 ? 932 : 740, 2), 2100, 0) * at(u, 0.004) * at(0.31 - u, 0.02); }; }],
            boss: [2.6, () => { const a = OSC(), b = OSC(), c = OSC(), f = SVF(1.4); return (t) => { const q = 58.27 * (1 + 0.02 * Math.sin(t * 5)); return Math.tanh(2 * f(a(q, 1) + b(q * 1.008, 1) + c(q * 1.498, 1) * 0.7, 180 + 1500 * Math.sin(Math.PI * Math.min(1, t / 2.2)), 0)) * at(t, 0.05) * at(2.6 - t, 0.9); }; }],
            win: [3.4, () => { const V2 = [[0, 0.16, [392, 493.88, 587.33]], [0.17, 0.16, [392, 493.88, 587.33]], [0.34, 0.3, [523.25, 659.26, 783.99]], [0.68, 2.6, [587.33, 739.99, 880, 1174.66, 293.66]]].flatMap(([s, d, fs]) => fs.map((q) => ({ s, d, q, a: OSC(), b: OSC(), f: SVF(0.9) }))); return (t) => { let s = 0; for (const v of V2) { const u = t - v.s; if (u < 0 || u > v.d + 0.12) continue; const e = at(u, 0.012) * (u < v.d ? 0.55 + 0.45 * ex(u, 0.25) : ex(u - v.d, 0.03)) * (v.d > 1 ? ex(u, 1.1) : 1); s += v.f(v.a(v.q * 0.998, 1) + v.b(v.q * 1.003, 1), 700 + 3600 * ex(u, 0.3), 0) * e; } return Math.tanh(s * 0.32); }; }],
        };
        // 끝과 처음이 이어지는 반복음 (엔진 · 바람)
        function loopOf(dur, make) { const n = Math.round(dur * SR), x = Math.round(0.4 * SR), f = make(), d = new Float32Array(n), a = new Float32Array(n + x); let m = 0; for (let i = 0; i < n + x; i++) a[i] = f(i / SR, i); for (let i = 0; i < n; i++) { d[i] = i < x ? a[i] * Math.sqrt(i / x) + a[n + i] * Math.sqrt(1 - i / x) : a[i]; m = Math.max(m, Math.abs(d[i])); } for (let i = 0; i < n; i++) d[i] *= 0.9 / m; return d; }
        const LP = {
            rumble: () => loopOf(4, () => { let b = 0; const f = SVF(0.8), g = SVF(1.5); return () => { const w = rnd(); b = b * 0.992 + w * 0.1; return f(b, 420, 0) + g(w, 190, 1) * 0.5; }; }),
            hiss: () => loopOf(4, () => { const f = SVF(0.6); return () => { const w = rnd(); return f(w, 2600, 0); }; }),
            burn: () => loopOf(4, () => { const f = SVF(0.9), l = SVF(0.7); let b = 0; return () => { const w = rnd(); b = b * 0.97 + w * 0.2; const am = 0.65 + 2.2 * l(rnd(), 34, 0); return Math.tanh(f(b * 2 + w * 0.4, 1250, 0) * am * 2.4); }; }),
            turb: () => { const n = SR * 2, d = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / SR; let s = 0; for (const [h, a] of [[1, 1], [2, 0.6], [3, 0.45], [4, 0.2], [5, 0.22], [7, 0.12], [9, 0.07]]) s += a * (Math.sin(TAU * 96 * h * t + h) + 0.7 * Math.sin(TAU * (96 * h + 0.5 * h) * t)); s += 0.16 * Math.sin(TAU * 1152 * t) + 0.12 * Math.sin(TAU * 1160.5 * t) + 0.05 * Math.sin(TAU * 1728 * t); d[i] = s * 0.2; } return d; },
        };
        const toBuf = (d) => { const b = ac.createBuffer(1, d.length, SR); b.getChannelData(0).set(d); return b; };
        function impulse(ctx, dur, dec) { const sr = ctx.sampleRate, n = Math.round(dur * sr), b = ctx.createBuffer(2, n, sr); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { const t = i / sr, k = 0.25 + 0.6 * t / dur; l = l * k + rnd() * (1 - k); d[i] = l * Math.exp(-t / dec) * Math.min(1, t / 0.012); } } return b; }
        // ---- 악보: 화음(마디) · 가락(음:박) · 편곡(4마디마다 쓰는 악기)  b 저음 · p 화음 · a 분산화음 · l 가락 · h 가락 화음 · k 드럼 · f 채우기
        const SONG = {
            menu: { bpm: 84, ch: "Dm9 Bbmaj F Cadd Dm9 Bbmaj Gm Aadd", form: ["pa", "pab", "pabl", "pabl"], dr: 0, lead: "A4:2 C5:1 D5:1 | F5:3 E5:1 | C5:2 A4:1 C5:1 | E5:2 D5:1 C5:1 | D5:3 A4:1 | D5:1 F5:1 A5:2 | G5:1.5 F5:.5 D5:2 | E5:3 -:1", soft: 1 },
            fly1: { bpm: 122, ch: "Am F C G Am F C G F G Am C F G E E", form: ["bak", "bakl", "bakpl", "bakplf", "bakplh", "pa", "bakplh", "bakplhf"], bars: [0, 0, 4, 8, 12, 0, 0, 8], dr: 1,
                lead: "E5:1.5 D5:.5 C5:1 A4:1 | C5:1.5 A4:.5 F4:1 A4:1 | G4:1.5 C5:.5 E5:1 D5:1 | B4:3 D5:1 | E5:1.5 G5:.5 E5:1 C5:1 | A5:1.5 G5:.5 F5:1 C5:1 | E5:1 G5:1 C5:1 E5:1 | D5:3 -:1 | A5:1.5 G5:.5 F5:1 C5:1 | B4:1 D5:1 G5:2 | E5:1.5 D5:.5 C5:1 E5:1 | G5:3 E5:1 | F5:1 E5:1 C5:1 A4:1 | B4:1 C5:1 D5:2 | E5:2 G#5:2 | B5:3 -:1" },
            fly2: { bpm: 114, ch: "Dm Bb Gm A Dm C Bb A Bb C Dm F Bb C A A", form: ["pak", "bakl", "bakpl", "bakplf", "bakplh", "pab", "bakplh", "bakplhf"], bars: [0, 0, 4, 8, 12, 0, 4, 8], dr: 1,
                lead: "D5:1 F5:1 A5:2 | G5:1 F5:1 D5:2 | Bb4:1 D5:1 G5:1 F5:1 | E5:3 C#5:1 | D5:1 F5:1 A5:1 C6:1 | G5:2 E5:1 C5:1 | D5:1.5 F5:.5 D5:2 | C#5:1 E5:1 A4:2 | D5:1.5 F5:.5 Bb5:2 | G5:1.5 E5:.5 C5:2 | F5:1.5 E5:.5 D5:1 A4:1 | C5:3 A4:1 | Bb4:1 D5:1 F5:2 | E5:1 G5:1 C6:2 | A5:3 G5:1 | E5:2 C#5:2" },
            race1: { bpm: 150, ch: "Em C G D Em C Am B C D Em G C D B B", form: ["bk", "bakl", "bakpl", "bakplf", "bakplhf", "ab", "bakplh", "bakplh", "bakplhf", "bakf"], bars: [0, 0, 4, 8, 12, 0, 0, 4, 8, 12], dr: 2,
                lead: "B4:.5 E5:.5 G5:1 F#5:.5 E5:.5 B4:1 | C5:.5 E5:.5 G5:1 E5:2 | D5:.5 G5:.5 B5:1 A5:.5 G5:.5 D5:1 | F#5:1.5 A5:.5 F#5:2 | B5:1 G5:.5 E5:.5 G5:1 B5:1 | C6:1 B5:.5 G5:.5 E5:2 | A5:1 E5:.5 C5:.5 E5:1 A5:1 | F#5:1 D#5:1 B4:2 | G5:1.5 E5:.5 C5:1 E5:1 | F#5:1.5 D5:.5 A4:1 D5:1 | E5:.5 F#5:.5 G5:1 B5:2 | D6:1.5 B5:.5 G5:2 | E5:1 G5:1 C6:2 | A5:1 F#5:1 D5:2 | D#5:1 F#5:1 B5:2 | B5:1 A5:.5 F#5:.5 D#5:2" },
            race2: { bpm: 144, ch: "Bm A G F# Bm A G A Em F# Bm G Em A D F#", form: ["ak", "bakl", "bakpl", "bakplf", "bakplhf", "pa", "bakplh", "bakplh", "bakplhf", "bakf"], bars: [0, 0, 4, 8, 12, 0, 0, 4, 8, 12], dr: 2,
                lead: "F#5:1 B5:1.5 A5:.5 F#5:1 | E5:1 A5:1.5 F#5:.5 E5:1 | D5:1 G5:1.5 F#5:.5 D5:1 | C#5:1 F#5:1 A#4:2 | F#5:.5 F#5:.5 B5:1 C#6:1 D6:1 | C#6:1.5 A5:.5 E5:2 | B5:1.5 G5:.5 D5:2 | E5:1 C#5:1 A4:2 | G5:1.5 E5:.5 B4:2 | A#4:1 C#5:1 F#5:2 | D5:1.5 F#5:.5 B5:2 | B5:1 G5:1 D5:2 | E5:1 G5:1 B5:2 | C#6:1 A5:1 E5:2 | F#5:1 A5:1 D6:2 | C#6:2 A#5:2" },
            tunnel: { bpm: 138, ch: "Em Em F F Em Em Dm F", form: ["bk", "bakp", "bakpf", "bakp"], dr: 3, lead: "", dark: 1 },
            boss: { bpm: 152, ch: "Cm Cm Ab G Cm Cm Fm G Ab Bb Cm Cm Ab Bb G G", form: ["bkp", "bakl", "bakplf", "bakplh", "bakplhf", "bkp"], bars: [0, 0, 4, 8, 12, 4], dr: 2, dark: 1,
                lead: "C5:1.5 Eb5:.5 D5:1 C5:1 | G5:2 F#5:1 G5:1 | Ab5:1.5 G5:.5 Eb5:2 | D5:1 F5:1 B4:2 | C5:1.5 Eb5:.5 G5:1 C6:1 | B5:2 C6:1 G5:1 | Ab5:1 F5:1 C5:1 F5:1 | G5:3 -:1 | C6:1.5 Bb5:.5 Ab5:2 | D6:1.5 C6:.5 Bb5:2 | Eb6:1 D6:1 C6:1 G5:1 | C6:3 -:1 | Ab5:1 C6:1 Eb6:2 | D6:1 Bb5:1 F5:2 | G5:1 B5:1 D6:2 | B5:2 G5:2" },
        };
        const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
        const midi = (s) => { const m = /^([A-G])(#|b)?(\d)$/.exec(s); return SEMI[m[1]] + (m[2] === "#" ? 1 : m[2] ? -1 : 0) + (Number(m[3]) + 1) * 12; };
        const chord = (s) => { const m = /^([A-G])(#|b)?(.*)$/.exec(s), r = SEMI[m[1]] + (m[2] === "#" ? 1 : m[2] ? -1 : 0), min = m[3].startsWith("m") && !m[3].startsWith("maj"), t = min ? 3 : 4; return { r, n: [0, t, 7].concat(m[3] === "m9" ? [14] : m[3] === "maj" ? [11] : m[3] === "add" ? [14] : []) }; };
        const HZ = (m) => 440 * Math.pow(2, (m - 69) / 12);
        async function bake(name, key) {   // 곡 하나를 굽는다: 같은 음은 한 번만 계산해 되쓰고, 조금씩 나눠 계산해 게임이 끊기지 않게 한다
            const S = SONG[name], spb = 60 / S.bpm, bar = spb * 4, form = S.form, L = form.length * 4 * bar, n = Math.round(L * SR), N = n + Math.round(2.5 * SR), my = ac;
            const mixL = new Float32Array(N), mixR = new Float32Array(N), sRev = new Float32Array(N), sDly = new Float32Array(N), memo = new Map(); let tk = performance.now();
            let slice = 4; const rest = async () => { const w0 = performance.now(); if (w0 - tk > slice) { await new Promise((q) => setTimeout(q, 0)); tk = performance.now(); slice = slice * 0.7 + 0.3 * clamp((tk - w0) * 0.4, 4, 40);   // 화면이 느린 기기에서는 한 번에 조금 더 많이 계산한다
                if (ac !== my) throw new Error("멈춤"); } };
            const note = (id, dur, make) => { let d = memo.get(id); if (!d) { d = new Float32Array(Math.round(dur * SR)); const f = make(); for (let i = 0; i < d.length; i++) d[i] = f(i / SR, i); memo.set(id, d); } return d; };
            const saw = () => { let p = Math.random(); return (f) => { const w = f / SR; p += w; if (p >= 1) p -= 1; let v = 2 * p - 1; if (p < w) { const u = p / w; v -= u + u - u * u - 1; } else if (p > 1 - w) { const u = (p - 1) / w; v -= u * u + u + u + 1; } return v; }; };   // 거친 겹침 소리(에일리어싱)를 줄인 톱니파
            const sqr = () => { let p = Math.random(), y = 0; return (f) => { p += f / SR; if (p >= 1) p -= 1; y += ((p < 0.5 ? 1 : -1) - y) * 0.55; return y; }; };
            const LPF = (q) => { let l = 0, b = 0, a1 = 0, a2 = 0, a3 = 0, i = 0; const k = 1 / q; return (x, f) => { if ((i++ & 15) === 0) { const g = Math.tan(Math.PI * Math.min(f, 16000) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; } const v3 = x - l, v1 = a1 * b + a2 * v3, v2 = l + a2 * b + a3 * v3; b = 2 * v1 - b; l = 2 * v2 - l; return v2; }; };
            const CT = (c) => Math.pow(2, c / 1200), beatN = spb * SR;
            // 섞기: d 표본 · t0 시각 · v 크기 · pan · rv 울림 · dy 메아리 · pump 킥에 맞춰 눌림 · rate 빠르기
            function add(d, t0, v, pan = 0, rv = 0, dy = 0, pump = false, rate = 1) { const s = Math.round(t0 * SR), a = (pan + 1) * Math.PI / 4, l = Math.cos(a) * 1.3 * v, r = Math.sin(a) * 1.3 * v, m = Math.min(N - s, Math.floor((d.length - 1) / rate)); for (let i = 0; i < m; i++) { let x; if (rate === 1) x = d[i]; else { const q = i * rate, j = q | 0; x = d[j] + (d[j + 1] - d[j]) * (q - j); } if (pump) { const u = ((s + i) % beatN) / beatN; if (u < 0.62) x *= 0.42 + 0.935 * u; } mixL[s + i] += x * l; mixR[s + i] += x * r; if (rv) sRev[s + i] += x * v * rv; if (dy) sDly[s + i] += x * v * dy; } }
            const kick = mk(0.36, () => { const o = OSC(); return (t) => Math.tanh(1.7 * o(47 + 150 * ex(t, 0.022) + 60 * ex(t, 0.006))) * ex(t, 0.12) + rnd() * ex(t, 0.003) * 0.3; });
            const snare = mk(0.34, () => { const f = SVF(0.7), g = SVF(0.9), o = OSC(); return (t) => g(f(rnd(), 1100, 2), 8500, 0) * ex(t, 0.075) + o(185 + 70 * ex(t, 0.02)) * ex(t, 0.055) * 0.75; });
            const hat = mk(0.07, () => { const f = SVF(0.9); return (t) => f(rnd(), 7800, 2) * ex(t, 0.016); }), ohat = mk(0.3, () => { const f = SVF(0.9); return (t) => f(rnd(), 7200, 2) * ex(t, 0.085); }); await rest();
            const crash = mk(1.6, () => { const f = SVF(0.7); return (t) => f(rnd(), 4800, 2) * ex(t, 0.5); }), tom = mk(0.4, () => { const o = OSC(); return (t) => o(92 + 70 * ex(t, 0.05)) * ex(t, 0.12) + rnd() * ex(t, 0.006) * 0.3; }); await rest();
            const bassN = (m, d) => note(`b${m}:${d.toFixed(3)}`, d, () => { const f = HZ(m), a = saw(), b = sqr(), l = LPF(1.4), top = S.dark ? 1500 : 1150; return (t) => (l(a(f * 0.997) + b(f * 1.003) * 0.5, top * Math.pow(190 / top, Math.min(1, t / (d * 0.85)))) + 0.32 * Math.sin(TAU * f * t)) * at(t, 0.004) * clamp((d * 0.9 - t) / 0.03, 0, 1); });
            const subN = (m) => note(`s${m}`, bar, () => { const f = HZ(m); return (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2 * t) * ex(t, 1.4) + 0.12 * Math.sin(TAU * f * 3 * t) * ex(t, 1)) * at(t, 0.05) * clamp((bar * 0.95 - t) / 0.4, 0, 1); });
            const padN = (m, k) => note(`p${m}:${k}`, bar + 0.02, () => { const f = HZ(m), a = saw(), b = saw(), c = saw(), l = LPF(0.8), A = S.soft ? 0.5 : 0.09, R = S.soft ? 0.5 : 0.12, F = S.soft ? 1500 : 2600; return (t) => l(a(f * CT(-9 - k)) + b(f * CT(8 + k)) + 0.35 * c(f * 2 * CT(2)), F * (0.8 + 0.35 * Math.sin(Math.PI * t / bar))) * at(t, A) * clamp((bar + 0.01 - t) / R, 0, 1) * 0.5; });
            const arpN = (m) => note(`a${m}`, S.soft ? 0.7 : 0.24, () => { const f = HZ(m); if (S.soft) return (t) => (Math.sin(TAU * f * t) + 0.22 * Math.sin(TAU * f * 2 * t) * ex(t, 0.12) + 0.1 * Math.sin(TAU * f * 4 * t) * ex(t, 0.05)) * at(t, 0.004) * ex(t, 0.15); const a = saw(), b = sqr(), l = LPF(1); return (t) => l(a(f) + 0.4 * b(f * CT(6)), 1300 + 4200 * ex(t, 0.05)) * at(t, 0.003) * ex(t, 0.055); });
            const leadN = (m, d) => note(`l${m}:${d.toFixed(3)}`, d + (S.soft ? 0.26 : 0.05), () => { const f = HZ(m), a = saw(), b = saw(), c = sqr(), l = LPF(0.8); let ph = 0; return (t) => { const vb = CT(7 * Math.sin(TAU * 5.3 * t) * clamp((t - 0.18) / 0.25, 0, 1)), e = Math.min(1, t / (S.soft ? 0.06 : 0.012)) * (0.62 + 0.38 * ex(t, 0.14)) * clamp((d + (S.soft ? 0.25 : 0.03) - t) / (S.soft ? 0.4 : 0.06), 0, 1); if (S.soft) { ph += f * vb / SR; return (Math.sin(TAU * ph) + 0.18 * Math.sin(TAU * 3 * ph) + 0.12 * Math.sin(TAU * 2 * ph)) * e; } return l(a(f * vb * CT(-7)) + b(f * vb * CT(7)) + 0.4 * c(f * vb), 2400 + 4200 * ex(t, 0.35)) * e * 0.8; }; });
            const chs = S.ch.split(" ").map(chord), lead = S.lead ? S.lead.split("|").map((b) => b.trim().split(/\s+/).map((x) => { const [q, l] = x.split(":"); return { n: q, l: Number(l || 0) }; })) : [];
            for (let si = 0; si < form.length; si++) for (let b = 0; b < 4; b++) {
                const has = (c) => form[si].includes(c), t0 = (si * 4 + b) * bar, ci = (S.bars ? S.bars[si] : si * 4) + b, c = chs[ci % chs.length], pc = ((c.r + key) % 12 + 12) % 12, low = pc > 7 ? 24 + pc : 36 + pc, fillB = has("f") && b === 3, pu = has("k") && (S.dr === 1 || S.dr === 2);
                if (has("k")) {
                    if (b === 0 && si % 2 === 0) add(crash, t0, 0.17, 0.3, 0.2);
                    const K = S.dr === 0 ? [] : S.dr === 3 ? [0, 1.5, 2, 3.5] : [0, 1, 2, 3], Sn = S.dr === 3 ? [2] : [1, 3];
                    for (const q of K) add(kick, t0 + q * spb, 0.52); if (S.dr === 2 && b % 2) add(kick, t0 + 2.5 * spb, 0.36);
                    for (const q of Sn) if (!(fillB && q === 3)) add(snare, t0 + q * spb, 0.5, 0, 0.35);
                    for (let i = 0; i < 16; i++) { const h = 0.9 + 0.2 * Math.random(); if (S.dr !== 2 && i % 2) { if (S.dr === 1) add(hat, t0 + i * spb / 4, 0.045 * h, 0.25); continue; } if (i % 4 === 2) add(ohat, t0 + i * spb / 4, 0.13 * h, -0.2); else add(hat, t0 + i * spb / 4, (i % 4 ? 0.07 : 0.11) * h, i % 2 ? 0.3 : 0.15); }
                    if (fillB) for (let i = 0; i < 6; i++) add(i < 2 ? snare : tom, t0 + (2.5 + i * 0.25) * spb, 0.3 + i * 0.05, -0.5 + i * 0.2, 0.25, 0, false, 1.5 - i * 0.13);
                } await rest();
                if (has("b")) { if (S.soft) add(subN(low), t0, 0.13); else { const st = S.dr === 1 ? 8 : 16, d = bar / st; for (let i = 0; i < st; i++) { if (st === 16 && i % 4 === 0 && has("k")) continue; const oct = (st === 8 ? i % 4 === 3 : i % 8 === 6) ? 12 : 0; add(bassN(low + oct + (S.dark && i % 16 === 14 ? 1 : 0), d), t0 + i * d, i % 2 ? 0.17 : 0.23, 0, 0, 0, pu); } } } await rest();
                const pm = c.n.map((q) => { let m = 48 + pc + q; while (m > 67) m -= 12; return m; });
                if (has("p")) for (let i = 0; i < pm.length; i++) { add(padN(pm[i], 0), t0, 0.1, i % 2 ? 0.95 : -0.95, 0.8, 0, pu); add(padN(pm[i], 3), t0, 0.09, i % 2 ? -0.95 : 0.95, 0, 0, pu); await rest(); }
                if (has("a")) { const st = S.soft ? 8 : 16, d = bar / st, up = [...pm, ...pm.map((m) => m + 12)].sort((x, y) => x - y), pat = S.soft ? [0, 2, 4, 3, 5, 3, 2, 1] : S.dark ? [0, 0, 3, 0, 1, 0, 4, 0] : [0, 2, 4, 5, 3, 4, 2, 1]; for (let i = 0; i < st; i++) add(arpN(up[pat[i % 8] % up.length] + 12), t0 + i * d, (S.soft ? 0.2 : 0.2) * (i % 4 ? 0.75 : 1), i % 2 ? 0.7 : -0.7, 0.4, 0.5, pu); } await rest();
                if (has("l") && lead.length) { let q = 0; for (const x of lead[ci % lead.length]) { const d = x.l * spb, t = t0 + q * spb; q += x.l; if (x.n === "-" || !d) continue; const m = midi(x.n) + key; add(leadN(m, d), t, S.soft ? 0.2 : 0.17, 0, 0.45, 0.35); if (has("h")) { const cs = c.n.slice(0, 3).map((y) => (c.r + key + y + 120) % 12); let h = m - 3; while (!cs.includes((h + 120) % 12)) h--; add(leadN(h, d), t, 0.09, 0.5, 0.45, 0.25); } await rest(); } }
            }
            // 울림 · 메아리 · 눌러 다지기만 오디오 처리기에 맡긴다
            const oc = new OfflineAudioContext(2, N, SR), G = (v, to) => { const g = oc.createGain(); g.gain.value = v; g.connect(to); return g; }, P = (p, to) => { const q = oc.createStereoPanner(); q.pan.value = p; q.connect(to); return q; }, play = (chs2, to) => { const bf = oc.createBuffer(chs2.length, N, SR); chs2.forEach((d, i) => bf.getChannelData(i).set(d)); const s = oc.createBufferSource(); s.buffer = bf; s.connect(to); s.start(); };
            const comp = oc.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.006; comp.release.value = 0.16; const air = oc.createBiquadFilter(), lowS = oc.createBiquadFilter(); air.type = "highshelf"; air.frequency.value = 2600; air.gain.value = 5; lowS.type = "highpass"; lowS.frequency.value = 38; comp.connect(air); air.connect(lowS); lowS.connect(oc.destination);
            const cv = oc.createConvolver(), hp = oc.createBiquadFilter(); cv.buffer = impulse(oc, 2.2, 0.5); hp.type = "highpass"; hp.frequency.value = 240; hp.connect(cv); cv.connect(G(S.soft ? 1.3 : 0.9, comp)); await rest();
            const dl = oc.createDelay(2), dr = oc.createDelay(2); dl.delayTime.value = spb * 0.75; dr.delayTime.value = spb * 0.5; dl.connect(dr); dr.connect(G(0.36, dl)); dl.connect(P(-0.65, comp)); dr.connect(P(0.65, comp));
            play([mixL, mixR], comp); await rest(); play([sRev], hp); play([sDly], dl); await rest();
            const R = await oc.startRendering(), res = my.createBuffer(2, n, SR); let e = 0; tk = performance.now();
            for (let c = 0; c < 2; c++) { const s = R.getChannelData(c), d = res.getChannelData(c); d.set(s.subarray(0, n)); for (let i = n; i < s.length; i++) d[i - n] += s[i]; for (let i = 0; i < n; i += 97) e += d[i] * d[i]; await rest(); }
            const k = 0.13 / (Math.sqrt(e / (2 * n / 97)) || 1); for (let c = 0; c < 2; c++) { const d = res.getChannelData(c); for (let i = 0; i < n; i++) { const x = d[i] * k; d[i] = Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.35 * Math.tanh((Math.abs(x) - 0.6) / 0.35)); if ((i & 262143) === 0) await rest(); } }
            return res;
        }
        function get(id) { if (!songs.has(id)) { const [n, k] = id.split(":"); while (songs.size > 2) { const old = [...songs.keys()].find((q) => q !== want && !(cur && cur.id === q) && q !== "menu:0"); if (!old) break; songs.delete(old); } const p = (making || Promise.resolve()).then(() => bake(n, Number(k))); making = p.catch(() => {}); songs.set(id, p); } return songs.get(id); }   // 한 번에 한 곡씩만 굽고 3곡까지만 기억
        function fadeCur(s) { if (!cur) return; const q = cur, n = ac.currentTime; q.g.gain.cancelScheduledValues(n); q.g.gain.setTargetAtTime(0, n, s / 3); q.src.stop(n + s * 2); cur = null; }
        function music(id, fade = 0.9) {
            if (!on || id === want) return; want = id; if (!id) { fadeCur(fade); return; }   // 다음 곡이 준비될 때까지 지금 곡을 이어 간다
            get(id).then((b) => { if (!on || want !== id || (cur && cur.id === id)) return; fadeCur(fade); const src = ac.createBufferSource(), g = ac.createGain(); src.buffer = b; src.loop = true; const n = ac.currentTime + 0.05; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(1, n + (id[0] === "m" ? 1.5 : 0.08)); src.connect(g); g.connect(duck); src.start(n); cur = { id, src, g }; }).catch((e) => console.warn("배경음 준비 실패", e));
        }
        // ---- 효과음 내기  o: { v 크기, r 빠르기, p 난 곳, w 울림 }
        const last = {};
        function fx(name, o = {}) {
            if (!on || !buf[name] || ac.state !== "running") return; const n = ac.currentTime; if (n - (last[name] || -1) < (o.gap || 0.03)) return; last[name] = n;
            let v = o.v === undefined ? 0.5 : o.v, pn = 0, cut = 0, dly = 0, send = o.w || 0;
            if (o.p && lis) { const d = V.sub(o.p, lis.p), l = V.len(d); v *= Math.min(1.1, 1 / (1 + Math.max(0, l - 60) / 230)); if (v < 0.012) return; pn = clamp(V.dot(d, lis.r) / Math.max(l, 30), -0.85, 0.85); cut = 17000 / (1 + l / 170); dly = Math.min(0.35, l / 1600); send *= 1 + Math.min(1.5, l / 400); }
            const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buf[name]; s.playbackRate.value = (o.r || 1) * (1 + (o.j === undefined ? 0.04 : o.j) * rnd()); g.gain.value = v; let h = s;
            if (cut) { const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = Math.max(400, cut); h.connect(f); h = f; } h.connect(g); let e = g; if (pn) { const q = ac.createStereoPanner(); q.pan.value = pn; g.connect(q); e = q; } e.connect(bFx); if (send) { const w = ac.createGain(); w.gain.value = send; e.connect(w); w.connect(rev); }
            s.start(n + dly); if (o.duck) { duck.gain.cancelScheduledValues(n); duck.gain.setTargetAtTime(1 - o.duck, n + dly, 0.02); duck.gain.setTargetAtTime(1, n + dly + 0.25, 0.35); }
        }
        // ---- 엔진 · 바람 · 옆을 지나는 기체
        function engine() {
            const src = (b, to) => { const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.connect(to); s.start(); return s; }, G = (to) => { const g = ac.createGain(); g.gain.value = 0; g.connect(to); return g; }, F = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
            const hull = F("lowpass", 6000, 0.5, bEng), gr = G(hull), gt = G(hull), gb = G(hull), gw = G(bEng), wf = F("bandpass", 700, 0.6, gw), np = ac.createStereoPanner(); np.connect(bEng); const gn = G(np), nf = F("lowpass", 2400, 0.7, gn);
            eng = { hull, gr, gt, gb, gw, wf, np, gn, r: src(buf.rumble, gr), tb: src(buf.turb, gt), b: src(buf.burn, gb), w: src(buf.hiss, wf), n1: src(buf.turb, nf), n2: src(buf.hiss, nf) };
        }
        let lastD = 0, lowT = 0;
        function step(q, dt) {   // 매 프레임: q { live, p, F, v 속도, base 순항 속도, burn, alt, cam, near:[{p}], shield, song, tint 기체 }
            if (!on) return; lastStep = performance.now(); idle = 0; if (slept) { slept = false; ac.resume(); }
            const n = ac.currentTime, set = (a, x, k = 0.08) => a.setTargetAtTime(x, n, k), mu = Chip.isMuted() ? 0 : 1; if (muteG !== mu) { muteG = mu; set(out.gain, mu, 0.03); }
            lis = { p: q.p, r: q.F ? q.F.r0 || q.F.r : [1, 0, 0] }; music(q.song); if (!eng) return;
            const k = q.live ? 1 : 0, x = clamp(q.v / q.base, 0, 2.2), in1 = q.cam === 1; set(eng.hull.frequency, in1 ? 1300 : q.tun ? 3200 : 6500, 0.15);
            set(eng.gr.gain, k * (0.2 + 0.14 * x)); set(eng.r.playbackRate, 0.75 + 0.35 * x); set(eng.gt.gain, k * (0.045 + 0.05 * x)); set(eng.tb.playbackRate, (0.5 + 0.55 * x) * q.pitch, 0.18);
            set(eng.gb.gain, k * (q.burn ? 0.42 : 0), q.burn ? 0.05 : 0.16); set(eng.b.playbackRate, 0.85 + 0.2 * x); const low = q.alt < 40 ? 1 - q.alt / 40 : 0;
            set(eng.gw.gain, k * (0.05 + 0.13 * x * x + 0.16 * low) * (in1 ? 0.55 : 1)); set(eng.wf.frequency, 350 + 620 * x + 500 * low);
            let b = null, bd = 260; for (const r of q.near || []) { const d = V.len(V.sub(r, q.p)); if (d < bd) { bd = d; b = r; } }
            if (b && k && dt > 0) { const a = clamp((lastD - bd) / dt / 900, -0.22, 0.22), d = V.sub(b, q.p); lastD = bd; const c = 1 - bd / 260; set(eng.gn.gain, 0.3 * c * c, 0.06); set(eng.np.pan, clamp(V.dot(d, lis.r) / Math.max(bd, 20), -0.9, 0.9), 0.05); set(eng.n1.playbackRate, 1.25 * (1 + a), 0.08); set(eng.n2.playbackRate, 0.8 * (1 + a), 0.08); } else { lastD = 260; set(eng.gn.gain, 0, 0.1); }
            if (k && q.shield < 30) { lowT -= dt; if (lowT <= 0) { lowT = 2.4; fx("warn", { v: 0.14, j: 0 }); } } else lowT = 0;
        }
        const wake = () => { if (on && ac.state === "suspended" && !slept) ac.resume(); };
        function vols() { if (!ac) return; const n = ac.currentTime; bMus.gain.setTargetAtTime(VOL[vm] * 0.62, n, 0.04); for (const [g, k] of [[bFx, 1], [bEng, 0.62]]) g.gain.setTargetAtTime(VOL[ve] * k, n, 0.04); }
        function start(o) {
            vm = o.vm; ve = o.ve; if (on) return; try { ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" }); } catch { return; } on = true; want = ""; cur = null; slept = false; muteG = -1; lastStep = performance.now();
            try {   // 소리 준비에 실패해도 게임은 켜져야 한다
            const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; }, lim = ac.createDynamicsCompressor(); lim.threshold.value = -7; lim.knee.value = 5; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.14; lim.connect(G(0.85, ac.destination));
            out = G(0, lim); bMus = G(0, out); duck = G(1, bMus); bFx = G(0, out); bEng = G(0, out); rev = ac.createConvolver(); rev.buffer = impulse(ac, 1.8, 0.42); rev.connect(bFx); vols();
            const my = ac, jobs = [...["nav", "ok", "no", "beep", "go"], ...Object.keys(FX)].filter((x, i, a) => a.indexOf(x) === i).map((k) => () => { if (!buf[k]) buf[k] = toBuf(mk(FX[k][0], FX[k][1])); }); for (const k of Object.keys(LP)) jobs.push(() => { if (!buf[k]) buf[k] = toBuf(LP[k]()); }); jobs.push(engine);
            const run = () => { if (!on || ac !== my) return; const j = jobs.shift(); if (!j) return; j(); setTimeout(run, 0); }; run();   // 조금씩 나눠 만들어 화면이 멈추지 않게
            for (const e of ["pointerdown", "touchend", "keydown", "click"]) window.addEventListener(e, wake, true);
            wd = setInterval(() => { if (performance.now() - lastStep < 500) { idle = 0; return; } if (++idle === 2 && ac.state === "running") { slept = true; ac.suspend(); } }, 400);   // 화면이 멈추면(다른 탭 · 일시정지) 소리도 멈춘다
            } catch (e) { console.warn("소리 준비 실패", e); stop(); }
        }
        function stop() { if (!on) return; on = false; clearInterval(wd); for (const e of ["pointerdown", "touchend", "keydown", "click"]) window.removeEventListener(e, wake, true); try { ac.close(); } catch { /* 무시 */ } songs.clear(); making = null; cur = null; eng = null; ac = null; }
        return { playing: () => !!cur, start, stop, step, fx, preload: (id) => { if (on) get(id).catch(() => {}); }, set: (a, b) => { vm = a; ve = b; vols(); }, VNAME, _t: { FX, LP, mk, bake, SONG, get ac() { return ac; }, get cur() { return cur && cur.id; }, get eng() { return eng; }, get ready() { return Object.keys(buf).length; } } };
    })();
    function persp(fy, asp, n, f) { const t = 1 / Math.tan(fy / 2), m = new Float32Array(16); m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = (2 * f * n) / (n - f); return m; }
    function lookAt(e, c, up) {
        const z = V.norm(V.sub(e, c)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
        return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]);
    }
    function mmul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
    function invert(m) {
        const o = new Float32Array(16), [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15] = m;
        const b0 = a0 * a5 - a1 * a4, b1 = a0 * a6 - a2 * a4, b2 = a0 * a7 - a3 * a4, b3 = a1 * a6 - a2 * a5, b4 = a1 * a7 - a3 * a5, b5 = a2 * a7 - a3 * a6;
        const b6 = a8 * a13 - a9 * a12, b7 = a8 * a14 - a10 * a12, b8 = a8 * a15 - a11 * a12, b9 = a9 * a14 - a10 * a13, b10 = a9 * a15 - a11 * a13, b11 = a10 * a15 - a11 * a14;
        const d = 1 / (b0 * b11 - b1 * b10 + b2 * b9 + b3 * b8 - b4 * b7 + b5 * b6);
        o[0] = (a5 * b11 - a6 * b10 + a7 * b9) * d; o[1] = (a2 * b10 - a1 * b11 - a3 * b9) * d; o[2] = (a13 * b5 - a14 * b4 + a15 * b3) * d; o[3] = (a10 * b4 - a9 * b5 - a11 * b3) * d;
        o[4] = (a6 * b8 - a4 * b11 - a7 * b7) * d; o[5] = (a0 * b11 - a2 * b8 + a3 * b7) * d; o[6] = (a14 * b2 - a12 * b5 - a15 * b1) * d; o[7] = (a8 * b5 - a10 * b2 + a11 * b1) * d;
        o[8] = (a4 * b10 - a5 * b8 + a7 * b6) * d; o[9] = (a1 * b8 - a0 * b10 - a3 * b6) * d; o[10] = (a12 * b4 - a13 * b2 + a15 * b0) * d; o[11] = (a9 * b2 - a8 * b4 - a11 * b0) * d;
        o[12] = (a5 * b7 - a4 * b9 - a6 * b6) * d; o[13] = (a0 * b9 - a1 * b7 + a2 * b6) * d; o[14] = (a13 * b1 - a12 * b3 - a14 * b0) * d; o[15] = (a8 * b3 - a9 * b1 + a10 * b0) * d;
        return o;
    }
    // 방향(r, u, f) · 위치 · 크기로 모델 행렬 만들기 (모델의 -z 가 앞)
    const model = (r, u, f, p, s = 1, sz = s) => new Float32Array([r[0] * s, r[1] * s, r[2] * s, 0, u[0] * s, u[1] * s, u[2] * s, 0, -f[0] * sz, -f[1] * sz, -f[2] * sz, 0, p[0], p[1], p[2], 1]);
    const modelS = (r, u, f, p, sx, sy, sz) => new Float32Array([r[0] * sx, r[1] * sx, r[2] * sx, 0, u[0] * sy, u[1] * sy, u[2] * sy, 0, -f[0] * sz, -f[1] * sz, -f[2] * sz, 0, p[0], p[1], p[2], 1]);
    function basis(f) { let r = V.cross(f, [0, 1, 0]); if (V.len(r) < 1e-3) r = [1, 0, 0]; r = V.norm(r); return { r, u: V.cross(r, f), f }; }

    // ---------------------------------------------------------------- 노이즈 (value noise · fbm)
    function h2(i, j) { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
    function vn(x, z) {
        const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
        const a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1);
        return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
    }
    function fbm(x, z, o = 5) { let s = 0, a = 0.5, n = 0; for (let k = 0; k < o; k++) { s += vn(x, z) * a; n += a; x *= 2.03; z *= 2.03; a *= 0.5; } return s / n; }
    function ridge(x, z) { let s = 0, a = 0.5, n = 0; for (let k = 0; k < 5; k++) { const v = 1 - Math.abs(vn(x, z) * 2 - 1); s += v * v * a; n += a; x *= 2.1; z *= 2.1; a *= 0.5; } return s / n; }
    const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

    // ---------------------------------------------------------------- 행성 (색 · 지형 성격)
    const PAGE = { n: "home", at: 0 };   // 화면 크기가 바뀌어 다시 열릴 때 보던 메뉴를 기억
    const THEMES = [
        { name: "노을 행성 아우라", hor: [0.98, 0.72, 0.55], mid: [0.82, 0.55, 0.72], top: [0.33, 0.36, 0.72], fog: [0.96, 0.72, 0.6], amb: [0.44, 0.38, 0.6], sunc: [1, 0.8, 0.6], sun: [-0.55, 0.24, -0.8],
            sh: "#6fe0d6", mid2: "#2fb4c8", deep: "#246aa8", lava: 0, sand: "#f0d09a", land: ["#e8763a", "#d4503c", "#f0b24a", "#79b25c", "#5a9a56", "#e89a4a"], rock: ["#8c6a5c", "#6f5a5e"], snow: "#f6f1f7",
            bld: ["#3f4c80", "#56659a", "#7080b0", "#8d9abd", "#5d4f80", "#a9b6d2", "#4a6a8e"], asph: ["#5f627c", "#6d7090"], tree: ["#e8763a", "#d4503c", "#f0b24a", "#79b25c", "#5a9a56", "#e89a4a"], cloud: ["#fff3f2", "#f8d6dc"],
            coast: 470, mt: 1, drone: [1, 1, 1], tube: ["#2a2440", "#342b52"], strip: ["#7fe3f0", "#ff7eb6"] },
        { name: "설원 행성 알페아", hor: [1.0, 0.86, 0.74], mid: [0.66, 0.76, 0.93], top: [0.3, 0.42, 0.78], fog: [0.86, 0.9, 0.98], amb: [0.42, 0.52, 0.82], sunc: [1, 0.84, 0.62], sun: [0.5, 0.26, -0.82],
            sh: "#86eee2", mid2: "#2fbcc2", deep: "#1f6e9a", lava: 0, sand: "#dfe6ee", land: ["#f4f6fb", "#e6ecf5", "#dce5f0", "#eef2f8", "#d0dbe8", "#f8f9fc"], rock: ["#8a8f9c", "#6e7482"], snow: "#ffffff",
            bld: ["#8a5a3a", "#a87a52", "#e8e0d0", "#6a4a32"], asph: ["#8796b0", "#95a4bd"], tree: ["#2f4a3a", "#3a5a44", "#24402f", "#2a4636"], cloud: ["#ffffff", "#e8eef8"],
            coast: 900, mt: 1.0, drone: [0.6, 1.1, 1.3], tube: ["#22364a", "#2a4560"], strip: ["#bff6ff", "#7fa8ff"], alpine: true },
        { name: "밀림 행성 베르단", hor: [0.9, 0.95, 0.8], mid: [0.55, 0.78, 0.85], top: [0.25, 0.5, 0.85], fog: [0.75, 0.88, 0.8], amb: [0.4, 0.5, 0.44], sunc: [1, 0.95, 0.8], sun: [0.4, 0.5, -0.75],
            sh: "#7fe0c0", mid2: "#2aa090", deep: "#1a6070", lava: 0, sand: "#d8c890", land: ["#3f8a3a", "#4fa040", "#2f7a34", "#6ab04a", "#3a7040", "#5a9a3a"], rock: ["#6a6a50", "#5a5a48"], snow: "#e8f0e0",
            bld: ["#8a7a5a", "#a09070", "#6a6048", "#c0b090"], asph: ["#5a5a50", "#666658"], tree: ["#2f6a2a", "#3a8030", "#255a28", "#4a9038", "#1f5024"], cloud: ["#ffffff", "#e8f4ee"],
            coast: 650, mt: 0.8, drone: [1, 1.2, 0.8], tube: ["#1e2a20", "#28382a"], strip: ["#b8ff7a", "#ffe27a"], noCity: 1, treeN: 2.2, treeK: "round", treeMax: 230 },
        { name: "사막 행성 두네아", hor: [1, 0.85, 0.62], mid: [0.95, 0.7, 0.5], top: [0.45, 0.55, 0.85], fog: [0.98, 0.84, 0.66], amb: [0.55, 0.45, 0.38], sunc: [1, 0.9, 0.7], sun: [-0.3, 0.45, -0.85],
            sh: "#8ae8d8", mid2: "#3ab8b0", deep: "#2a7a90", lava: 0, sand: "#f0d8a0", land: ["#e8c088", "#dcb078", "#f0cc98", "#d4a46c", "#e4b880", "#c89860"], rock: ["#b0704a", "#985c40"], snow: "#f4e0c0",
            bld: ["#d8b890", "#c0a078", "#e8d0a8", "#a88860"], asph: ["#9a8468", "#a89074"], tree: ["#5a8a4a", "#6a9a52", "#4a7a40"], cloud: ["#fff8ee", "#f8e8d8"],
            coast: 1500, mt: 0.7, drone: [1.3, 1, 0.7], tube: ["#3a2a1a", "#4a3622"], strip: ["#ffd479", "#ff9a4a"], noCity: 1, treeN: 0.12, treeK: "cactus", dune: 1, mesa: 1, tuft: 0.3 },
        { name: "바다 행성 아쿠아리스", hor: [0.85, 0.95, 1], mid: [0.5, 0.78, 0.98], top: [0.2, 0.45, 0.9], fog: [0.78, 0.9, 0.98], amb: [0.45, 0.52, 0.65], sunc: [1, 0.96, 0.85], sun: [0.2, 0.55, -0.8],
            sh: "#8af4ff", mid2: "#2ac0e0", deep: "#1060b0", lava: 0, sand: "#f8eac0", land: ["#5ab860", "#6ac868", "#4aa858", "#7ad070", "#58b050"], rock: ["#8a8070", "#7a7060"], snow: "#ffffff",
            bld: ["#f0f0f0", "#d8e8f0", "#a8c8e0", "#ffe0c0"], asph: ["#8a8a90", "#96969c"], tree: ["#3a9a40", "#4ab048", "#2f8a3a", "#5ac050"], cloud: ["#ffffff", "#eef6ff"],
            coast: -1200, mt: 0.9, drone: [0.8, 1.1, 1.3], tube: ["#1a2a40", "#22364e"], strip: ["#8af4ff", "#ffe27a"], treeN: 1.4, treeK: "palm" },
        { name: "단풍 행성 아케르", hor: [0.95, 0.92, 0.85], mid: [0.7, 0.8, 0.92], top: [0.35, 0.52, 0.85], fog: [0.86, 0.88, 0.86], amb: [0.48, 0.46, 0.44], sunc: [1, 0.9, 0.72], sun: [-0.5, 0.35, -0.8],
            sh: "#7fd8e0", mid2: "#2a9ab0", deep: "#1a5a88", lava: 0, sand: "#d8d0b0", land: ["#b8c890", "#a8c080", "#c8d098", "#98b070", "#c0c888"], rock: ["#7a7068", "#68605a"], snow: "#f4f4f0",
            bld: ["#8a5a3a", "#a8784a", "#e8dcc8", "#6a4a32"], asph: ["#6a6660", "#76726c"], tree: ["#e8a020", "#f0c030", "#d87818", "#c85a18", "#2f4a30", "#3a5a34", "#e8b838"], cloud: ["#ffffff", "#f0eee8"],
            coast: 900, mt: 1.25, drone: [1.2, 1, 0.8], tube: ["#2a2018", "#382a20"], strip: ["#ffb86b", "#ffe27a"], noCity: 1, treeN: 2.0, treeK: "pine", treeMax: 260 },
        { name: "늪 행성 모라스", hor: [0.7, 0.75, 0.55], mid: [0.45, 0.52, 0.42], top: [0.2, 0.25, 0.25], fog: [0.55, 0.6, 0.45], amb: [0.38, 0.42, 0.32], sunc: [0.95, 0.95, 0.7], sun: [0.3, 0.3, -0.9],
            sh: "#a8e060", mid2: "#6aa030", deep: "#3a6020", lava: 0, sand: "#6a6040", land: ["#4a5a30", "#3a4a28", "#56683a", "#445030", "#5a6a3a"], rock: ["#4a4438", "#3a362e"], snow: "#8a9070",
            bld: ["#4a4a3a", "#5a5a44", "#3a3a30", "#6a6048"], asph: ["#3a3a30", "#44443a"], tree: ["#2a3a20", "#3a4a26", "#4a5a2a", "#5a4a30"], cloud: ["#9aa088", "#b0b49c"],
            coast: 300, mt: 0.6, drone: [0.9, 1.3, 0.6], tube: ["#1a2414", "#222e1a"], strip: ["#c8ff6a", "#ffe27a"], noCity: 1, treeN: 1.8, treeK: "round" },
        { name: "수정 행성 프리즘", hor: [0.75, 0.7, 0.98], mid: [0.5, 0.45, 0.85], top: [0.18, 0.14, 0.45], fog: [0.62, 0.58, 0.88], amb: [0.48, 0.42, 0.7], sunc: [0.85, 0.85, 1], sun: [0.5, 0.3, -0.8],
            sh: "#c8a8ff", mid2: "#8a6ae8", deep: "#4a3ab0", lava: 0, sand: "#d8c8f0", land: ["#8a7ab8", "#7a6aa8", "#9a8ac8", "#6a5a98", "#a898d0"], rock: ["#4a4070", "#5a4a80"], snow: "#e8e0ff",
            bld: ["#5a4a8a", "#6a5aa0", "#8a7ac0", "#4a3a70"], asph: ["#4a4060", "#544a6c"], tree: ["#7fe3f0", "#ff7eb6", "#b58cff", "#a8f0ff"], cloud: ["#f0e8ff", "#d8ccf8"],
            coast: 800, mt: 1.3, drone: [1.3, 0.9, 1.4], tube: ["#241a40", "#30224e"], strip: ["#7fe3f0", "#ff7eb6"], noCity: 1, treeN: 0.8, treeK: "spike", treeGlow: 1, treeMax: 300 },
        { name: "밤 행성 녹투르나", hor: [0.25, 0.2, 0.45], mid: [0.1, 0.1, 0.28], top: [0.03, 0.03, 0.12], fog: [0.12, 0.1, 0.25], amb: [0.25, 0.25, 0.42], sunc: [0.6, 0.65, 1], sun: [0.3, 0.6, -0.7],
            sh: "#3a8ab0", mid2: "#1a4a80", deep: "#0a2050", lava: 0, sand: "#4a4a60", land: ["#2a3a48", "#24323e", "#304252", "#283848"], rock: ["#2a2a3a", "#343448"], snow: "#a8b0d0",
            bld: ["#3a3a60", "#4a3a70", "#2a4a70", "#5a3a6a"], asph: ["#1a1a28", "#22222e"], tree: ["#1a2a30", "#223438", "#1e3038"], cloud: ["#3a3a5a", "#4a4a6a"],
            coast: 470, mt: 1, drone: [1.3, 0.8, 1.4], tube: ["#14102a", "#1c1636"], strip: ["#ff7eb6", "#7fe3f0"], treeN: 1, treeK: "pine" },
        { name: "화산 행성 이그니스", hor: [0.92, 0.46, 0.3], mid: [0.56, 0.25, 0.3], top: [0.17, 0.1, 0.2], fog: [0.62, 0.33, 0.28], amb: [0.46, 0.3, 0.36], sunc: [1, 0.62, 0.42], sun: [0.3, 0.2, -0.93],
            sh: "#ffb347", mid2: "#ff7a2a", deep: "#d94a1a", lava: 1, sand: "#4a3a3a", land: ["#3a2f35", "#4a3a3e", "#2e2630", "#5a4038", "#6b4a3a", "#3f3236"], rock: ["#2a2228", "#3b2e30"], snow: "#8a7a78",
            bld: ["#4a3040", "#5e3a48", "#3a2a36", "#6a4050"], asph: ["#2e2a30", "#38323a"], tree: ["#2a2228", "#4a3530", "#3a2a2a"], cloud: ["#5a4a52", "#6e5560"],
            coast: 250, mt: 1.15, drone: [1.4, 0.7, 0.7], tube: ["#3a2020", "#4a2826"], strip: ["#ffb86b", "#ff6b81"] },
    ];
    // 고화질 빛 설정 (행성 순서대로): night 불빛 · sunK 햇빛 · skyK 하늘 밝기 · exp 노출 · fogD 안개 거리
    [{ night: 0.35, sunK: 3.1, exp: 1.02, cloudA: 0.75 }, { sunK: 2.6, exp: 0.95, snowH: 120 }, { sunK: 2.7, fogD: 3300 }, { sunK: 3, exp: 0.92, noTree: 1, snowH: 9999, cloudA: 0.55 }, { sunK: 3, fogD: 4600, lowK: "bush" }, { sunK: 3.1, fogD: 3700 },
        { sunK: 1.7, exp: 1.25, fogD: 1700, lowK: "bush", snowH: 9999 }, { night: 0.45, sunK: 2.2, exp: 1.2, cloudA: 0.6 }, { night: 1, sunK: 1.1, skyK: 1.3, exp: 2.1, cloudA: 0.5 }, { night: 0.7, sunK: 2.5, exp: 1.3, fogD: 2600, snowH: 9999 }].forEach((o, i) => Object.assign(THEMES[i], o));
    // 미션 (목표 종류: cp 체크포인트 · base 기지 파괴 · kill 드론 처치 · tunnel 터널 통과 · boss 보스 · exit 탈출)
    const MISSIONS = [
        { p: 0, name: "첫 비행", goals: ["cp", "cp", "kill:4", "cp", "exit"] },
        { p: 0, name: "지하 통로", goals: ["cp", "base", "tunnel", "exit"] },
        { p: 0, name: "노을의 수호자", goals: ["base", "base", "boss", "exit"] },
        { p: 1, name: "알프스 정찰", goals: ["cp@arch", "cp", "cp", "kill:4", "exit"] },
        { p: 1, name: "빙하 아래", goals: ["tunnel", "base", "base", "exit"] },
        { p: 1, name: "설원 요새", goals: ["kill:6", "base", "boss", "exit"] },
        { p: 2, name: "밀림 정찰", goals: ["cp", "cp", "kill:5", "cp", "exit"] },
        { p: 2, name: "덩굴 아래 터널", goals: ["base", "tunnel", "cp", "exit"] },
        { p: 2, name: "밀림의 왕", goals: ["base", "kill:6", "boss", "exit"] },
        { p: 3, name: "모래 폭풍", goals: ["cp", "cp", "base", "exit"] },
        { p: 3, name: "메사 협곡", goals: ["cp", "tunnel", "kill:6", "exit"] },
        { p: 3, name: "사막의 전갈", goals: ["base", "base", "boss", "exit"] },
        { p: 4, name: "산호 섬", goals: ["cp", "kill:5", "cp", "exit"] },
        { p: 4, name: "해상 기지", goals: ["base", "base", "cp", "exit"] },
        { p: 4, name: "심해의 그림자", goals: ["tunnel", "base", "boss", "exit"] },
        { p: 5, name: "단풍 계곡", goals: ["cp", "cp", "cp", "kill:6", "exit"] },
        { p: 5, name: "숲속 요새", goals: ["base", "tunnel", "base", "exit"] },
        { p: 5, name: "가을의 파수꾼", goals: ["kill:8", "base", "boss", "exit"] },
        { p: 6, name: "안개 늪", goals: ["cp", "kill:6", "base", "exit"] },
        { p: 6, name: "썩은 뿌리", goals: ["tunnel", "kill:8", "cp", "exit"] },
        { p: 6, name: "늪의 군주", goals: ["base", "tunnel", "boss", "exit"] },
        { p: 7, name: "빛의 숲", goals: ["cp", "cp", "base", "kill:6", "exit"] },
        { p: 7, name: "수정 동굴", goals: ["tunnel", "base", "base", "exit"] },
        { p: 7, name: "프리즘 코어", goals: ["base", "kill:8", "boss", "exit"] },
        { p: 8, name: "네온 도시", goals: ["cp", "kill:6", "cp", "exit"] },
        { p: 8, name: "어둠의 통로", goals: ["base", "tunnel", "kill:8", "exit"] },
        { p: 8, name: "그림자 함대", goals: ["base", "base", "boss", "exit"] },
        { p: 9, name: "용암 지대", goals: ["base", "base", "cp", "exit"] },
        { p: 9, name: "불의 동굴", goals: ["tunnel", "base", "kill:8", "exit"] },
        { p: 9, name: "마지막 결전", goals: ["base", "tunnel", "base", "boss", "exit"] },
    ];
    // 경주 코스 (행성마다 1개 · 3바퀴 · 링을 차례로 통과)
    const COURSES = [
        { p: 0, name: "해안 질주", lo: 26, low: [0.4, 0.55] }, { p: 1, name: "알프스 루프", lo: 30 }, { p: 2, name: "강줄기 협곡", lo: 24, low: [0.45, 0.6] }, { p: 3, name: "메사 슬라롬", lo: 28 }, { p: 4, name: "산호초 순환", lo: 18, low: [0.2, 0.5] },
        { p: 5, name: "단풍 협곡", lo: 26, low: [0.7, 0.82] }, { p: 6, name: "안개 수로", lo: 20, low: [0.5, 0.75] }, { p: 7, name: "수정 회랑", lo: 30 }, { p: 8, name: "네온 서킷", lo: 26 }, { p: 9, name: "용암 강", lo: 30, low: [0.4, 0.52] },
    ];
    // 경쟁기 6대: v 평균 속도(금메달 기준 ≈ 200) · lane 길 가운데에서 벗어난 자리[옆, 위] · mesh 고화질 모양 · tint/wing 픽셀 화면용
    const RIVALS = [
        { name: "블레이즈", v: 207, lane: [0, 7], col: "#ff5a4a", tint: [1.35, 0.55, 0.45], wing: 0.85, mesh: { W: "#d8322c", G2: "#5a1a1c", PK: "#ffd23a", len: 1.15, fat: 0.92, w: [-5.6, 5, 7.6, 4.2, 7.9, 5.4], hstab: false, tail: "twin", arm: false } },
        { name: "볼트", v: 198, lane: [-13, 2], col: "#ffd23a", tint: [1.4, 1.2, 0.35], wing: 1, mesh: { W: "#f2c21e", G2: "#3a3a40", PK: "#22242c", len: 0.95, w: [0.4, 5, 10.2, -3.2, 10.4, -1.2], canard: true, hstab: false, tail: "twin", arm: false } },
        { name: "세이버", v: 187, lane: [13, 2], col: "#5aa8ff", tint: [0.45, 0.75, 1.5], wing: 0.95, mesh: { W: "#2f6fd0", G2: "#c8d4e4", PK: "#ffffff", len: 1, w: [-3, 3, 9.4, 4.6, 9.7, 6.4], canard: false, tail: "single", eng: 1 } },
        { name: "나이트", v: 176, lane: [-7, -6], col: "#b48cff", tint: [0.5, 0.42, 0.65], wing: 1.15, mesh: { W: "#34323e", G2: "#201f28", PK: "#a46bff", len: 0.82, fat: 1.25, w: [-6.4, 5.4, 11, 3.6, 11.2, 5], canard: false, hstab: false, tail: "vee", arm: false } },
        { name: "호크", v: 165, lane: [7, -6], col: "#7ee08a", tint: [0.55, 1.05, 0.55], wing: 1.1, mesh: { W: "#5c7a4a", G2: "#a8b094", PK: "#ff9a3a", len: 0.9, fat: 1.1, w: [-2.2, 2.6, 11.4, 0.4, 11.5, 2.4], canard: false, tail: "single", eng: 1 } },
        { name: "코멧", v: 154, lane: [0, -2], col: "#6ff0ea", tint: [0.6, 1.3, 1.3], wing: 0.9, mesh: { W: "#e8f4f4", G2: "#7ab8bc", PK: "#12b8b0", len: 1.05, w: [-4.8, 5.2, 8.6, 5.4, 8.8, 7], canard: true, hstab: false, tail: "vee", eng: 1, arm: false } },
    ];
    const LAPS = 3, RACE_KEY = "game.skyflight.race2";
    let CARVE = null;   // 경주 코스: 길을 따라 산을 깎아 협곡을 만든다 (미션 모드는 null)
    function makeCarve(pts) {   // pts: [[x, y, z] ...] 40 간격 — 가까운 점 찾기용 칸 나누기
        const G2 = new Map(), K = 200;
        for (const q of pts) { const k = Math.floor(q[0] / K) + "," + Math.floor(q[2] / K); if (!G2.has(k)) G2.set(k, []); G2.get(k).push(q); }
        return { near(x, z) { const gx = Math.floor(x / K), gz = Math.floor(z / K); let bd = 1e9, by = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = G2.get((gx + a) + "," + (gz + b)); if (L) for (const q of L) { const d = (q[0] - x) ** 2 + (q[2] - z) ** 2; if (d < bd) { bd = d; by = q[1]; } } } return bd < 1e9 ? { d: Math.sqrt(bd), y: by } : null; } };
    }
    let TH = THEMES[0], PADS = [];   // 지금 행성 · 평평하게 깎을 자리(기지 · 터널 입구/출구 · 탈출 지점)

    const CITIES = [{ x: -900, z: 420, r: 820 }, { x: -2500, z: -950, r: 480 }];
    // 설원 행성(알프스 계곡) 고정 배치: 호수 · 돌 고가교 · 마을 · 헬리패드 · 스키 리프트 (시작 자리 앞쪽)
    const ALP = { lake: { x: -900, z: 620, rx: 600, rz: 300 }, via: { x0: -1560, x1: -240, z: 620, y: 74 }, village: { x: -900, z: -80, r: 240 }, heli: { x: -360, z: 180, r: 80 }, liftA: [-1180, -330], liftB: [-1180, -1150] };
    const coastOf = (x, z) => z / S - TH.coast + (fbm(x * 0.0016 / S + 9, 3.3, 3) * 2 - 1) * 380;
    const cityMask = (x, z) => { if (TH.alpine || TH.noCity) return 0; let m = 0; for (const c of CITIES) m = Math.max(m, 1 - sstep(0.72, 1, Math.hypot(x - c.x, z - c.z) / c.r)); return m; };
    const cityOf = (x, z) => cityMask(x, z) * (coastOf(x, z) < -10 ? 1 : 0);
    function rawHeight(x, z) {
        const lx = x / S, lz = z / S;
        let h = fbm(x * 0.0022, z * 0.0022) * 45 - 4;
        const far = 0.35 + 0.85 * fbm(x * 0.00022 + 11, z * 0.00022 + 4, 3);
        const mt = Math.min(1, (sstep(-150, -1100, lz) * 0.95 + sstep(250, 1300, lx) * 0.75) * (Math.hypot(lx, lz) > 1500 ? far : 1) + Math.max(0, fbm(lx * 0.0012 + 7, lz * 0.0012) - 0.62) * 2.2);
        h += mt * ridge(x * 0.0012 + 5.2, z * 0.0012 + 1.7) * 520 * TH.mt;
        const cm = cityMask(x, z);
        h = h + (3 - h) * cm;
        const co = coastOf(x, z);
        if (co > 0) h = h + (-45 - h) * sstep(0, 230, co);
        if (co > 200) h += Math.max(0, fbm(x * 0.0035 + 3, z * 0.0035) - 0.58) * 360;
        if (TH.alpine) { const L = ALP.lake, d = Math.hypot((x - L.x) / L.rx, (z - L.z) / L.rz); if (d < 1.3) h = h + (-35 - h) * (1 - sstep(0.75, 1.3, d)); }   // 청록 호수
        if (TH.dune && h > 3) h += (Math.sin(x * 0.006 + fbm(x * 0.001, z * 0.001, 2) * 9) * 0.5 + 0.5) * 22 * sstep(3, 30, h);   // 모래 언덕
        if (TH.mesa && h > 50) { const q = h / 55, f = q - Math.floor(q); h = (Math.floor(q) + sstep(0.7, 0.95, f)) * 55; }   // 메사 (계단 절벽)
        if (CARVE) { const c = CARVE.near(x, z); if (c && c.d < 200) { const tg = c.y - 30; if (h > tg) h = tg + (h - tg) * sstep(55, 200, c.d); } }   // 경주 협곡
        return h;
    }
    function heightOf(x, z) {
        let h = rawHeight(x, z);
        for (const b of PADS) { if (b.sea) continue; const d = Math.hypot(x - b.x, z - b.z); if (d < b.r + 110) h = h + (b.y - h) * (1 - sstep(0.6, 1, d / (b.r + 110))); }
        return h;
    }
    const mkPad = (x, z, r) => { const h = rawHeight(x, z), sea = h < 6; return { x, z, r, sea, y: sea ? 16 : Math.min(320, Math.max(3, h)) }; };


    // ---------------------------------------------------------------- 메시 만들기 (위치3 · 법선3 · 색3 · 표시1 = 10개)
    //   표시(flag): 0 보통 · 1 창문 있는 벽 · 2 물(반짝임) · 3 스스로 빛남
    class MB {
        constructor() { this.a = []; }
        tri(p, q, r, c, f = 0) { const n = V.norm(V.cross(V.sub(q, p), V.sub(r, p))); for (const v of [p, q, r]) this.a.push(v[0], v[1], v[2], n[0], n[1], n[2], c[0], c[1], c[2], f); }
        quad(p, q, r, s, c, f = 0) { this.tri(p, q, r, c, f); this.tri(p, r, s, c, f); }
        box(x0, y0, z0, x1, y1, z1, c, f = 0, top = c) {
            const P = (x, y, z) => [x, y, z];
            this.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), top, 0);
            this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), c, f);
            this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), c, f);
            this.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), c, f);
            this.quad(P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), c, f);
            this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), c, 0);
        }
        up(gl) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.a), gl.STATIC_DRAW); return { b, n: this.a.length / 10 }; }
    }

    // ---------------------------------------------------------------- 셰이더

    // ---------------------------------------------------------------- 셰이더 (행성 색은 uniform 으로 받는다)
    const VS = `attribute vec3 aP,aN,aC;attribute float aF;uniform mat4 uVP,uM;varying vec3 vW,vN,vC;varying float vF;
void main(){vec4 w=uM*vec4(aP,1.);vW=w.xyz;vN=mat3(uM)*aN;vC=aC;vF=aF;gl_Position=uVP*w;}`;
    const FS = `precision highp float;varying vec3 vW,vN,vC;varying float vF;uniform vec3 uCam,uSun,uFog,uTint,uAmb,uSunC;uniform float uT,uEmis,uLava,uFogD;
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}float b4(vec2 a){return b2(.5*a)*.25+b2(a);}vec3 dith(vec3 c){return floor(c*14.+b4(gl_FragCoord.xy))/14.;}
void main(){vec3 n=normalize(vN);vec3 vv=normalize(uCam-vW);if(dot(n,vv)<0.)n=-n;vec3 c=vC*uTint;
float d=max(dot(n,uSun),0.);vec3 L=c*(uAmb+uSunC*d*1.1);
if(vF>.5&&vF<1.5&&abs(n.y)<.5&&vW.y>2.5){float u=(abs(n.x)>abs(n.z)?vW.z:vW.x)/3.4;float v=vW.y/4.;vec2 ce=floor(vec2(u,v));vec2 f=fract(vec2(u,v));
if(f.x>.22&&f.x<.72&&f.y>.3&&f.y<.78)L=hs(ce+floor(vW.xz/37.))>.48?vec3(1.,.84,.48):c*.3;}
if(vF>1.5&&vF<2.5){if(uLava>.5){float w=sin(vW.x*.03+uT*.8)*sin(vW.z*.025-uT*.6);L=mix(c,vec3(1.,.85,.35),.35+.35*w);if(hs(floor(vW.xz*.2)+floor(uT*3.))>.985)L=vec3(1.,1.,.7);}
else{float s=hs(floor(vW.xz*.28)+floor(uT*2.5));L*=.92+.08*sin(vW.x*.05+vW.z*.04+uT*1.6);if(s>.99)L=vec3(1.,.97,.9);}}
if(vF>2.5||uEmis>.5)L=c;
float ds=length(vW-uCam);float fg=1.-exp(-pow(ds/uFogD,2.));gl_FragColor=vec4(dith(mix(L,uFog,clamp(fg,0.,1.))),1.);}`;
    const SVS = `attribute vec2 aQ;varying vec2 vQ;void main(){vQ=aQ;gl_Position=vec4(aQ,.9999,1.);}`;
    const SFS = `precision highp float;varying vec2 vQ;uniform mat4 uInv;uniform vec3 uSun,uHor,uMid,uTop;float b2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}float b4(vec2 a){return b2(.5*a)*.25+b2(a);}vec3 dith(vec3 c){return floor(c*14.+b4(gl_FragCoord.xy))/14.;}
void main(){vec4 a=uInv*vec4(vQ,-1.,1.);vec4 b=uInv*vec4(vQ,1.,1.);vec3 d=normalize(b.xyz/b.w-a.xyz/a.w);float y=d.y;
vec3 c=y>0.?mix(mix(uHor,uMid,smoothstep(0.,.22,y)),uTop,smoothstep(.22,.75,y)):mix(uHor,uMid*.8,smoothstep(0.,-.3,y));
float s=max(dot(d,uSun),0.);c+=vec3(1.,.75,.45)*pow(s,40.)*.7;if(s>.9982)c=vec3(1.,.96,.82);
c+=step(.5,fract(atan(d.x-uSun.x,d.y-uSun.y)*5.))*pow(s,24.)*.05;gl_FragColor=vec4(dith(c),1.);}`;

    function prog(gl, vs, fs) {
        const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
        const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const U = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i); U[u.name] = gl.getUniformLocation(p, u.name); }
        const A = {}, m = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); for (let i = 0; i < m; i++) { const a = gl.getActiveAttrib(p, i); A[a.name] = gl.getAttribLocation(p, a.name); }
        return { p, U, A };
    }

    // ---------------------------------------------------------------- 세계 만들기

    // ---------------------------------------------------------------- 알프스 계곡 장식 (고가교 · 마을 · 도로 · 부두 · 리프트 · 슬라롬 깃발)
    function buildAlps(m, addGrid, H, rnd) {
        const gAt = (x, z) => { const gx = (x + HALF) / CELL, gz = (z + HALF) / CELL, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, h = (a, b) => Math.max(0, H[b * (N + 1) + a]); return fx > fz ? h(i, j) + (h(i + 1, j) - h(i, j)) * fx + (h(i + 1, j + 1) - h(i + 1, j)) * fz : h(i, j) + (h(i + 1, j + 1) - h(i, j + 1)) * fx + (h(i, j + 1) - h(i, j)) * fz; };
        const solid = (x0, y0, z0, x1, y1, z1, c, f = 0, top) => { m.box(x0, y0, z0, x1, y1, z1, c, f, top || c); addGrid({ x0, z0, x1, z1, h: y1, y0 }); };
        const stone = hex("#8a8490"), stone2 = hex("#a09aa8"), dark = hex("#0c0a14"), V0 = ALP.via, Y = V0.y;
        // 돌 고가교: 기둥 사이 아치(폭 50 · 물 위 높이 52)가 실제로 뚫려 있다
        solid(V0.x0, Y - 8, V0.z - 6, V0.x1, Y, V0.z + 6, stone2, 0, hex("#7a7480"));
        m.box(V0.x0, Y, V0.z - 6, V0.x1, Y + 2, V0.z - 5, stone); m.box(V0.x0, Y, V0.z + 5, V0.x1, Y + 2, V0.z + 6, stone);   // 난간
        m.box(V0.x0, Y, V0.z - 2.2, V0.x1, Y + 0.6, V0.z - 1.6, hex("#3a3540")); m.box(V0.x0, Y, V0.z + 1.6, V0.x1, Y + 0.6, V0.z + 2.2, hex("#3a3540"));   // 철로
        for (let x = V0.x0; x < V0.x1; x += 60) {
            solid(x, -40, V0.z - 7, x + 10, Y - 8, V0.z + 7, stone);
            for (let k = 0; k < 10; k++) {   // 아치 위 벽: 반원 모양으로 계단처럼 채운다
                const x0 = x + 10 + k * 5, cx = x0 + 2.5 - (x + 35), top = 52 * Math.sqrt(Math.max(0, 1 - (cx / 25) ** 2));
                if (x0 + 5 > V0.x1) break; solid(x0, top, V0.z - 6, x0 + 5, Y - 8, V0.z + 6, k & 1 ? stone : stone2);
            }
        }
        for (const ex of [V0.x0 - 12, V0.x1 + 2]) { solid(ex, gAt(ex + 5, V0.z) - 2, V0.z - 10, ex + 10, Y + 18, V0.z + 10, stone); m.quad([ex + (ex < V0.x0 ? 10.2 : -0.2), Y, V0.z - 5], [ex + (ex < V0.x0 ? 10.2 : -0.2), Y, V0.z + 5], [ex + (ex < V0.x0 ? 10.2 : -0.2), Y + 12, V0.z + 5], [ex + (ex < V0.x0 ? 10.2 : -0.2), Y + 12, V0.z - 5], dark, 3); }   // 양 끝 터널 입구
        // 마을: 광장 + 시계탑 + 눈 덮인 샬레 + 호텔
        const vg = PADS.find((p) => p.kind === "village"), vy = vg ? vg.y : gAt(ALP.village.x, ALP.village.z), vx = ALP.village.x, vz = ALP.village.z;
        m.box(vx - 40, vy - 1, vz - 40, vx + 40, vy + 0.4, vz + 40, hex("#b8b0a8"), 0, hex("#c8c0b8"));
        solid(vx - 4, vy, vz - 4, vx + 4, vy + 34, vz + 4, hex("#d8d0c4"), 1, hex("#d8d0c4"));
        for (let k = 0; k < 4; k++) m.tri([vx - 5, vy + 34, vz - 5], [vx + 5, vy + 34, vz - 5], [vx, vy + 44, vz], hex(k & 1 ? "#8a3a32" : "#a8473c")), m.tri([vx + 5, vy + 34, vz + 5], [vx - 5, vy + 34, vz + 5], [vx, vy + 44, vz], hex("#8a3a32")), m.tri([vx - 5, vy + 34, vz + 5], [vx - 5, vy + 34, vz - 5], [vx, vy + 44, vz], hex("#a8473c")), m.tri([vx + 5, vy + 34, vz - 5], [vx + 5, vy + 34, vz + 5], [vx, vy + 44, vz], hex("#a8473c"));
        const cf = hex("#fff2c0"); m.box(vx - 2, vy + 27, vz - 4.3, vx + 2, vy + 31, vz - 4.1, cf, 3, cf); m.box(vx - 2, vy + 27, vz + 4.1, vx + 2, vy + 31, vz + 4.3, cf, 3, cf); m.box(vx - 4.3, vy + 27, vz - 2, vx - 4.1, vy + 31, vz + 2, cf, 3, cf); m.box(vx + 4.1, vy + 27, vz - 2, vx + 4.3, vy + 31, vz + 2, cf, 3, cf);
        const wallC = ["#8a5a3a", "#a87a52", "#e8e0d0", "#d8c8b0", "#6a4a32"].map(hex), roofC = hex("#f4f6fb"), eave = hex("#5a3a2a");
        const chalet = (x, z, w, d, h) => {
            const y = gAt(x, z); solid(x - w / 2, y - 2, z - d / 2, x + w / 2, y + h, z + d / 2, wallC[Math.floor(rnd() * wallC.length)], 1, eave);
            const r = h * 0.55, a = [x - w / 2 - 1.5, y + h, z - d / 2 - 1], b = [x + w / 2 + 1.5, y + h, z - d / 2 - 1], c2 = [x + w / 2 + 1.5, y + h, z + d / 2 + 1], d2 = [x - w / 2 - 1.5, y + h, z + d / 2 + 1], ra = [x - w / 2 - 1.5, y + h + r, z], rb = [x + w / 2 + 1.5, y + h + r, z];
            m.quad(a, b, rb, ra, roofC); m.quad(d2, c2, rb, ra, roofC); m.tri(a, d2, ra, eave); m.tri(b, c2, rb, eave);
            addGrid({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2, h: y + h + r * 0.6 });
        };
        let placed = 0;
        for (let k = 0; k < 400 && placed < 46; k++) {
            const a = rnd() * 6.283, rr = 55 + rnd() * 175, x = vx + Math.cos(a) * rr, z = vz + Math.sin(a) * rr;
            if (Math.abs(x - vx) < 12 || Math.abs(z - vz) < 10) continue;   // 광장에서 나가는 길
            const hotel = placed < 4, w = hotel ? 26 : 11 + rnd() * 6, d = hotel ? 16 : 10 + rnd() * 5;
            chalet(x, z, w, d, hotel ? 20 + rnd() * 6 : 7 + rnd() * 4); placed++;
        }
        // 도로 (마을 → 헬리패드 → 호수 둘레 → 마을) — 차가 이 길을 따라 달린다
        const RP = [[vx, vz], [vx + 400, vz + 20], [ALP.heli.x, ALP.heli.z], [-230, 420], [-250, 820], [-560, 990], [-900, 1010], [-1250, 990], [-1560, 860], [-1610, 500], [-1400, 140], [vx - 200, vz + 10], [vx, vz]];
        const road = []; for (let i = 0; i < RP.length - 1; i++) { const [ax, az] = RP[i], [bx, bz] = RP[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 14); for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; road.push([x, gAt(x, z) + 0.5, z]); } }
        road.push(road[0]); const rc = hex("#4a4c5a"), rl = hex("#e8e4d8"), cum = [0];
        for (let i = 1; i < road.length; i++) {
            const A = road[i - 1], B = road[i], dx = B[0] - A[0], dz = B[2] - A[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l * 4, nz = dx / l * 4; cum.push(cum[i - 1] + l);
            m.quad([A[0] + nx, A[1], A[2] + nz], [B[0] + nx, B[1], B[2] + nz], [B[0] - nx, B[1], B[2] - nz], [A[0] - nx, A[1], A[2] - nz], rc);
            if (i % 2) m.quad([A[0] + nx * 0.06, A[1] + 0.05, A[2] + nz * 0.06], [A[0] + (B[0] - A[0]) * 0.5 + nx * 0.06, A[1] + 0.05, A[2] + (B[2] - A[2]) * 0.5 + nz * 0.06], [A[0] + (B[0] - A[0]) * 0.5 - nx * 0.06, A[1] + 0.05, A[2] + (B[2] - A[2]) * 0.5 - nz * 0.06], [A[0] - nx * 0.06, A[1] + 0.05, A[2] - nz * 0.06], rl, 3);
        }
        // 나무 부두 · 작은 배
        for (const x of [-1250, -1150, -1050]) { m.box(x - 3, 1, 860, x + 3, 2.2, 935, hex("#8a6a48")); m.box(x + 5, 0.5, 880, x + 9, 2.5, 892, hex(x === -1150 ? "#d23c3c" : "#f4f6fb")); }
        // 스키 리프트 (곤돌라 승강장 두 곳 + 줄)
        const A = [ALP.liftA[0], gAt(ALP.liftA[0], ALP.liftA[1]), ALP.liftA[1]], B2 = [ALP.liftB[0], gAt(ALP.liftB[0], ALP.liftB[1]), ALP.liftB[1]];
        for (const S2 of [A, B2]) { solid(S2[0] - 10, S2[1] - 2, S2[2] - 8, S2[0] + 10, S2[1] + 14, S2[2] + 8, hex("#6a6e80"), 1, hex("#d23c3c")); }
        const ta = [A[0], A[1] + 14, A[2]], tb = [B2[0], B2[1] + 14, B2[2]], cable = (u, side) => { const p = V.lerp(ta, tb, u); return [p[0] + side, p[1] - Math.sin(Math.PI * u) * 25, p[2]]; };
        for (const side of [-4, 4]) for (let k = 0; k < 40; k++) { const p0 = cable(k / 40, side), p1 = cable((k + 1) / 40, side); m.box(Math.min(p0[0], p1[0]) - 0.2, Math.min(p0[1], p1[1]) - 0.2, Math.min(p0[2], p1[2]), Math.max(p0[0], p1[0]) + 0.2, Math.max(p0[1], p1[1]) + 0.2, Math.max(p0[2], p1[2]), hex("#2a2635")); }
        // 슬라롬 코스 (위 승강장 → 아래 승강장, 지그재그) + 빨강/파랑 깃발
        const ski = []; for (let k = 0; k <= 12; k++) { const u = k / 12, x = B2[0] + (A[0] - B2[0]) * u + (k % 2 ? 70 : -70) * (k > 0 && k < 12 ? 1 : 0), z = B2[2] + (A[2] - B2[2]) * u; ski.push([x, gAt(x, z), z]); if (k > 0 && k < 12) { const fc = hex(k % 2 ? "#ff4a5a" : "#4a7aff"); m.box(x - 7, ski[k][1], z - 0.4, x - 6.2, ski[k][1] + 4, z + 0.4, fc, 3, fc); m.box(x + 6.2, ski[k][1], z - 0.4, x + 7, ski[k][1] + 4, z + 0.4, fc, 3, fc); } }
        const scum = [0]; for (let i = 1; i < ski.length; i++) scum.push(scum[i - 1] + V.len(V.sub(ski[i], ski[i - 1])));
        const near = (x, z) => (Math.abs(z - V0.z) < 30 && x > V0.x0 - 30 && x < V0.x1 + 30) || road.some((q, i) => i % 3 === 0 && Math.abs(q[0] - x) < 14 && Math.abs(q[2] - z) < 14) || Math.hypot(x - vx, z - vz) < 260;
        return { road, cum, L: cum[cum.length - 1], ski, scum, sL: scum[scum.length - 1], cable, near, gAt };
    }

    // ================================================================ 고화질 렌더러 (WebGL2 · HDR · 그림자 2단 · 물 반사 · 구름 · 빛 번짐 · 나무 인스턴싱)
    //   모든 색은 선형으로 바꿔 계산하고 마지막에 톤 맵으로 되돌린다. WebGL2 나 HDR 화면 버퍼가 없으면 예전 픽셀 화면을 쓴다.
    //   표시(flag): 0 보통 · 1 창문 벽 · 2 물 · 3 스스로 빛남 · 4~4.9 지형(소수 = 도시 정도) · 6 유리 · 7 나뭇잎 · 8 기체 표면
    let HQ = false;
    const CHK = 10, NCH = N / CHK, CHW = CHK * CELL;   // 구역 한 변 580 · 32×32 구역
    const lin = (c) => c.map((v) => Math.pow(Math.max(0, v), 2.2));
    const HQ_UNI = `uniform vec3 uCam,uSun,uSunC,uSkyA,uGnd,uHor,uMid,uTop;uniform float uT,uFogD,uNight,uTun;uniform vec3 uTunC;uniform sampler2D uNoise;`;
    const HQ_SKY = `
vec3 skyCol(vec3 d){float y=max(d.y,0.);vec3 c=mix(uHor,uMid,smoothstep(0.,.26,y));c=mix(c,uTop,smoothstep(.18,.85,y));float s=max(dot(d,uSun),0.);return c+uSunC*(pow(s,5.)*.07+pow(s,48.)*.22);}
vec3 fogged(vec3 c,vec3 w){vec3 r=w-uCam;float ds=length(r);if(uTun>.5){return mix(c,uTunC,1.-exp(-pow(ds/420.,1.6)));}
float hf=exp(-max(0.,(uCam.y*.35+w.y*.65))/520.);float a=1.-exp(-pow(ds/uFogD,1.7)*(.35+.65*hf));vec3 d=r/max(ds,.001);return mix(c,skyCol(normalize(vec3(d.x,max(d.y,.015),d.z))),a);}`;
    const HQ_VS = `#version 300 es
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec3 aC;layout(location=3)in float aF;uniform mat4 uVP,uM;out vec3 vW,vN,vC,vO;out float vF;out float vA;
void main(){vec4 w=uM*vec4(aP,1.);vW=w.xyz;vN=mat3(uM)*aN;vC=aC;vF=aF;vO=aP;vA=1.;gl_Position=uVP*w;}`;
    // 나무 · 풀 · 바위: 모양 하나를 여러 번 (인스턴싱). aC = (잎 정도, 그늘, 흔들림)
    const HQ_IVS = `#version 300 es
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec3 aC;layout(location=3)in float aF;layout(location=4)in vec4 iP;layout(location=5)in vec4 iC;uniform mat4 uVP;uniform float uTime;uniform vec3 uTrunk;out vec3 vW,vN,vC,vO;out float vF;out float vA;
void main(){float c=cos(iC.w),s=sin(iC.w);vec3 p=aP*iP.w;p.xz=mat2(c,s,-s,c)*p.xz;vec3 n=aN;n.xz=mat2(c,s,-s,c)*n.xz;vec3 w=iP.xyz+p;float k=aC.z*iP.w*.035;w.x+=sin(uTime*1.7+iP.x*.05+iP.z*.03+p.y*.1)*k;w.z+=cos(uTime*1.3+iP.x*.04+iP.z*.06)*k*.7;
vW=w;vN=n;vC=mix(uTrunk,iC.rgb,aC.x);vF=aF;vO=aP;vA=aC.y;gl_Position=uVP*vec4(w,1.);}`;
    const HQ_FS = `#version 300 es
precision highp float;precision highp sampler2DShadow;in vec3 vW,vN,vC,vO;in float vF;in float vA;out vec4 o;
${HQ_UNI}uniform vec3 uTint,uRock,uSnow,uSand,uAsph;uniform float uEmis,uLava,uGloss,uSnowH,uShOn,uCk;uniform mat4 uS0,uS1;uniform sampler2DShadow uSh0,uSh1;
${HQ_SKY}
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float pcf(sampler2DShadow m,vec3 c,float t){float s=texture(m,c)*2.;s+=texture(m,c+vec3(t,t*.4,0.))+texture(m,c+vec3(-t,-t*.4,0.))+texture(m,c+vec3(-t*.4,t,0.))+texture(m,c+vec3(t*.4,-t,0.));return s/6.;}
float shadow(vec3 p,vec3 n){if(uShOn<.5)return 1.;vec3 a=(uS0*vec4(p+n*.35,1.)).xyz;vec2 e=abs(a.xy);float m=max(e.x,e.y);float far=1.;
if(m>.8){vec3 b=(uS1*vec4(p+n*2.2,1.)).xyz;float m2=max(abs(b.x),abs(b.y));far=m2<1.?mix(pcf(uSh1,b*.5+.5,1./2048.),1.,smoothstep(.85,1.,m2)):1.;}
if(m>=1.)return far;float nr=pcf(uSh0,a*.5+.5,1.2/2048.);return mix(nr,far,smoothstep(.8,1.,m));}
void main(){vec3 vv=normalize(uCam-vW);float ds=length(uCam-vW);vec3 n=normalize(vN);vec3 alb=vC*uTint;alb=pow(max(alb,0.),vec3(2.2));if(vF>3.9&&vF<5.||vF>6.5&&vF<7.5)alb=mix(vec3(dot(alb,vec3(.3,.55,.15))),alb,.76);
if(vF>2.5&&vF<3.5||uEmis>.5){vec3 e=alb*2.6;o=uCk>.5?vec4(e*.5,0.):vec4(fogged(e,vW),1.);return;}
bool terr=vF>3.9&&vF<5.;bool water=vF>1.5&&vF<2.5;bool leaf=vF>6.5&&vF<7.5;
float ao=vA,gloss=uGloss,spec=.04;vec3 emi=vec3(0.);
if(water){float dep=vN.x;alb=mix(vec3(dot(alb,vec3(.3,.55,.15))),alb,.7);vec2 q=vW.xz;float fade=exp(-ds/1400.);
vec3 a=texture(uNoise,q/46.+uT*vec2(.021,.013)).rgb,b=texture(uNoise,q/17.-uT*vec2(.03,.017)).rgb,c=texture(uNoise,q/210.+uT*.004).rgb;
if(uLava>.5){float cr=texture(uNoise,q/120.+uT*vec2(.004,.002)).r*.6+texture(uNoise,q/34.-uT*vec2(.006,.003)).r*.4;float hot=smoothstep(.49,.33,cr);float edge=smoothstep(.08,.0,dep);
vec3 l=mix(vec3(.035,.018,.016),vec3(1.05,.17,.012),hot*hot)+vec3(.9,.42,.05)*pow(hot,9.);l+=vec3(.9,.2,.02)*edge*.4;o=vec4(fogged(l,vW),1.);return;}
vec2 nn=((a.gb-.5)*.55+(b.gb-.5)*.4)*mix(.12,.5,fade)+(c.gb-.5)*.16;n=normalize(vec3(nn.x,1.,nn.y));
float ndv=max(dot(n,vv),.02);float F=.02+.98*pow(1.-ndv,5.);vec3 r=reflect(-vv,n);r.y=abs(r.y)+.01;vec3 rc=skyCol(normalize(r));
float cl=texture(uNoise,r.xz/(r.y+.25)*.16+uT*.0012).r;rc=mix(rc,rc*.75+uSunC*.18,smoothstep(.5,.75,cl)*.5);
float sh=shadow(vW,vec3(0.,1.,0.));vec3 body=alb*(uSkyA*.9+uSunC*max(uSun.y,.12)*sh*.8);
float sp=pow(max(dot(n,normalize(vv+uSun)),0.),mix(90.,420.,fade));vec3 c2=mix(body,rc,F)+uSunC*sp*sh*2.2;
float wv=texture(uNoise,q/14.+uT*.02).r;float fo=smoothstep(.055+.03*sin(uT*.9+wv*7.),.0,dep)*smoothstep(.35,.6,wv+.25*(1.-dep*8.));fo=max(fo,smoothstep(.025,.0,dep)*.8);
c2=mix(c2,vec3(.85)*(uSkyA+uSunC*.5*sh),clamp(fo,0.,1.)*.8);o=vec4(fogged(c2,vW),1.);return;}
if(terr){vec2 q=vW.xz;float city=clamp((vF-4.)/.9,0.,1.)*smoothstep(16.,7.,vW.y);
vec4 n1=texture(uNoise,q/19.),n2=texture(uNoise,q/97.),n3=texture(uNoise,q/530.);float dt=exp(-ds/700.);
float det=(n1.r-.5)*dt*1.0+(texture(uNoise,q/5.3).r-.5)*exp(-ds/160.)*.9+(n2.r-.5)*.85+(n3.r-.5)*.7;
float sl=1.-n.y;float rk=smoothstep(.2,.36,sl+(n2.r-.5)*.2);float sn=smoothstep(uSnowH-25.,uSnowH+35.,vW.y+(n2.r-.5)*110.-sl*130.);float sd=smoothstep(7.,1.5,vW.y+(n2.r-.5)*4.);
vec3 g=alb*(1.+det*.95);g=mix(g,g*vec3(1.12,1.04,.78),clamp((n3.g-.5)*2.4,0.,.6));
float str=texture(uNoise,vec2(vW.y/38.+n2.r*.35,(q.x+q.y)/420.)).r;vec3 rkc=uRock*(.62+.85*str)*(1.+(n1.r-.5)*dt*.8);
g=mix(g,rkc,rk*(1.-city));g=mix(g,uSnow*(.9+.2*n2.r),sn*(1.-smoothstep(.42,.62,sl))*(1.-city));g=mix(g,uSand*(.9+.3*(n1.r-.5)*dt+.2*(n2.r-.5)),sd*(1.-city));
if(vW.y<.6)g*=mix(1.,.55,smoothstep(.6,-3.,vW.y));
float bump=mix(.55,1.1,rk)*(1.-city);n=normalize(n+vec3((n1.g-.5)*dt*.9+(n2.g-.5)*.55,0.,(n1.b-.5)*dt*.9+(n2.b-.5)*.55)*bump);
if(city>.3){vec2 c=abs(fract(q/60.+.5)-.5)*60.;float rd=min(c.x,c.y);float w=max(fwidth(q.x),fwidth(q.y));float road=1.-smoothstep(5.4,5.4+w+.2,rd);vec3 as=uAsph*(.8+.3*n1.r*dt);vec3 blk=uAsph*2.1+.03;
vec3 cc=mix(blk,as,road);float al=c.x<c.y?q.y:q.x;float ln=(1.-smoothstep(.22,.22+w,rd))*step(.5,fract(al/9.))*step(7.,max(c.x,c.y));cc=mix(cc,vec3(.75),ln*exp(-ds/500.));
vec2 lp=abs(fract(al/30.)-.5)*vec2(30.);emi+=vec3(1.,.55,.22)*uNight*(.05*road+.3*road*exp(-lp.x*lp.x*.05))*smoothstep(.985,.998,n.y)*smoothstep(14.,6.,vW.y)*smoothstep(.55,.8,city);g=mix(g,cc,smoothstep(.3,.55,city));}
alb=g;spec=mix(.02,.05,sn);gloss=sn*.25;ao*=.82+.36*n2.r;}
else if(!leaf){if(dot(n,vv)<0.)n=-n;}
if(vF>.5&&vF<1.5&&abs(n.y)<.5&&vW.y>2.5){vec2 uv=vec2(abs(n.x)>abs(n.z)?vW.z:vW.x,vW.y)/vec2(3.4,4.);vec2 ce=floor(uv),f=fract(uv);float fw=max(fwidth(uv.x),fwidth(uv.y));float vis=1.-smoothstep(.35,1.1,fw);
vec2 e=vec2(fw)*.7+.02;float win=smoothstep(.16,.16+e.x,f.x)*smoothstep(.84,.84-e.x,f.x)*smoothstep(.22,.22+e.y,f.y)*smoothstep(.86,.86-e.y,f.y);win=mix(.42,win,vis);
float id=hs(ce+floor(vW.xz/37.)*7.);float lit=step(1.-(.12+.5*uNight),id);lit=mix(.12+.5*uNight,lit,vis);
vec3 r=reflect(-vv,n);float F=.12+.88*pow(1.-max(dot(n,vv),0.),4.);vec3 gl=mix(vec3(.02,.025,.035),skyCol(normalize(vec3(r.x,abs(r.y)+.02,r.z))),F*.85);
alb*=.85+.2*texture(uNoise,vW.xz/40.+vW.y/60.).r;alb*=1.-.25*step(.93,f.y)*vis;ao*=smoothstep(-2.,26.,vW.y)*.5+.5;
vec3 warm=mix(vec3(1.,.62,.28),vec3(.7,.85,1.),step(.8,hs(ce+3.)));emi+=win*(lit*warm*mix(.35,1.5,uNight));alb*=1.-win;emi+=win*gl*(1.-lit*.6);}
if(vF>7.5){float l=smoothstep(.03,.0,abs(fract(vO.z*.42)-.5))+smoothstep(.02,.0,abs(fract(abs(vO.x)*.36+.2)-.5))*step(1.8,abs(vO.x));alb*=1.-.35*clamp(l,0.,1.);gloss=.75;}
if(vF>5.5&&vF<6.5){alb*=.12;gloss=1.;spec=.12;}
float ndl=dot(n,uSun);float sh=1.;if(uTun<.5){sh=(ndl>-.35||leaf)?shadow(vW,normalize(vN)):1.;float cs=texture(uNoise,(vW.xz+uSun.xz/max(uSun.y,.2)*(800.-vW.y))/6400.+uT*vec2(.0016,.0009)).r;sh*=mix(1.,.45,smoothstep(.52,.68,cs));}
float dif=max(ndl,0.);vec3 c;
if(leaf){dif=clamp((ndl+.45)/1.45,0.,1.);float tr=pow(max(dot(-vv,uSun),0.),4.)*.9;alb*=.75+.5*vA;c=alb*(mix(uGnd,uSkyA,n.y*.5+.5)*(.35+.65*ao)+uSunC*(dif+tr)*sh*(.4+.6*ao));}
else c=alb*(mix(uGnd,uSkyA,n.y*.5+.5)*ao+uSunC*dif*sh);
if(gloss>0.){vec3 r=reflect(-vv,n);float F=spec+(1.-spec)*pow(1.-max(dot(n,vv),0.),5.);vec3 env=uTun>.5?uTunC*3.:skyCol(normalize(vec3(r.x,max(r.y,.0)+.01,r.z)))*mix(.35,1.,smoothstep(-.3,.2,r.y));c+=env*F*gloss;c+=uSunC*pow(max(dot(n,normalize(vv+uSun)),0.),mix(30.,220.,gloss))*gloss*sh*1.4;}
if(uTun>.5){float hl=max(dot(n,vv),0.)/(1.+ds*ds*.0009);c+=alb*vec3(3.4,3.2,3.)*hl;}
if(uCk>.5){float hi=smoothstep(-2.9,-2.2,vO.y),l=dot(uSkyA,vec3(.3,.6,.1));vec3 am=mix(vec3(l),uSkyA,.45);vec3 r=reflect(-vv,n);
float gr=.93+.14*hs(floor(vO.xy*46.)+floor(vO.z*30.));c=alb*gr*(am*(.45+.55*max(n.y,0.))*mix(.55,1.,hi)+uSunC*dif*.55*hi+vec3(.62,.66,.74)*(.35+.65*max(dot(n,vv),0.))*mix(1.,.55,hi));
c+=(am*.10*pow(1.-max(dot(n,vv),0.),3.)+vec3(.05,.055,.065)*pow(max(dot(n,normalize(vv+vec3(0.,1.,0.)*1.3)),0.),40.))+uSunC*pow(max(dot(n,normalize(vv+uSun)),0.),60.)*.10*hi;}
o=uCk>.5?vec4(c,0.):vec4(fogged(c+emi,vW),1.);}`;
    const HQ_SVS = `#version 300 es
layout(location=0)in vec3 aP;uniform mat4 uVP,uM;void main(){gl_Position=uVP*uM*vec4(aP,1.);}`;
    const HQ_SIVS = `#version 300 es
layout(location=0)in vec3 aP;layout(location=4)in vec4 iP;layout(location=5)in vec4 iC;uniform mat4 uVP;void main(){float c=cos(iC.w),s=sin(iC.w);vec3 p=aP*iP.w;p.xz=mat2(c,s,-s,c)*p.xz;gl_Position=uVP*vec4(iP.xyz+p,1.);}`;
    const HQ_SFS = `#version 300 es
precision mediump float;void main(){}`;
    const HQ_QVS = `#version 300 es
layout(location=0)in vec2 aP;out vec2 vQ;void main(){vQ=aP*.5+.5;gl_Position=vec4(aP,.9999,1.);}`;
    const HQ_SKYFS = `#version 300 es
precision highp float;in vec2 vQ;out vec4 o;${HQ_UNI}uniform mat4 uInv;uniform vec3 uCl,uClD;${HQ_SKY}
float hs(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
void main(){vec2 q=vQ*2.-1.;vec4 a=uInv*vec4(q,-1.,1.),b=uInv*vec4(q,1.,1.);vec3 d=normalize(b.xyz/b.w-a.xyz/a.w);vec3 c=skyCol(d);float s=max(dot(d,uSun),0.);
if(uNight>.4&&d.y>0.){vec3 g=floor(d*170.);float h=hs(g);vec3 f=fract(d*170.)-.5;c+=step(.985,h)*smoothstep(.35,.0,length(f))*(.6+2.*fract(h*91.))*smoothstep(0.,.25,d.y)*(.7+.3*sin(uT*3.+h*600.));}
c+=uSunC*smoothstep(.99935,.9997,s)*14.;
if(d.y>.005){vec2 u=d.xz/(d.y+.09);vec2 w=uT*vec2(.0011,.0006);float n=texture(uNoise,u*.055+w).r*.55+texture(uNoise,u*.16-w*1.7).r*.3+texture(uNoise,u*.47+w).r*.15;
float n2=texture(uNoise,u*.055+w+uSun.xz*.02).r*.55+texture(uNoise,u*.16-w*1.7+uSun.xz*.03).r*.45;float cv=smoothstep(.5,.72,n);float lit=clamp(.6+(n-n2)*3.,0.,1.);
vec3 cc=mix(uClD,uCl,lit)+uSunC*pow(s,10.)*.5*(1.-cv*.6);float ci=smoothstep(.45,.8,texture(uNoise,u*vec2(.02,.09)+w*.5).r)*.35;c=mix(c,uCl,ci*smoothstep(.05,.3,d.y)*.6);c=mix(c,cc,cv*.8*smoothstep(.02,.2,d.y));}
o=vec4(c,1.);}`;
    // 카메라를 보는 부드러운 점 (구름 · 연기 · 불꽃): iP = 위치+크기, iC = 색(미리 곱함)+가림, aR = 모양 번호
    const HQ_PVS = `#version 300 es
layout(location=0)in vec2 aP;layout(location=4)in vec4 iP;layout(location=5)in vec4 iC;layout(location=6)in float iR;uniform mat4 uVP;uniform vec3 uR,uU;out vec2 vQ;out vec4 vK;out vec3 vW;out float vR;
void main(){float c=cos(iR),s=sin(iR);vec2 q=mat2(c,s,-s,c)*aP;vW=iP.xyz+(uR*q.x+uU*q.y)*iP.w;vQ=aP;vR=iR;vK=iC;gl_Position=uVP*vec4(vW,1.);}`;
    const HQ_PFS = `#version 300 es
precision highp float;in vec2 vQ;in vec4 vK;in vec3 vW;in float vR;out vec4 o;${HQ_UNI}uniform float uKind;uniform vec3 uR,uU,uCl,uClD;${HQ_SKY}
void main(){float r=length(vQ);if(r>1.)discard;if(uKind<.5){float f=pow(1.-r,1.6);if(vR>.001){float m=texture(uNoise,vQ*.21+vR*.37).r*.6+texture(uNoise,vQ*.55+vR*.71).r*.4;f=smoothstep(1.,.15,r+(.55-m)*1.7)*(.55+m*.8)*smoothstep(1.,.65,r);}o=vK*f;return;}
float n=texture(uNoise,vQ*.23+vR*.37).r*.6+texture(uNoise,vQ*.6+vR*.71).r*.4;float a=smoothstep(1.,.25,r+(.55-n)*1.5)*vK.a*smoothstep(1.,.7,r);float ds=length(vW-uCam);a*=smoothstep(14.,120.,ds)*(1.-smoothstep(4300.,5600.,ds));if(a<.004)discard;
float c=cos(vR),s=sin(vR);vec2 q=mat2(c,s,-s,c)*vQ;vec3 nn=normalize(uR*q.x+uU*q.y+cross(uR,uU)*sqrt(max(0.,1.-r*r)));float l=clamp(dot(nn,uSun)*.5+.5,0.,1.);float up=clamp(q.y*.35+vK.r,0.,1.);
vec3 cc=mix(uClD,uCl,l*.55+up*.45)*(.8+.4*n);float bk=pow(max(dot(normalize(vW-uCam),uSun),0.),8.);cc+=uSunC*bk*.55*(1.-a);o=vec4(fogged(cc,vW)*a,a);}`;
    const HQ_DOWN = `#version 300 es
precision highp float;in vec2 vQ;out vec4 o;uniform sampler2D uA;uniform vec2 uPx;uniform float uTh;void main(){vec3 c=texture(uA,vQ).rgb*4.;c+=texture(uA,vQ+uPx).rgb+texture(uA,vQ-uPx).rgb+texture(uA,vQ+vec2(uPx.x,-uPx.y)).rgb+texture(uA,vQ+vec2(-uPx.x,uPx.y)).rgb;c/=8.;c=min(c,vec3(30.));if(uTh>0.){float l=max(c.r,max(c.g,c.b));c*=smoothstep(uTh*.75,uTh*2.2,l);}o=vec4(c,1.);}`;
    const HQ_UP = `#version 300 es
precision highp float;in vec2 vQ;out vec4 o;uniform sampler2D uA;uniform vec2 uPx;void main(){vec3 c=texture(uA,vQ).rgb*4.;for(int i=0;i<4;i++){float a=float(i)*1.5708;vec2 d=vec2(cos(a),sin(a));c+=texture(uA,vQ+d*uPx*1.5).rgb*2.;vec2 e=vec2(cos(a+.7854),sin(a+.7854));c+=texture(uA,vQ+e*uPx*2.).rgb;}o=vec4(c/16.,1.);}`;
    const HQ_POST = `#version 300 es
precision highp float;in vec2 vQ;out vec4 o;uniform sampler2D uA,uB;uniform vec3 uSunS;uniform float uRush,uExp,uBloom,uT,uHurt;uniform vec3 uRay;
vec3 neu(vec3 c){float x=min(c.r,min(c.g,c.b));float of=x<.08?x-6.25*x*x:.04;c-=of;float p=max(c.r,max(c.g,c.b));const float s=.72;if(p<s)return c;float d=1.-s;float np=1.-d*d/(p+d-s);c*=np/p;float g=1.-1./(.15*(p-np)+1.);return mix(c,vec3(np),g);}
void main(){vec2 q=vQ-.5;float r2=dot(q,q);vec3 c;if(uRush>.05){c=vec3(0.);float k=uRush*.13*smoothstep(.02,.34,r2);float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5);vec4 me=texture(uA,vQ);float w=.0001;c=vec3(0.);for(int i=0;i<10;i++){float f=(float(i)+j)/10.;vec4 x=texture(uA,.5+q*(1.-k*f));c+=x.rgb*x.a;w+=x.a;}c=mix(me.rgb,c/w,clamp(me.a,0.,1.)*step(.01,w));}else c=texture(uA,vQ).rgb;
vec3 b=texture(uB,vQ).rgb;c+=b*uBloom;
if(uSunS.z>0.){vec2 dl=(uSunS.xy-vQ)/22.;vec2 u=vQ+dl*fract(sin(dot(gl_FragCoord.xy,vec2(39.3,11.1)))*4375.5);vec3 g=vec3(0.);float w=1.;for(int i=0;i<22;i++){g+=min(texture(uB,u).rgb,vec3(3.))*w;w*=.94;u+=dl;}c+=g/22.*uRay*uSunS.z;}
c*=uExp;c=neu(c);float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.03);c*=1.-r2*.55;c=mix(c,vec3(.8,.05,.05)*l*2.+c*.6,uHurt*smoothstep(.05,.5,r2));
c=pow(clamp(c,0.,1.),vec3(1./2.2));c+=(fract(sin(dot(gl_FragCoord.xy+uT,vec2(12.9898,78.233)))*43758.5453)-.5)/255.*1.5;o=vec4(c,1.);}`;

    // ---------------- 모양 만들기 (점마다 법선을 따로 주는 메시)
    class SM {   // 부드러운 메시: 위치3 · 법선3 · 색3 · 표시1 (MB 와 같은 배열)
        constructor() { this.a = []; }
        v(p, n, c, f) { this.a.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], f); }
        tri(p, q, r, np, nq, nr, cp, cq, cr, f) { this.v(p, np, cp, f); this.v(q, nq, cq, f); this.v(r, nr, cr, f); }
        flat(p, q, r, c, f) { const n = V.norm(V.cross(V.sub(q, p), V.sub(r, p))); this.tri(p, q, r, n, n, n, c, c, c, f); }
        quad(p, q, r, s, c, f) { this.flat(p, q, r, c, f); this.flat(p, r, s, c, f); }
        up(gl) { return MB.prototype.up.call(this, gl); }
    }
    const xz = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    // 식물 모양 (높이 1 기준): 색 자리 = (잎 정도, 그늘, 흔들림)
    function plantMesh(gl, kind, lod) {
        const m = new SM(), rnd = Px.rnd(77 + lod), TAU = 6.2832;
        const trunk = (r0, r1, h, n, bend = 0, seg = 1) => { for (let s = 0; s < seg; s++) for (let k = 0; k < n; k++) { const a = k / n * TAU, b = (k + 1) / n * TAU, u0 = s / seg, u1 = (s + 1) / seg, rA = r0 + (r1 - r0) * u0, rB = r0 + (r1 - r0) * u1, off = (u) => bend * u * u, P2 = (an, r, u) => [Math.cos(an) * r + off(u), h * u - (u === 0 ? 0.06 : 0), Math.sin(an) * r], na = xz(a, 1, 0), nb = xz(b, 1, 0), c0 = [0, 0.6, 0], c1 = [0, 0.7, u1 * 0.6];
            m.tri(P2(a, rA, u0), P2(b, rA, u0), P2(b, rB, u1), na, nb, nb, c0, c0, c1, 0); m.tri(P2(a, rA, u0), P2(b, rB, u1), P2(a, rB, u1), na, nb, na, c0, c1, c1, 0); } };
        const blob = (cx, cy, cz, rx, ry, la, lo, amp) => {   // 울퉁불퉁한 잎 덩어리
            const pt = (i, j) => { const t = i / la * Math.PI, p = (j % lo) / lo * TAU, k = 1 + (i === 0 || i === la ? 0 : (h2(i * 31 + Math.round(cx * 97), (j % lo) * 17 + Math.round(cy * 89)) - 0.5) * amp), n = [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)]; return { p: [cx + n[0] * rx * k, cy + n[1] * ry * k, cz + n[2] * rx * k], n: V.norm([n[0], n[1] + 0.25, n[2]]), c: [1, 0.35 + 0.65 * (n[1] * 0.5 + 0.5) * (0.75 + 0.25 * k), 0.5 + cy * 0.5] }; };
            for (let i = 0; i < la; i++) for (let j = 0; j < lo; j++) { const A = pt(i, j), B = pt(i, j + 1), C = pt(i + 1, j + 1), D = pt(i + 1, j); if (i > 0) m.tri(A.p, B.p, C.p, A.n, B.n, C.n, A.c, B.c, C.c, 7); if (i < la - 1) m.tri(A.p, C.p, D.p, A.n, C.n, D.n, A.c, C.c, D.c, 7); }
        };
        if (kind === "pine") {
            const T = [7, 4, 2][lod], K = [9, 5, 2][lod]; if (lod < 2) trunk(0.028, 0.012, 0.5, lod ? 4 : 6);
            for (let t = 0; t < T; t++) {
                const u = t / T, y0 = 0.1 + u * 0.72, y1 = y0 + (lod === 2 ? 0.62 : 0.3 + 0.1 * (1 - u)) * (t === T - 1 ? 0.9 : 1), r = 0.3 * Math.pow(1 - u, 0.85) + 0.035, n = lod === 2 ? 4 : K * 2, off = rnd() * 3, top = [0, Math.min(1, y1), 0], ao = 0.42 + 0.35 * u;
                for (let k = 0; k < n; k++) { const f = (q) => { const o2 = lod === 2 || q % 2 === 0, a = off + q / n * TAU, rr = r * (o2 ? 1 : 0.62) * (lod === 2 ? 1 : 0.9 + h2(q % n, t + 5) * 0.25); return { p: xz(a, rr, y0 - (o2 ? 0.035 : -0.02)), n: V.norm([Math.cos(a), 0.55, Math.sin(a)]), c: [1, o2 ? 1 : 0.6, 0.35 + u * 0.6] }; }, A = f(k), B = f(k + 1); m.tri(A.p, B.p, top, A.n, B.n, [0, 1, 0], A.c, B.c, [1, ao, 0.4 + u * 0.6], 7); }
            }
        } else if (kind === "round") {
            if (lod < 2) trunk(0.04, 0.025, 0.45, lod ? 4 : 6);
            if (lod === 0) { blob(0, 0.68, 0, 0.27, 0.27, 6, 9, 0.35); for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + 0.4; blob(Math.cos(a) * 0.2, 0.5 + (k % 2) * 0.12, Math.sin(a) * 0.2, 0.2, 0.17, 5, 7, 0.4); } }
            else if (lod === 1) { blob(0, 0.66, 0, 0.3, 0.28, 4, 6, 0.4); blob(0.17, 0.5, 0.1, 0.2, 0.16, 3, 5, 0.3); blob(-0.15, 0.52, -0.13, 0.2, 0.16, 3, 5, 0.3); }
            else blob(0, 0.58, 0, 0.36, 0.4, 2, 4, 0);
        } else if (kind === "palm") {
            const bend = 0.14; trunk(0.03, 0.018, 0.82, [6, 4, 3][lod], bend, [6, 3, 1][lod]);
            const F2 = [11, 8, 5][lod], G = [5, 3, 1][lod];
            for (let k = 0; k < F2; k++) { const a = k / F2 * TAU + rnd() * 0.3, d = xz(a, 1, 0), s = [-d[2], 0, d[0]], len = 0.34 + rnd() * 0.08, at = (u) => [bend + d[0] * len * u, 0.82 + 0.13 * Math.sin(u * 2.2) - 0.24 * u * u, d[2] * len * u], w = (u) => 0.055 * Math.sin(Math.min(1, u * 1.15 + 0.12) * Math.PI);
                for (let g = 0; g < G; g++) { const u0 = g / G, u1 = (g + 1) / G, p0 = at(u0), p1 = at(u1), c0 = [1, 0.55 + u0 * 0.45, 0.5 + u0], c1 = [1, 0.55 + u1 * 0.45, 0.5 + u1], up = V.norm([d[0] * 0.4, 1, d[2] * 0.4]); for (const e of [-1, 1]) { const q0 = V.add(p0, V.add(V.mul(s, e * w(u0)), [0, -w(u0) * 0.5, 0])), q1 = V.add(p1, V.add(V.mul(s, e * w(u1)), [0, -w(u1) * 0.5, 0])), nn = V.norm(V.add(up, V.mul(s, e * 0.5))); m.tri(p0, p1, q1, up, up, nn, c0, c1, c1, 7); m.tri(p0, q1, q0, up, nn, nn, c0, c1, c0, 7); } } }
        } else if (kind === "cactus") {
            const col = (x, y0, y1, r, n) => { for (let k = 0; k < n; k++) { const a = k / n * TAU, b = (k + 1) / n * TAU, na = xz(a, 1, 0.15), nb = xz(b, 1, 0.15), rA = r * (k % 2 ? 1 : 0.84), rB = r * (k % 2 ? 0.84 : 1), c = [1, 0.85, 0], P0 = V.add(xz(a, rA, y0), [x, 0, 0]), P1 = V.add(xz(b, rB, y0), [x, 0, 0]), Q0 = V.add(xz(a, rA, y1), [x, 0, 0]), Q1 = V.add(xz(b, rB, y1), [x, 0, 0]), T2 = [x, y1 + r * 0.8, 0]; m.tri(P0, P1, Q1, na, nb, nb, c, c, c, 7); m.tri(P0, Q1, Q0, na, nb, na, c, c, c, 7); m.tri(Q0, Q1, T2, na, nb, [0, 1, 0], c, c, [1, 1, 0], 7); } };
            const n = [12, 6, 4][lod]; col(0, -0.05, 0.92, 0.09, n); if (lod < 2) { col(0.24, 0.38, 0.72, 0.06, n); col(-0.22, 0.5, 0.8, 0.055, n); for (const [x0, x1, y] of [[0.05, 0.27, 0.4], [-0.25, -0.05, 0.52]]) m.quad([x0, y, 0.05], [x1, y, 0.05], [x1, y + 0.1, 0.05], [x0, y + 0.1, 0.05], [1, 0.8, 0], 7), m.quad([x1, y, -0.05], [x0, y, -0.05], [x0, y + 0.1, -0.05], [x1, y + 0.1, -0.05], [1, 0.6, 0], 7), m.quad([x0, y, -0.05], [x1, y, -0.05], [x1, y, 0.05], [x0, y, 0.05], [1, 0.5, 0], 7); }
        } else if (kind === "spike") {   // 수정: 육각 기둥 + 뾰족한 끝
            const cr = (x, z, tx, tz, h, r) => { const n = lod === 2 ? 3 : 6; for (let k = 0; k < n; k++) { const a = k / n * TAU, b = (k + 1) / n * TAU, B0 = V.add(xz(a, r * 0.7, -0.05), [x, 0, z]), B1 = V.add(xz(b, r * 0.7, -0.05), [x, 0, z]), M0 = V.add(xz(a, r, h * 0.72), [x + tx * 0.7, 0, z + tz * 0.7]), M1 = V.add(xz(b, r, h * 0.72), [x + tx * 0.7, 0, z + tz * 0.7]), T2 = [x + tx, h, z + tz], c = [1, 0.7 + 0.3 * (k % 2), 0]; m.quad(B0, B1, M1, M0, c, 0); m.flat(M0, M1, T2, [1, 1, 0], 0); } };
            cr(0, 0, 0.05, 0.03, 1, 0.075); if (lod < 2) { cr(0.12, 0.05, 0.16, 0.05, 0.55, 0.05); cr(-0.1, 0.08, -0.12, 0.1, 0.42, 0.045); cr(-0.03, -0.12, -0.02, -0.18, 0.5, 0.045); }
        } else if (kind === "grass") {
            for (let k = 0; k < 11; k++) { const a = rnd() * TAU, r = rnd() * 0.5, x = Math.cos(a) * r, z = Math.sin(a) * r, d = rnd() * TAU, w = 0.07 + rnd() * 0.05, h = 0.5 + rnd() * 0.5, l = (rnd() - 0.5) * 0.5; m.tri([x - Math.cos(d) * w, -0.05, z - Math.sin(d) * w], [x + Math.cos(d) * w, -0.05, z + Math.sin(d) * w], [x + l, h, z + l * 0.6], [0, 1, 0], [0, 1, 0], [0, 1, 0], [1, 0.45, 0], [1, 0.45, 0], [1, 1.1, 2.5], 7); }
        } else if (kind === "bush") { blob(0, 0.3, 0, 0.5, 0.42, 4, 7, 0.5); blob(0.35, 0.22, 0.15, 0.32, 0.28, 3, 6, 0.4); }
        else { const la = 4, lo = 6, pt = (i, j) => { const t = i / la * Math.PI, p = (j % lo) / lo * TAU, k = i === 0 || i === la ? 0.8 : 0.7 + h2(i * 7, (j % lo) * 13) * 0.55; return [Math.sin(t) * Math.cos(p) * k * 0.6, Math.cos(t) * k * 0.42 + 0.15, Math.sin(t) * Math.sin(p) * k * 0.5]; }; for (let i = 0; i < la; i++) for (let j = 0; j < lo; j++) { const c = [1, 0.7 + 0.3 * (1 - i / la), 0]; if (i > 0) m.flat(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), c, 0); if (i < la - 1) m.flat(pt(i, j), pt(i + 1, j + 1), pt(i + 1, j), c, 0); } }
        return m.up(gl);
    }
    // 고화질 기체: 매끈한 몸통 · 공기 흡입구 · 유리 조종석 · 두께 있는 날개 · 노즐 (예전 기체와 크기 · 색이 같다)
    //   o: 경쟁기 모양 — 색(W 바탕 · G2 아래 · PK 줄무늬) · len 길이 · w 날개[안쪽 앞z · 안쪽 뒤z · 끝 앞x z · 끝 뒤x z] · canard · hstab · tail(twin/single/vee) · eng 엔진 수 · arm 미사일
    function planeHQ(gl, o = {}) {
        const m = new SM(), W = hex(o.W || "#eeebf4"), G2 = hex(o.G2 || "#b9b3cc"), PK = hex(o.PK || "#ff5fa6"), LN = o.len || 1, FT = o.fat || 1, WG = o.w || [-4.2, 4.4, 9.9, 2.9, 10.5, 5], one = o.eng === 1, DK = hex("#3a3846"), DK2 = hex("#22212b"), GLW = hex("#ff9a4a");
        const cat = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
        const loft = (S0, n, sub, colF, f, sq = 1, arc = 6.2832, a0 = 0, ox = 0) => {
            const R = []; for (let i = 0; i < S0.length - 1; i++) for (let s = 0; s < sub; s++) R.push(S0[0].map((_, k) => cat(S0[Math.max(0, i - 1)][k], S0[i][k], S0[i + 1][k], S0[Math.min(S0.length - 1, i + 2)][k], s / sub))); R.push(S0[S0.length - 1]);
            const pt = (i, k) => { const q = R[i], a = a0 + k / n * arc, c = Math.cos(a), s = Math.sin(a), e = sq; return [ox + Math.sign(c) * Math.pow(Math.abs(c), e) * Math.max(0.01, q[1]), q[3] + Math.sign(s) * Math.pow(Math.abs(s), e) * Math.max(0.01, q[2]), q[0]]; };
            const nm = (i, k) => { const A = pt(Math.max(0, i - 1), k), B = pt(Math.min(R.length - 1, i + 1), k), C = pt(i, k - 0.5), D = pt(i, k + 0.5); return V.norm(V.cross(V.sub(D, C), V.sub(B, A))); };
            for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < n; k++) { const A = pt(i, k), B = pt(i, k + 1), C = pt(i + 1, k + 1), D = pt(i + 1, k), c = colF(R[i][0], (a0 + (k + 0.5) / n * arc) / 6.2832, i); m.tri(A, B, C, nm(i, k), nm(i, k + 1), nm(i + 1, k + 1), c, c, c, f); m.tri(A, C, D, nm(i, k), nm(i + 1, k + 1), nm(i + 1, k), c, c, c, f); }
        };
        loft([[-12.4, 0.03, 0.03, -0.22], [-11, 0.42, 0.34, -0.16], [-8.6, 0.88, 0.78, -0.04], [-5.5, 1.2, 1.1, 0.05], [-2, 1.42, 1.22, 0.08], [2, 1.5, 1.15, 0.06], [5, 1.42, 1, 0.02], [7.2, 1.2, 0.8, 0]].map((q) => [q[0] < -6 ? -6 + (q[0] + 6) * LN : q[0], q[1] * FT, q[2], q[3]]), 24, 4, (z, u) => (z < -6 - 4.6 * LN ? DK : u > 0.55 && u < 0.95 ? G2 : z > -6.2 && z < -5.2 ? PK : W), 8, 0.86);
        loft([[-8.4, 0.03, 0.03, 0.55], [-7.2, 0.5, 0.62, 0.62], [-5.4, 0.68, 0.98, 0.72], [-3.4, 0.58, 0.85, 0.78], [-1, 0.2, 0.42, 0.85], [0.4, 0.03, 0.2, 0.9]], 14, 3, () => hex("#2a4a66"), 6, 1, 3.1416, 0);
        loft([[-1.4, 0.18, 0.2, 1.05], [1, 0.45, 0.42, 0.98], [4, 0.5, 0.45, 0.8], [7, 0.3, 0.3, 0.55]], 10, 3, () => W, 8, 1, 3.1416, 0);   // 등줄기
        const slab = (P0, P1, P2, P3, th0, th1, c, c2 = G2, f = 8, mid = 0.35) => {   // 날개: 앞전 P0→P3 · 뒷전 P1→P2, 가운데가 볼록하다
            const nrm = V.norm(V.cross(V.sub(P1, P0), V.sub(P3, P0))), up = nrm[1] < 0 ? V.mul(nrm, -1) : nrm, a = V.lerp(P0, P1, mid), b = V.lerp(P3, P2, mid);
            for (const e of [1, -1]) { const A = V.add(a, V.mul(up, e * th0)), B = V.add(b, V.mul(up, e * th1)), cc = e > 0 ? c : c2; const fl = (p, q, r2, s) => { let n = V.norm(V.cross(V.sub(q, p), V.sub(r2, p))); if (V.dot(n, up) * e < 0) n = V.mul(n, -1); m.tri(p, q, r2, n, n, n, cc, cc, cc, f); m.tri(p, r2, s, n, n, n, cc, cc, cc, f); }; fl(P0, P3, B, A); fl(A, B, P2, P1); }
        };
        for (const s of [-1, 1]) {
            const L = (a, b, u) => V.lerp(a, b, u), r0 = [s * 1.25, 0.05, WG[0]], r1 = [s * 1.25, 0.05, WG[1]], t0 = [s * WG[2], o.dih || -0.3, WG[3]], t1 = [s * WG[4], o.dih || -0.3, WG[5]], at = (u, k) => L(L(r0, t0, u), L(r1, t1, u), k);
            slab(at(0, 0), at(0, 0.8), at(0.84, 0.8), at(0.84, 0), 0.24, 0.1, W); slab(at(0.84, 0), at(0.84, 0.8), at(1, 0.8), at(1, 0), 0.1, 0.05, PK, PK);
            slab(at(0.02, 0.81), at(0.02, 1), at(0.5, 1), at(0.5, 0.81), 0.08, 0.06, G2, G2, 8, 0.2); slab(at(0.52, 0.81), at(0.52, 1), at(0.97, 1), at(0.97, 0.81), 0.06, 0.03, W, G2, 8, 0.2);
            if (o.canard !== false) slab([s * 0.95, 0.15, -7.6], [s * 1.1, 0.12, -5.6], [s * 3.7, 0.1, -5], [s * 3.5, 0.1, -5.7], 0.08, 0.03, W);   // 앞날개
            slab([s * 1.15, 0.08, -6.4], [s * 1.25, 0.05, -4.1], [s * 1.9, 0.02, -2.9], [s * 1.75, 0.02, -3.2], 0.06, 0.03, G2);
            if (o.hstab !== false) slab([s * 1.1, 0, 4.4], [s * 1.1, 0, 7.4], [s * 5, -0.1, 8.4], [s * 4.8, -0.1, 7.2], 0.1, 0.04, W);   // 수평 꼬리
            if (o.tail === "single") { if (s > 0) { const q = 0.01; slab([q, 1, 1.6], [q, 0.8, 7.2], [q, 5.4, 8.6], [q, 5.4, 6.4], 0.13, 0.05, W, W); slab([q, 5.4, 6.4], [q, 5.4, 8.6], [q, 6.3, 8.9], [q, 6.3, 7.5], 0.05, 0.03, PK, PK); } }
            else if (o.tail === "vee") { slab([s * 0.9, 0.6, 3.2], [s * 0.95, 0.6, 7.2], [s * 4, 3.5, 8.6], [s * 3.8, 3.5, 7], 0.12, 0.05, W, W); slab([s * 3.8, 3.5, 7], [s * 4, 3.5, 8.6], [s * 4.6, 4.1, 8.8], [s * 4.5, 4.1, 7.8], 0.05, 0.03, PK, PK); }
            else { slab([s * 1, 0.7, 2.9], [s * 1.05, 0.7, 7], [s * 1.95, 4.3, 8], [s * 1.8, 4.3, 6.2], 0.12, 0.05, W, W); slab([s * 1.8, 4.3, 6.2], [s * 1.95, 4.3, 8], [s * 2.1, 5.2, 8.25], [s * 1.98, 5.2, 7.1], 0.05, 0.03, PK, PK); }
            loft([[-3.6, 0.5, 0.62, -0.3], [-2.4, 0.58, 0.7, -0.3], [1, 0.62, 0.68, -0.25], [5, 0.64, 0.62, -0.12], [7.4, 0.58, 0.58, -0.05]], 12, 2, (z) => (z < -3 ? DK : W), 8, 0.7, 6.2832, 0, s * 1.18);
            for (let k = 0; k < 10; k++) { const a = k / 10 * 6.2832, b = (k + 1) / 10 * 6.2832; m.tri([s * 1.18, -0.3, -3.3], [s * 1.18 + Math.cos(a) * 0.48, -0.3 + Math.sin(a) * 0.6, -3.62], [s * 1.18 + Math.cos(b) * 0.48, -0.3 + Math.sin(b) * 0.6, -3.62], [0, 0, -1], [0, 0, -1], [0, 0, -1], DK2, DK2, DK2, 0); }   // 흡입구 안쪽
            const NX = one ? 0 : s * 0.68, NR = one ? 1.5 : 1; if (!one || s > 0) loft([[7, 0.6 * NR, 0.6 * NR, -0.05], [8, 0.58 * NR, 0.58 * NR, -0.05], [8.9, 0.46 * NR, 0.46 * NR, -0.05]], 16, 1, (z, u, i) => (i % 2 ? DK2 : DK), 8, 1, 6.2832, 0, NX);
            if (!one || s > 0) for (let k = 0; k < 16; k++) { const a = k / 16 * 6.2832, b = (k + 1) / 16 * 6.2832; m.tri([NX, -0.05, 8.35], [NX + Math.cos(a) * 0.44 * NR, -0.05 + Math.sin(a) * 0.44 * NR, 8.8], [NX + Math.cos(b) * 0.44 * NR, -0.05 + Math.sin(b) * 0.44 * NR, 8.8], [0, 0, 1], [0, 0, 1], [0, 0, 1], GLW, hex("#a8401a"), hex("#a8401a"), 3); }
            if (o.arm !== false) for (const x of [4.6, 7]) { loft([[-1.6, 0.02, 0.02, -0.72], [-1, 0.16, 0.16, -0.72], [2.2, 0.17, 0.17, -0.72], [3.2, 0.12, 0.12, -0.72]], 8, 1, (z) => (z < -1.2 ? PK : W), 8, 1, 6.2832, 0, s * x); slab([s * x, -0.6, 0.2], [s * x, -0.6, 2], [s * (x + 0.02), -0.12, 2.3], [s * (x + 0.02), -0.12, 0.6], 0.05, 0.05, G2); for (const q of [0, 1.5708]) { const d = [Math.cos(q + 0.78) * 0.42, Math.sin(q + 0.78) * 0.42]; m.quad([s * x - d[0], -0.72 - d[1], 3.1], [s * x + d[0], -0.72 + d[1], 3.1], [s * x + d[0] * 0.3, -0.72 + d[1] * 0.3, 2.4], [s * x - d[0] * 0.3, -0.72 - d[1] * 0.3, 2.4], G2, 0); } }
        }
        return m.up(gl);
    }

    // 고화질 조종석: 화면 자리(가운데 0, 위 0 ~ 아래 307)와 깊이로 모양을 놓는다 — 그래서 계기 화면 글자가 늘 제자리에 맞는다
    function cockpitHQ(gl, hw) {
        const m = new SM(), K = 2 * Math.tan(0.55) / 307, SC = 10, A = (x, y, d) => [x * K * d * SC, (307 / 2 - y) * K * d * SC, -d * SC];
        const BODY = hex("#4a4e58"), DARK = hex("#24262d"), HOOD = hex("#2b2c33"), EDGE = hex("#6d7280"), RUB = hex("#15161a"), YEL = hex("#d8b23a"), RED = hex("#c23a34"), BLK = hex("#0b0c10"), LED = hex("#7fe3f0");
        const shade = (c, k) => V.mul(c, k), Q = (a, b, c, d, col, f = 0) => m.quad(a, b, c, d, col, f);
        const box = (x0, y0, x1, y1, d, h, col, f = 0, side = shade(col, 0.6)) => {   // 판에서 h 만큼 튀어나온 상자
            const e = d - h, a = [A(x0, y0, e), A(x1, y0, e), A(x1, y1, e), A(x0, y1, e)], b = [A(x0, y0, d), A(x1, y0, d), A(x1, y1, d), A(x0, y1, d)];
            Q(a[3], a[2], a[1], a[0], col, f); Q(b[0], b[1], a[1], a[0], shade(col, 1.15)); Q(b[3], b[2], a[2], a[3], shade(col, 0.45)); Q(b[0], a[0], a[3], b[3], side); Q(b[1], a[1], a[2], b[2], side); };
        const knob = (x, y, r2, d, h, col) => { const n = 14; for (let k = 0; k < n; k++) { const a = k / n * 6.2832, b = (k + 1) / n * 6.2832, p = (q, e, s) => A(x + Math.cos(q) * r2 * s, y + Math.sin(q) * r2 * s, d - e), cc = k % 2 ? col : shade(col, 0.8); Q(p(a, 0, 1), p(b, 0, 1), p(b, h, 0.92), p(a, h, 0.92), cc); m.flat(p(a, h, 0.92), p(b, h, 0.92), A(x, y, d - h * 1.05), shade(col, 1.2), 0); } box(x - 0.5, y - r2 * 0.85, x + 0.5, y, d - h * 1.05, 0.004, [0.9, 0.9, 0.9]); };
        const tube = (P, r0, col, n = 12, f = 0) => {   // 굽은 관 (창틀)
            const pts = [], cr = (a, b, c, d, t) => [0, 1, 2].map((j) => 0.5 * (2 * b[j] + (-a[j] + c[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * t * t * t));
            for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < 8; k++) pts.push(cr(P[Math.max(0, i - 1)], P[i], P[i + 1], P[Math.min(P.length - 1, i + 2)], k / 8)); pts.push(P[P.length - 1]);
            const ring = (i) => { const t = V.norm(V.sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)])), a = V.norm(V.cross(t, [0, 0, 1])), b = V.cross(a, t); return [...Array(n + 1)].map((_, k) => { const q = k / n * 6.2832, d = V.add(V.mul(a, Math.cos(q)), V.mul(b, Math.sin(q) * 1.5)); return { p: V.add(pts[i], V.mul(d, r0)), n: V.norm(d) }; }); };
            let B = ring(0); for (let i = 1; i < pts.length; i++) { const C = ring(i); for (let k = 0; k < n; k++) { m.tri(B[k].p, B[k + 1].p, C[k + 1].p, B[k].n, B[k + 1].n, C[k + 1].n, col, col, col, f); m.tri(B[k].p, C[k + 1].p, C[k].p, B[k].n, C[k + 1].n, C[k].n, col, col, col, f); } B = C; }
            return pts;
        };
        // 눈부심 막이 (둥근 덮개): 가운데가 솟고 양옆이 내려간다
        const N2 = 48, top = (x) => 209 + Math.pow(Math.abs(x) / hw, 2.2) * 17, lip = (x) => 226 + Math.pow(Math.abs(x) / hw, 2.4) * 14;
        for (let i = 0; i < N2; i++) { const x0 = -hw * 1.15 + i / N2 * hw * 2.3, x1 = -hw * 1.15 + (i + 1) / N2 * hw * 2.3, rows = [[top, 1.75], [(x) => top(x) + 1, 1.45], [(x) => top(x) + 5, 1.15], [(x) => lip(x) - 3, 0.95], [lip, 0.9]];
            for (let k = 0; k < rows.length - 1; k++) { const g = (x, q) => A(x * (1.0), q[0](x), q[1]), ny = [1, 0.95, 0.6, 0.1][k], nz = [0.05, 0.3, 0.8, 1][k], nn = (x) => V.norm([x / hw * 0.35, ny, nz]); const a = g(x0, rows[k]), b = g(x1, rows[k]), c = g(x1, rows[k + 1]), d = g(x0, rows[k + 1]); m.tri(a, b, c, nn(x0), nn(x1), nn(x1), HOOD, HOOD, HOOD, 0); m.tri(a, c, d, nn(x0), nn(x1), nn(x0), HOOD, HOOD, HOOD, 0); }
            Q(A(x0, lip(x0), 0.9), A(x1, lip(x1), 0.9), A(x1, lip(x1) + 3.2, 0.93), A(x0, lip(x0) + 3.2, 0.93), RUB); }
        // 계기판 바탕 (그늘진 위쪽 → 밝은 아래쪽)
        for (let i = 0; i < 24; i++) for (let j = 0; j < 4; j++) { const x0 = -hw * 1.15 + i / 24 * hw * 2.3, x1 = -hw * 1.15 + (i + 1) / 24 * hw * 2.3, y0 = 224 + j * 23, y1 = y0 + 23, n = V.norm([0, 0.22, 1]), c0 = shade(BODY, [0.42, 0.72, 0.9, 1][j]), c1 = shade(BODY, [0.72, 0.9, 1, 1][j]), a = A(x0, y0, 1.0), b = A(x1, y0, 1.0), c = A(x1, y1, 0.97), d = A(x0, y1, 0.97); m.tri(a, b, c, n, n, n, c0, c0, c1, 0); m.tri(a, c, d, n, n, n, c0, c1, c1, 0); }
        // 화면 틀 + 둘레 단추 [가운데 x, 위 y, 너비, 높이]
        for (const [cx, y, w, h] of CK_MFD(hw)) {
            box(cx - w / 2 - 7, y - 6, cx + w / 2 + 7, y + h + 7, 0.985, 0.03, DARK, 0, shade(DARK, 1.6)); box(cx - w / 2 - 1.2, y - 1.2, cx + w / 2 + 1.2, y + h + 1.2, 0.955, 0.004, BLK, 6);
            const nb = Math.floor(w / 15); for (let k = 0; k < nb; k++) for (const yy of [y - 4.8, y + h + 2.4]) { const bx = cx - w / 2 + (k + 0.5) * w / nb; box(bx - 3, yy, bx + 3, yy + 3.2, 0.955, 0.007, EDGE); }
            for (let k = 0; k < 4; k++) for (const sx of [cx - w / 2 - 5.6, cx + w / 2 + 2.4]) { const by = y + (k + 0.5) * h / 4; box(sx, by - 2.6, sx + 3.2, by + 2.6, 0.955, 0.007, EDGE); }
            for (const [sx, sy] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) knob(cx + sx * (w / 2 + 4.2), sy ? y + h + 4.6 : y - 3.4, 1.1, 0.955, 0.004, EDGE);
        }
        // 화면 사이 · 옆의 손잡이와 스위치
        const gap = CK_MFD(hw), G0 = (gap[0][0] + gap[0][2] / 2 + gap[1][0] - gap[1][2] / 2) / 2;
        for (const s of [-1, 1]) { knob(s * G0, 246, 4.2, 0.98, 0.03, DARK); knob(s * G0, 260, 3.4, 0.98, 0.025, EDGE); for (let k = 0; k < 3; k++) { box(s * G0 - 3.4, 270 + k * 9, s * G0 + 3.4, 276 + k * 9, 0.98, 0.006, BLK); box(s * G0 - 0.9, 270.5 + k * 9, s * G0 + 0.9, 274 + k * 9, 0.974, 0.03, [0.75, 0.76, 0.8]); } }
        for (const s of [-1, 1]) {   // 양쪽 콘솔
            const x0 = s * (hw - 26), x1 = s * hw * 1.2; Q(A(x0, 262, 0.95), A(x1, 246, 0.95), A(x1, 330, 0.55), A(x0 - s * 8, 330, 0.6), shade(BODY, 0.55)); Q(A(x0, 262, 0.95), A(x0 - s * 8, 330, 0.6), A(x0 - s * 8, 345, 0.62), A(x0, 300, 0.97), shade(BODY, 0.3));
            for (let k = 0; k < 4; k++) { const y = 268 + k * 9, x = s * (hw - 18 + k * 1.5), d = 0.9 - k * 0.07; box(x - 4.5, y, x + 4.5, y + 5, d, 0.012, k === 1 ? YEL : DARK); box(x - 1.6, y + 1.2, x + 1.6, y + 3.4, d - 0.013, 0.01, k === 2 ? RED : EDGE); }
        }
        // 창틀: 앞 유리 테두리 + 고무 띠 + 나사
        for (const s of [-1, 1]) {
            const P = [[hw + 6, 246, 1.05], [hw - 8, 190, 1.12], [hw - 24, 120, 1.2], [hw - 58, 52, 1.28], [hw - 118, 2, 1.32], [hw - 170, -26, 1.34]].map((q) => A(s * q[0], q[1], q[2]));
            const c = tube(P, 0.42, hex("#3a3d46")); tube(P.map((q) => V.add(V.mul(q, 0.985), [-s * 0.33, -0.12, 0])), 0.1, RUB, 8);
            for (let i = 3; i < c.length - 2; i += 3) { const q = V.mul(c[i], 0.955), e = 0.055; m.quad([q[0] - e, q[1] - e, q[2]], [q[0] + e, q[1] - e, q[2]], [q[0] + e, q[1] + e, q[2]], [q[0] - e, q[1] + e, q[2]], hex("#8d93a2"), 0); }
            tube([[hw + 40, 252, 0.8], [hw + 6, 236, 1.0], [hw - 30, 228, 1.25]].map((q) => A(s * q[0], q[1], q[2])), 0.3, hex("#33363e"));
            // 앞 유리판(HUD) 받침
            const g = 104; box(s * g - 1.6, 196, s * g + 1.6, 216, 1.3, 0.04, EDGE); tube([A(s * g, 214, 1.27), A(s * g, 140, 1.27), A(s * (g - 1), 72, 1.27), A(s * (g - 14), 62, 1.27)], 0.055, hex("#1c1e24"), 8);
        }
        tube([A(-90, 62, 1.27), A(0, 60.5, 1.27), A(90, 62, 1.27)], 0.055, hex("#1c1e24"), 8);
        box(-34, 206, 34, 220, 1.2, 0.09, hex("#202229")); box(-22, 209, 22, 213, 1.11, 0.004, hex("#0a1a14"), 6);   // HUD 투영기
            m.gloss = 0.12; const u = m.up(gl); u.gloss = 0.1; return u;
    }
    const CK_MFD = (hw) => { const w = hw > 250 ? 96 : hw > 215 ? 84 : 70, L = [[-(w + 34), 238, w, 60], [0, 236, 88, 63], [w + 34, 238, w, 60]]; return L; };

    // ---------------- 고화질용 세계: 지형(부드러운 법선 · 구역별) · 물 · 식물 인스턴스 · 구름
    function buildHQ(gl, H, seed, alp) {
        const rnd = Px.rnd(seed + 5), n1 = N + 1, at = (i, j) => H[Math.max(0, Math.min(N, j)) * n1 + Math.max(0, Math.min(N, i))];
        const LC = TH.land.map(hex), TC = TH.tree.map(hex), AS = hex(TH.asph[0]), canopy = (TH.treeN === undefined || TH.treeN >= 0.5) && TH.treeK !== "spike", tmax = TH.treeMax || 240, SHC = hex(TH.sh), MID = hex(TH.mid2), DEEP = hex(TH.deep);
        const tAvg = V.mul(TC.reduce((a, b) => V.add(a, b), [0, 0, 0]), 1 / TC.length);
        const lAvg = V.mul(LC.reduce((a, b) => V.add(a, b), [0, 0, 0]), 1 / LC.length), drop = (x, z, h) => { for (const b of PADS) if (!b.sea && Math.abs(h - b.y) < 0.3 && Math.hypot(x - b.x, z - b.z) < b.r * 1.5 + 60) return h - (b.kind === 'runway' || b.kind === 'village' || b.kind === 'lift' ? 0.25 : 1.2); return h; };
        const vb = new Float32Array(n1 * n1 * 10), wb = new Float32Array(n1 * n1 * 10);
        for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
            const o = (j * n1 + i) * 10, x = i * CELL - HALF, z = j * CELL - HALF, h = at(i, j), n = V.norm([(at(i - 1, j) - at(i + 1, j)), CELL * 2, (at(i, j - 1) - at(i, j + 1))]);
            const q = fbm(x * 0.0042, z * 0.0042, 3) * 13, k0 = Math.floor(q) % LC.length; let col = V.lerp(LC[k0], LC[(k0 + 1) % LC.length], sstep(0.15, 0.95, q - Math.floor(q)));
            if (canopy) { const fm = fbm(x * 0.0009 + 3, z * 0.0009 + 8, 3), k = sstep(0.4, 0.6, fm) * (1 - sstep(tmax - 50, tmax, h)); col = V.lerp(col, V.mul(V.lerp(TC[Math.floor(vn(x * 0.02, z * 0.02) * 97) % TC.length], tAvg, 0.5), 0.72), k * 0.8); }
            col = V.lerp(col, lAvg, 0.38); const cm = cityOf(x, z); vb.set([x, drop(x, z, h), z, n[0], n[1], n[2], col[0], col[1], col[2], 4 + 0.9 * Math.min(1, cm)], o);
            const d = Math.max(-0.2, Math.min(1, -h / 45)), wc = d < 0.3 ? V.lerp(SHC, MID, Math.max(0, d / 0.3)) : V.lerp(MID, DEEP, Math.min(1, (d - 0.3) / 0.5)); wb.set([x, 0, z, d, 1, 0, wc[0], wc[1], wc[2], 2], o);
        }
        const ti = new Uint32Array(N * N * 6), wi2 = [], ch = []; let tp = 0;
        for (let cj = 0; cj < NCH; cj++) for (let ci = 0; ci < NCH; ci++) {
            const c = { x: (ci + 0.5) * CHW - HALF, z: (cj + 0.5) * CHW - HALF, t0: tp, w0: wi2.length, lo: 1e9, hi: -1e9, pl: null };
            for (let j = cj * CHK; j < (cj + 1) * CHK; j++) for (let i = ci * CHK; i < (ci + 1) * CHK; i++) {
                const a = j * n1 + i, b = a + 1, d = a + n1, e = d + 1, lo = Math.min(H[a], H[b], H[d], H[e]), hi = Math.max(H[a], H[b], H[d], H[e]); c.lo = Math.min(c.lo, lo); c.hi = Math.max(c.hi, hi);
                if (hi > -12) { ti[tp++] = a; ti[tp++] = d; ti[tp++] = e; ti[tp++] = a; ti[tp++] = e; ti[tp++] = b; }
                if (lo < 1) wi2.push(a, d, e, a, e, b);
            }
            c.tn = tp - c.t0; c.wn = wi2.length - c.w0; c.lo = Math.max(-12, c.lo); ch.push(c);
        }
        const buf = (d, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
        // 바깥 바다 (세계 끝 너머)
        const far = 26000, sk = new SM(), dc = DEEP; for (const [x0, z0, x1, z1] of [[-far, -far, far, -HALF], [-far, HALF, far, far], [-far, -HALF, -HALF, HALF], [HALF, -HALF, far, HALF]]) { const nn = [1, 1, 0]; sk.tri([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], nn, nn, nn, dc, dc, dc, 2); sk.tri([x0, 0, z0], [x1, 0, z1], [x1, 0, z0], nn, nn, nn, dc, dc, dc, 2); }
        // 식물 · 바위: 구역마다 목록으로 모은다 [x y z 크기 · r g b 회전]
        const hAt = (x, z) => { const gx = (x + HALF) / CELL, gz = (z + HALF) / CELL, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j; return fx > fz ? at(i, j) + (at(i + 1, j) - at(i, j)) * fx + (at(i + 1, j + 1) - at(i + 1, j)) * fz : at(i, j) + (at(i + 1, j + 1) - at(i, j + 1)) * fx + (at(i, j + 1) - at(i, j)) * fz; };
        const slope = (x, z) => { const e = 20; return Math.hypot(hAt(x + e, z) - hAt(x - e, z), hAt(x, z + e) - hAt(x, z - e)) / (2 * e); };
        const chi = (x, z) => Math.max(0, Math.min(NCH - 1, Math.floor((z + HALF) / CHW))) * NCH + Math.max(0, Math.min(NCH - 1, Math.floor((x + HALF) / CHW)));
        const PT = PADS.map((b) => [b.x, b.z, b.r]), padNear = (x, z, m) => PT.some((b) => Math.abs(x - b[0]) < b[2] + m && Math.hypot(x - b[0], z - b[1]) < b[2] + m), offPath = (x, z, m) => { if (!CARVE) return true; const c = CARVE.near(x, z); return !c || c.d > m; };
        const sets = { tree: ch.map(() => []), low: ch.map(() => []), rock: ch.map(() => []) }, tk = TH.treeK || "pine", dens = TH.treeN === undefined ? 1 : TH.treeN;
        const NT = Math.round(560000 * TREE_K * Math.min(1.15, dens));
        for (let k = 0; k < NT; k++) {
            const x = (rnd() * 2 - 1) * HALF * 0.97, z = (rnd() * 2 - 1) * HALF * 0.97, r0 = rnd(); if (r0 > 0.95) continue;
            const h = hAt(x, z); if (h < 5 || h > tmax) continue; const fm = fbm(x * 0.0009 + 3, z * 0.0009 + 8, 3); if (r0 > 0.1 + sstep(0.38, 0.62, fm) * 0.9) continue;   // 숲 무리는 빽빽하게 · 들판은 드문드문
            if (h > tmax - 60 && rnd() < (h - tmax + 60) / 60) continue; if (cityOf(x, z) > 0.1 || slope(x, z) > 0.95 || padNear(x, z, 90) || !offPath(x, z, 58) || (alp && alp.near(x, z))) continue;
            const c = V.mul(TC[Math.floor(rnd() * TC.length)], 0.8 + rnd() * 0.4), sc = (tk === "pine" ? 15 + rnd() * 15 : tk === "round" ? 14 + rnd() * 11 : tk === "palm" ? 15 + rnd() * 10 : tk === "cactus" ? 7 + rnd() * 8 : 14 + Math.pow(rnd(), 3) * 46);
            sets.tree[chi(x, z)].push(x, h - 0.4, z, sc, c[0], c[1], c[2], rnd() * 6.28);
        }
        const LN = Math.round(620000 * TREE_K * (TH.tuft === undefined ? 1 : TH.tuft));
        for (let k = 0; k < LN; k++) { const x = (rnd() * 2 - 1) * HALF * 0.97, z = (rnd() * 2 - 1) * HALF * 0.97, h = hAt(x, z); if (h < 4 || h > 230 || cityOf(x, z) > 0.1 || slope(x, z) > 0.8 || padNear(x, z, 12)) continue; const q = fbm(x * 0.0042, z * 0.0042, 3) * 13, c = V.mul(LC[Math.floor(q) % LC.length], 0.75 + rnd() * 0.35); sets.low[chi(x, z)].push(x, h - 0.1, z, 2.8 + rnd() * 4.2, c[0], c[1], c[2], rnd() * 6.28); }
        const RC = TH.rock.map(hex); for (let k = 0; k < 26000 * TREE_K; k++) { const x = (rnd() * 2 - 1) * HALF * 0.97, z = (rnd() * 2 - 1) * HALF * 0.97, h = hAt(x, z); if (h < 0.5 || cityOf(x, z) > 0.1 || padNear(x, z, 30) || !offPath(x, z, 45)) continue; if (slope(x, z) < 0.25 && rnd() < 0.6) continue; const c = V.mul(RC[k & 1], 0.8 + rnd() * 0.4); sets.rock[chi(x, z)].push(x, h, z, 3 + Math.pow(rnd(), 4) * 22, c[0], c[1], c[2], rnd() * 6.28); }
        const pack = (L) => { let n = 0; const off = L.map((a) => { const o = n; n += a.length; return [o / 8, a.length / 8]; }), d = new Float32Array(n); let p = 0; for (const a of L) { d.set(a, p); p += a.length; } return { b: buf(d), off, n: n / 8 }; };
        // 구름 덩어리
        const cl = []; for (let k = 0; k < 520; k++) { const x = (rnd() * 2 - 1) * HALF, z = (rnd() * 2 - 1) * HALF, y = 430 + rnd() * 260, w = 90 + rnd() * 170, m = 9 + Math.floor(rnd() * 9); for (let i = 0; i < m; i++) { const u = rnd() * 6.28, d = Math.sqrt(rnd()) * w, yy = rnd(), s = (55 + rnd() * 60) * (1 - d / w * 0.45); cl.push([x + Math.cos(u) * d, y + yy * yy * w * 0.42, z + Math.sin(u) * d * 0.7, s, yy * 0.9, rnd() * 6.28]); } }
        return { vb: buf(vb), ib: buf(ti, gl.ELEMENT_ARRAY_BUFFER), wb: buf(wb), wi: buf(new Uint32Array(wi2), gl.ELEMENT_ARRAY_BUFFER), skirt: sk.up(gl), ch, tree: pack(sets.tree), low: pack(sets.low), rock: pack(sets.rock), cl, kind: tk };
    }
    function freeHQ(gl, q) { if (!q) return; for (const b of [q.vb, q.ib, q.wb, q.wi, q.skirt.b, q.tree.b, q.low.b, q.rock.b]) gl.deleteBuffer(b); }

    // ---------------- 그리는 기계: 그림자 → 장면(HDR · MSAA) → 빛 번짐 → 마무리
    function makeHQ(gl) {
        if (!gl.texStorage2D || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) return null;
        const P1 = prog(gl, HQ_VS, HQ_FS), PI = prog(gl, HQ_IVS, HQ_FS), PS = prog(gl, HQ_SVS, HQ_SFS), PSI = prog(gl, HQ_SIVS, HQ_SFS), PK = prog(gl, HQ_QVS, HQ_SKYFS), PP = prog(gl, HQ_PVS, HQ_PFS), PD = prog(gl, HQ_QVS, HQ_DOWN), PU = prog(gl, HQ_QVS, HQ_UP), PF = prog(gl, HQ_QVS, HQ_POST);
        for (const p of [P1, PS]) p.A = { aP: 0, aN: 1, aC: 2, aF: 3 };
        // 이어 붙는 소음 그림 256: R 값 · GB 기울기
        const Z = 256, val = new Float32Array(Z * Z), tn = (x, y, f, s) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), g = (p, q) => h2(((p % f) + f) % f + s * 101, ((q % f) + f) % f + s * 57); return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
        let mn = 9, mxv = -9; for (let y = 0; y < Z; y++) for (let x = 0; x < Z; x++) { let s = 0, a = 0.5; for (let o = 0, f = 4; o < 6; o++, f *= 2, a *= 0.52) s += tn(x / Z * f, y / Z * f, f, o + 1) * a; val[y * Z + x] = s; mn = Math.min(mn, s); mxv = Math.max(mxv, s); }
        const px = new Uint8Array(Z * Z * 4), vv = (x, y) => (val[((y + Z) % Z) * Z + (x + Z) % Z] - mn) / (mxv - mn);
        for (let y = 0; y < Z; y++) for (let x = 0; x < Z; x++) { const o = (y * Z + x) * 4; px[o] = vv(x, y) * 255; px[o + 1] = Math.max(0, Math.min(255, 127.5 + (vv(x - 1, y) - vv(x + 1, y)) * 900)); px[o + 2] = Math.max(0, Math.min(255, 127.5 + (vv(x, y - 1) - vv(x, y + 1)) * 900)); px[o + 3] = 255; }
        const noise = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, noise); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, Z, Z, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const an = gl.getExtension("EXT_texture_filter_anisotropic"); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        // 그림자 지도 2장
        const SZ = 2048, shadowMap = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SZ, SZ); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); return { t, f }; };
        const SH = [shadowMap(), shadowMap()], quad = gl.createBuffer(), dyn = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const plants = {}, plant = (k, l) => plants[k + l] || (plants[k + l] = plantMesh(gl, k, l));
        let T = null, w = 0, h = 0;
        const colTex = (W2, H2) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W2, H2); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w: W2, h: H2 }; };
        function size(W2, H2) {
            if (T && w === W2 && h === H2) return; if (T) { gl.deleteFramebuffer(T.ms); gl.deleteRenderbuffer(T.rc); gl.deleteRenderbuffer(T.rd); for (const x of [T.col, ...T.mip]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } }
            w = W2; h = H2; const smp = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), ms = gl.createFramebuffer(), rc = gl.createRenderbuffer(), rd = gl.createRenderbuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, ms); gl.bindRenderbuffer(gl.RENDERBUFFER, rc); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, smp, gl.RGBA16F, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
            gl.bindRenderbuffer(gl.RENDERBUFFER, rd); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, smp, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
            const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE, mip = []; for (let k = 1; k <= 6; k++) mip.push(colTex(Math.max(2, w >> k), Math.max(2, h >> k)));
            T = { ms, rc, rd, col: colTex(w, h), mip, ok };
        }
        size(64, 64); if (!T.ok) return null;
        const planesOf = (m) => { const r = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]], a = r(3); return [0, 1, 2].flatMap((i) => { const b = r(i); return [a.map((v, k) => v + b[k]), a.map((v, k) => v - b[k])]; }); };
        const seen = (pl, c, lo, hi) => { const e = CHW / 2 + 12; for (const p of pl) if (p[0] * (c.x + (p[0] > 0 ? e : -e)) + p[1] * (p[1] > 0 ? hi : lo) + p[2] * (c.z + (p[2] > 0 ? e : -e)) + p[3] < 0) return false; return true; };
        const bind10 = (b) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); for (const [l, n, o] of [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 1, 36]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, o); } };
        const inst = (pr, pack, list, meshOf) => {   // 구역 목록마다 인스턴스 그리기
            for (const l of [4, 5]) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); }
            for (const [ci, lod] of list) { const [o, n] = pack.off[ci]; if (!n) continue; const m = meshOf(lod); bind10(m.b); gl.bindBuffer(gl.ARRAY_BUFFER, pack.b); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, o * 32); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, o * 32 + 16); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, n); tris += m.n / 3 * n; }
            for (const l of [4, 5]) { gl.vertexAttribDivisor(l, 0); gl.disableVertexAttribArray(l); }
        };
        let tris = 0; const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
        const tex = (u, t, loc) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); if (loc) gl.uniform1i(loc, u); };
        const blit = (pr, src, dst) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.f : null); gl.viewport(0, 0, dst ? dst.w : w, dst ? dst.h : h); tex(0, src.t, pr.U.uA); gl.uniform2f(pr.U.uPx, 1 / src.w, 1 / src.h); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
        function lightMat(sun, c, r) {   // 그림자 상자: 점 격자에 맞춰 떨림을 없앤다
            const L = lookAt(sun, [0, 0, 0], Math.abs(sun[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]), q = [0, 1, 2].map((k) => L[k] * c[0] + L[4 + k] * c[1] + L[8 + k] * c[2] + L[12 + k]), px2 = 2 * r / SZ; q[0] = Math.round(q[0] / px2) * px2; q[1] = Math.round(q[1] / px2) * px2;
            return mmul(new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / 3200, 0, -q[0] / r, -q[1] / r, q[2] / 3200, 1]), L);
        }
        // s: { eye, look, up, fov, asp, inT, SUN, W, TN, t, cam2, rush, hurt, objs(pr), pts, tunC, shadows }
        function frame(s) {
            tris = 0; const Q = s.W && s.W.hq, VP = mmul(persp(s.fov, s.asp, 1.4, 9500), lookAt(s.eye, s.look, s.up)), sunc = V.mul(lin(TH.sunc), s.inT ? 0 : TH.sunK || 2.7), hor = V.mul(lin(TH.hor), TH.skyK || 1), mid = V.mul(lin(TH.mid), TH.skyK || 1), top = V.mul(lin(TH.top), TH.skyK || 1), night = TH.night || 0;
            const skyA = s.inT ? [0.5, 0.48, 0.6] : V.add(V.mul(V.add(mid, top), 0.38), V.mul(lin(TH.amb), 0.75)), gnd = s.inT ? [0.34, 0.32, 0.42] : V.add(V.mul(lin(TH.amb), 0.45), V.mul(hor, 0.1)), fogD = TH.fogD || 3900;
            const cloud = V.add(V.mul(lin(hex(TH.cloud[0])), 0.55 * (TH.skyK || 1)), V.mul(sunc, 0.22)), cloudD = V.add(V.mul(lin(hex(TH.cloud[1])), 0.22), V.mul(mid, 0.35));
            const fwd = V.norm(V.sub(s.look, s.eye)), S0 = lightMat(s.SUN, V.add(s.eye, V.mul(fwd, s.cam2 ? 560 : 90)), s.cam2 ? 330 : 150), S1 = lightMat(s.SUN, V.add(s.eye, V.mul(fwd, 650)), 1050), shOn = !s.inT && s.shadows;
            const lodOf = (c) => { const d = Math.hypot(c.x - s.eye[0], c.z - s.eye[2]); return d < 760 ? 0 : d < 2000 ? 1 : 2; };
            const view = (M2, maxD) => { const pl = planesOf(M2), L = []; if (Q) Q.ch.forEach((c, i) => { if (Math.hypot(c.x - s.eye[0], c.z - s.eye[2]) < maxD && seen(pl, c, c.lo, c.hi + 45)) L.push(i); }); return L; };
            const terrain = (L, water) => { bind10(water ? Q.wb : Q.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, water ? Q.wi : Q.ib); for (const i of L) { const c = Q.ch[i], n = water ? c.wn : c.tn; if (n) { gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, (water ? c.w0 : c.t0) * 4); tris += n / 3; } } };
            gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
            if (shOn) for (let k = 0; k < 2; k++) {
                const M2 = k ? S1 : S0, L = view(M2, 3200); gl.bindFramebuffer(gl.FRAMEBUFFER, SH[k].f); gl.viewport(0, 0, SZ, SZ); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3);
                gl.useProgram(PS.p); gl.uniformMatrix4fv(PS.U.uVP, false, M2); gl.uniformMatrix4fv(PS.U.uM, false, I4); terrain(L, false); s.objs(PS, true, k);
                gl.useProgram(PSI.p); gl.uniformMatrix4fv(PSI.U.uVP, false, M2); inst(PSI, Q.tree, L.map((i) => [i, k ? 2 : Math.min(1, lodOf(Q.ch[i]))]), (l) => plant(Q.kind, l)); if (!k) inst(PSI, Q.rock, L.map((i) => [i, 0]), () => plant("rock", 0));
                gl.disable(gl.POLYGON_OFFSET_FILL);
            }
            const uni = (p) => { const U = p.U; gl.useProgram(p.p); gl.uniform3fv(U.uCam, s.eye); gl.uniform3fv(U.uSun, s.SUN); gl.uniform3fv(U.uSunC, sunc); gl.uniform3fv(U.uSkyA, skyA); gl.uniform3fv(U.uGnd, gnd); gl.uniform3fv(U.uHor, hor); gl.uniform3fv(U.uMid, mid); gl.uniform3fv(U.uTop, top); gl.uniform1f(U.uT, s.t); gl.uniform1f(U.uTime, s.t); gl.uniform1f(U.uFogD, fogD); gl.uniform1f(U.uNight, night); gl.uniform1f(U.uTun, s.inT ? 1 : 0); gl.uniform3fv(U.uTunC, s.tunC); tex(0, noise, U.uNoise); gl.uniformMatrix4fv(U.uVP, false, VP);
                if (U.uS0) { gl.uniformMatrix4fv(U.uS0, false, S0); gl.uniformMatrix4fv(U.uS1, false, S1); } if (U.uSh0) { tex(1, SH[0].t, U.uSh0); tex(2, SH[1].t, U.uSh1); }
                gl.uniform1f(U.uShOn, shOn ? 1 : 0); gl.uniform1f(U.uLava, TH.lava); gl.uniform3fv(U.uRock, lin(hex(TH.rock[0]))); gl.uniform3fv(U.uSnow, lin(hex(TH.snow))); gl.uniform3fv(U.uSand, lin(hex(TH.sand))); gl.uniform3fv(U.uAsph, V.mul(lin(hex(TH.asph[0])), 0.55)); gl.uniform1f(U.uSnowH, TH.snowH || 285); gl.uniform1f(U.uEmis, 0); gl.uniform1f(U.uGloss, 0); gl.uniform3f(U.uTint, 1, 1, 1); gl.uniform3fv(U.uCl, cloud); gl.uniform3fv(U.uClD, cloudD); gl.uniform3f(U.uTrunk, 0.36, 0.26, 0.2); };
            gl.bindFramebuffer(gl.FRAMEBUFFER, T.ms); gl.viewport(0, 0, w, h); gl.clearColor(...(s.inT ? s.tunC : hor), 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            const VL = s.inT ? [] : view(VP, 9300);
            if (!s.inT) {
                uni(PI); gl.uniform1f(PI.U.uEmis, 0); const near = VL.map((i) => [i, lodOf(Q.ch[i])]).sort((a, b) => a[1] - b[1]);
                if (TH.treeGlow) gl.uniform1f(PI.U.uGloss, 0.9); inst(PI, Q.tree, near.filter((q) => Math.hypot(Q.ch[q[0]].x - s.eye[0], Q.ch[q[0]].z - s.eye[2]) < 7500), (l) => plant(Q.kind, l)); gl.uniform1f(PI.U.uGloss, 0);
                inst(PI, Q.low, near.filter((q) => q[1] === 0), () => plant(TH.lowK || "grass", 0)); inst(PI, Q.rock, near.filter((q) => q[1] < 2), () => plant("rock", 0));
            }
            uni(P1); gl.uniformMatrix4fv(P1.U.uM, false, I4); if (!s.inT) terrain(VL, false); s.objs(P1, false, 0);
            gl.uniformMatrix4fv(P1.U.uM, false, I4); gl.uniform1f(P1.U.uEmis, 0); gl.uniform1f(P1.U.uGloss, 0); gl.uniform3f(P1.U.uTint, 1, 1, 1);
            if (!s.inT) { terrain(VL, true); bind10(Q.skirt.b); gl.drawArrays(gl.TRIANGLES, 0, Q.skirt.n);
                uni(PK); gl.uniformMatrix4fv(PK.U.uInv, false, invert(VP)); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.bindBuffer(gl.ARRAY_BUFFER, quad); for (const l of [1, 2, 3]) gl.disableVertexAttribArray(l); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthFunc(gl.LESS); }
            // 구름 → 연기 · 불꽃 (먼 것부터 섞는다)
            const z = V.norm(V.sub(s.eye, s.look)), R = V.norm(V.cross(s.up, z)), U2 = V.cross(z, R); uni(PP); gl.uniform3fv(PP.U.uR, R); gl.uniform3fv(PP.U.uU, U2); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
            const puffs = (L, kind) => { if (!L.length) return; const d = new Float32Array(L.length * 9); L.forEach((q, i) => d.set(q, i * 9)); gl.uniform1f(PP.U.uKind, kind); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); for (const l of [1, 2, 3]) gl.disableVertexAttribArray(l); gl.bindBuffer(gl.ARRAY_BUFFER, dyn); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); for (const [l, n, o] of [[4, 4, 0], [5, 4, 16], [6, 1, 32]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 36, o); gl.vertexAttribDivisor(l, 1); } gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.length); for (const l of [4, 5, 6]) { gl.vertexAttribDivisor(l, 0); gl.disableVertexAttribArray(l); } };
            if (!s.inT && !s.cam2 && !TH.noCloud) { const L = []; for (const c of Q.cl) { const d = [c[0] - s.eye[0], c[1] - s.eye[1], c[2] - s.eye[2]], f = V.dot(d, fwd); if (f < -c[3] || f > 5600) continue; const l = V.len(d); if (l > 5600 || f < l * 0.35 && l > 300) continue; L.push([f, c]); } L.sort((a, b) => b[0] - a[0]); puffs(L.map(([, c]) => [c[0], c[1], c[2], c[3], c[4], 0, 0, TH.cloudA || 0.8, c[5]]), 1); }
            puffs(s.pts, 0); gl.disable(gl.BLEND); gl.depthMask(true);
            // 조종석: 깊이를 지우고 카메라에 붙여 그린다 (시야각은 늘 같게 — 계기 글자와 맞추기 위해)
            if (s.cock) {
                gl.clear(gl.DEPTH_BUFFER_BIT); uni(P1); const PM = persp(1.1, s.asp, 0.5, 200), SHM = new Float32Array(I4); SHM[12] = s.ck[0]; SHM[13] = s.ck[1];
                gl.uniformMatrix4fv(P1.U.uVP, false, mmul(mmul(SHM, PM), lookAt(s.eye, s.look, s.up))); gl.uniformMatrix4fv(P1.U.uM, false, new Float32Array([R[0], R[1], R[2], 0, U2[0], U2[1], U2[2], 0, z[0], z[1], z[2], 0, s.eye[0], s.eye[1], s.eye[2], 1]));
                gl.uniform1f(P1.U.uCk, 1); gl.uniform1f(P1.U.uGloss, 0.1); bind10(s.cock.b); gl.drawArrays(gl.TRIANGLES, 0, s.cock.n); gl.uniform1f(P1.U.uCk, 0);
            }
            // 마무리
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.col.f); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.disable(gl.DEPTH_TEST);
            gl.useProgram(PD.p); T.mip.forEach((m, k) => { gl.uniform1f(PD.U.uTh, k ? 0 : 0.95); blit(PD, k ? T.mip[k - 1] : T.col, m); });
            gl.useProgram(PU.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let k = T.mip.length - 1; k > 0; k--) blit(PU, T.mip[k], T.mip[k - 1]); gl.disable(gl.BLEND);
            gl.useProgram(PF.p); const U = PF.U, sw = V.add(s.eye, V.mul(s.SUN, 5000)), cx = VP[0] * sw[0] + VP[4] * sw[1] + VP[8] * sw[2] + VP[12], cy = VP[1] * sw[0] + VP[5] * sw[1] + VP[9] * sw[2] + VP[13], cw = VP[3] * sw[0] + VP[7] * sw[1] + VP[11] * sw[2] + VP[15], sx = cx / cw * 0.5 + 0.5, sy = cy / cw * 0.5 + 0.5, on = cw > 0 && !s.inT ? Math.max(0, 1 - Math.max(0, Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5)) - 0.5) * 2.5) : 0;
            gl.uniform3f(U.uSunS, sx, sy, on); const sm = Math.max(...sunc, 0.01); gl.uniform3fv(U.uRay, V.mul(sunc, 0.13 / sm)); gl.uniform1f(U.uRush, s.rush); gl.uniform1f(U.uExp, s.inT ? 1.15 : (TH.exp || 1) * (s.cam2 ? 1.08 + 0.9 * night : 1)); gl.uniform1f(U.uBloom, 0.075); gl.uniform1f(U.uT, s.t % 10); gl.uniform1f(U.uHurt, s.hurt); tex(1, T.mip[0].t, U.uB); blit(PF, T.col, null);
            gl.activeTexture(gl.TEXTURE0); gl.enable(gl.DEPTH_TEST); return VP;
        }
        return { frame, size, get tris() { return tris; } };
    }

    // ---------------------------------------------------------------- 세계 만들기 (지형 · 도시 · 기지 · 터널 문 · 탈출 지점 · 나무 · 구름)
    function buildWorld(gl, seed, plan) {
        const rnd = Px.rnd(seed);
        const H = new Float32Array((N + 1) * (N + 1));
        for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = heightOf(i * CELL - HALF, j * CELL - HALF);
        const P = (i, j) => [i * CELL - HALF, Math.max(0, H[j * (N + 1) + i]), j * CELL - HALF];
        const C = { sand: hex(TH.sand), asph: TH.asph.map(hex), rock: TH.rock.map(hex), snow: hex(TH.snow), land: TH.land.map(hex), sh: hex(TH.sh), mid: hex(TH.mid2), deep: hex(TH.deep) };
        const terr = new MB(), canopy = (TH.treeN === undefined || TH.treeN >= 0.5) && TH.treeK !== "spike", TCT = TH.tree.map(hex), tmaxT = TH.treeMax || 240;
        for (let j = 0; j < (HQ ? 0 : N); j++) for (let i = 0; i < N; i++) {
            for (const t of [[[i, j], [i + 1, j], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i, j + 1]]]) {
                const ps = t.map(([a, b]) => P(a, b)), hs = t.map(([a, b]) => H[b * (N + 1) + a]);
                const hm = (hs[0] + hs[1] + hs[2]) / 3, cx = (ps[0][0] + ps[1][0] + ps[2][0]) / 3, cz = (ps[0][2] + ps[1][2] + ps[2][2]) / 3;
                const n = V.norm(V.cross(V.sub(ps[1], ps[0]), V.sub(ps[2], ps[0]))), ny = Math.abs(n[1]);
                let col, fl = 0;
                if (Math.max(...hs) <= 0) { const d = Math.min(1, -hm / 40); col = d < 0.25 ? C.sh : d < 0.7 ? C.mid : C.deep; fl = 2; }
                else if (hm < 2.2) col = C.sand;
                else if (cityOf(cx, cz) > 0.55) col = C.asph[(Math.floor(cx / 60) + Math.floor(cz / 60)) & 1];
                else if (hm > 250 + vn(cx * 0.02, cz * 0.02) * 60) col = C.snow;
                else if (ny < 0.6 || hm > (TH.treeMax || 240) - 10) col = C.rock[vn(cx * 0.03, cz * 0.03) > 0.5 ? 0 : 1];
                else { const q = fbm(cx * 0.006, cz * 0.006, 3) * 13, k0 = Math.floor(q) % C.land.length; col = V.lerp(C.land[k0], C.land[(k0 + 1) % C.land.length], sstep(0.55, 1, q - Math.floor(q))); if (canopy) {   // 숲 무리 자리: 땅을 나뭇잎 색으로 — 멀리서도 산이 숲으로 덮여 보이게
                    const fm = fbm(cx * 0.0009 + 3, cz * 0.0009 + 8, 3), k = sstep(0.42, 0.62, fm) * (1 - sstep(tmaxT - 40, tmaxT, hm));
                    if (k > 0) col = V.lerp(col, V.mul(TCT[Math.floor(vn(cx * 0.05, cz * 0.05) * 97) % TCT.length], 0.78), k * 0.85);
                } }
                if (fl !== 2) col = V.mul(col, 0.9 + vn(cx * 0.045, cz * 0.045) * 0.2);   // 같은 색이 넓게 이어지지 않게 밝기를 조금씩 바꾼다
                terr.tri(ps[0], ps[1], ps[2], col, fl);
            }
        }
        const city = new MB(), blds = [], grid = new Map();
        const addGrid = (b) => { blds.push(b); for (let gx = Math.floor(b.x0 / 60); gx <= Math.floor(b.x1 / 60); gx++) for (let gz = Math.floor(b.z0 / 60); gz <= Math.floor(b.z1 / 60); gz++) { const k = gx + "," + gz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); } };
        const BC = TH.bld.map(hex);
        for (const cc of CITIES) for (let bx = Math.floor((cc.x - cc.r) / 60) * 60; bx < cc.x + cc.r; bx += 60) for (let bz = Math.floor((cc.z - cc.r) / 60) * 60; bz < cc.z + cc.r; bz += 60) for (let q = 0; q < 4; q++) {
            const x = bx + 7 + (q & 1) * 24, z = bz + 7 + (q >> 1) * 24, cx = x + 11, cz = z + 11;
            if (cityOf(cx, cz) < 0.6 || heightOf(cx, cz) < 2 || rnd() > 0.85 || PADS.some((p) => Math.hypot(cx - p.x, cz - p.z) < p.r + 60)) continue;
            const dc = Math.min(...CITIES.map((q2) => Math.hypot(cx - q2.x, cz - q2.z) / q2.r)), w = 14 + rnd() * 8, d = 14 + rnd() * 8;
            const ht = 10 + Math.pow(rnd(), 2) * 75 * (1.25 - dc) + (dc < 0.25 && rnd() < 0.3 ? 60 : 0);
            const c = BC[Math.floor(rnd() * BC.length)], b = { x0: x, z0: z, x1: x + w, z1: z + d, h: 3 + ht };
            city.box(b.x0, 2, b.z0, b.x1, b.h, b.z1, c, 1, V.lerp(c, [1, 1, 1], 0.3));
            if (rnd() < 0.2) city.box(b.x0 + w * 0.3, b.h, b.z0 + d * 0.3, b.x1 - w * 0.3, b.h + 4, b.z1 - d * 0.3, hex("#c8cde0"));
            addGrid(b);
        }
        // 기지 · 터널 문 · 탈출 지점
        const base = new MB(), pad = hex("#4a4458"), pad2 = hex("#3a3548"), stripe = hex("#ffd479"), hang = hex("#6b6f86"), roof = hex("#8d91a8"), redl = hex("#ff6b81");
        const addB = (x0, y0, z0, x1, y1, z1, c, top) => { base.box(x0, y0, z0, x1, y1, z1, c, 0, top || c); addGrid({ x0, z0, x1, z1, h: y1 }); };
        for (const b of PADS) {
            const y = b.y, x = b.x, z = b.z;
            if (b.sea) for (const [ox, oz] of [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75], [0, 0]]) base.box(x + ox * b.r - 8, -5, z + oz * b.r - 8, x + ox * b.r + 8, y - 2, z + oz * b.r + 8, pad2);
            if (b.kind === "village" || b.kind === "lift" || (HQ && b.kind === "runway")) continue;
            base.box(x - b.r, y - 2, z - b.r, x + b.r, y, z + b.r, b.sea ? pad2 : pad, 0, pad);
            if (b.kind === "base") {
                for (let k = -4; k <= 4; k++) base.box(x - 3, y, z + k * 28 - 6, x + 3, y + 0.3, z + k * 28 + 6, stripe, 3, stripe);
                addB(x - 120, y, z - 120, x - 60, y + 22, z - 70, hang, roof); addB(x + 60, y, z + 70, x + 120, y + 22, z + 120, hang, roof);
                addB(x + 70, y, z - 120, x + 90, y + 60, z - 100, hex("#5d4f80"));
                base.box(x + 65, y + 60, z - 125, x + 95, y + 63, z - 95, roof); base.box(x + 78, y + 63, z - 112, x + 82, y + 70, z - 108, redl, 3, redl);
            } else if (b.kind === "gate") {   // 터널 문: 기둥 두 개 + 위 상자 + 빛나는 테두리 + 검은 구멍 (b.dir 쪽으로 들어간다)
                const f = b.dir, r = [-f[2], 0, f[0]], at = (a, h, c) => [x + r[0] * a + f[0] * c, y + h, z + r[2] * a + f[2] * c];
                const glow = hex(TH.strip[0]), dark = hex("#0c0a14"), stone = hex("#5a5068");
                for (const s of [-1, 1]) { const p0 = at(s * 30, 0, 0); base.box(p0[0] - 6, y, p0[2] - 6, p0[0] + 6, y + 46, p0[2] + 6, stone); }
                const pt = at(0, 0, 0); base.box(pt[0] - 36, y + 46, pt[2] - 36, pt[0] + 36, y + 54, pt[2] + 36, stone);
                base.quad(at(-24, 0, 1), at(24, 0, 1), at(24, 44, 1), at(-24, 44, 1), dark, 3);
                base.quad(at(-26, 44, 0.5), at(26, 44, 0.5), at(26, 46, 0.5), at(-26, 46, 0.5), glow, 3);
                for (const s of [-1, 1]) base.quad(at(s * 24, 0, 0.5), at(s * 26, 0, 0.5), at(s * 26, 46, 0.5), at(s * 24, 46, 0.5), glow, 3);
            } else if (b.kind === "exit") {   // 탈출 지점(DUN): 네 기둥 위 빛나는 피라미드
                const g = hex("#7ee0a0"), g2 = hex("#c8ffd8");
                for (const [ox, oz] of [[-40, -40], [40, -40], [-40, 40], [40, 40]]) base.box(x + ox - 4, y, z + oz - 4, x + ox + 4, y + 30, z + oz + 4, hex("#4a6a5a"));
                const tp = [x, y + 80, z], c4 = [[-40, -40], [40, -40], [40, 40], [-40, 40]].map(([a, c]) => [x + a, y + 30, z + c]);
                for (let k = 0; k < 4; k++) base.tri(c4[k], c4[(k + 1) % 4], tp, k & 1 ? g : g2, 3);
            }
        }
        const alp = TH.alpine ? buildAlps(base, addGrid, H, rnd) : null;
        // 나무 (행성마다 모양 · 밀도가 다르다 · 숲 무리로 몰아 심는다) + 풀 덤불
        const tree = new MB(), TC = TH.tree.map(hex), tk = TH.treeK || "pine", tmax = TH.treeMax || 240, tfl = TH.treeGlow ? 3 : 0, NT = Math.round(230000 * TREE_K * Math.min(1.1, TH.treeN === undefined ? 1 : TH.treeN));   // 삼각형이 너무 많아지지 않게 밀도 배율은 1.1 까지
        const offPath = (x, z) => { if (!CARVE) return true; const c = CARVE.near(x, z); return !c || c.d > 60; };
        const cone = (x, y0, z, s2, y1, c, n = 4, f = 0) => { const top = [x, y1, z], a0 = rnd() * 3, pts = [...Array(n)].map((_, a) => [x + Math.cos(a0 + a * 6.283 / n) * s2, y0, z + Math.sin(a0 + a * 6.283 / n) * s2]); for (let a = 0; a < n; a++) tree.tri(pts[a], pts[(a + 1) % n], top, c, f); };
        for (let k = 0; k < (HQ ? 0 : NT); k++) {
            const x = (rnd() * 2 - 1) * HALF * 0.95, z = (rnd() * 2 - 1) * HALF * 0.95;
            const fm = fbm(x * 0.0009 + 3, z * 0.0009 + 8, 3); if (rnd() > 0.32 + fm * fm * 2.4) continue;   // 숲 무리 (무리 안은 빽빽하게)
            const h = heightOf(x, z);
            if (h < 4 || h > tmax || cityOf(x, z) > 0.2 || PADS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + 130) || (alp && alp.near(x, z)) || !offPath(x, z)) continue;
            const s0 = 4.6 + rnd() * 4, t2 = 11 + rnd() * 13, c = V.mul(TC[Math.floor(rnd() * TC.length)], 0.88 + rnd() * 0.24);
            if (tk === "pine") { cone(x, h - 1, z, s0 * 1.1, h + t2 * 0.62, c); cone(x, h + t2 * 0.35, z, s0 * 0.72, h + t2 * 1.05, V.mul(c, 1.08)); }
            else if (tk === "round" || tk === "palm") {
                const cy = h + t2 * (tk === "palm" ? 1.0 : 0.6), rr = s0 * (tk === "palm" ? 1.5 : 1.35), ry = tk === "palm" ? rr * 0.45 : rr * 1.05, trunk = hex("#6a5038");
                if (tk === "palm") tree.box(x - 0.6, h - 1, z - 0.6, x + 0.6, cy, z + 0.6, trunk);
                const e = [[rr, 0, 0], [0, 0, rr], [-rr, 0, 0], [0, 0, -rr]].map(([a, , b]) => [x + a, cy, z + b]), T2 = [x, cy + ry, z], B2 = [x, cy - ry * 0.7, z];
                for (let a = 0; a < 4; a++) { tree.tri(e[a], e[(a + 1) % 4], T2, c); tree.tri(e[(a + 1) % 4], e[a], B2, V.mul(c, 0.8)); }
            }
            else if (tk === "cactus") { const w = 1.1 + rnd() * 0.6, hh = h + 6 + rnd() * 8; tree.box(x - w, h - 1, z - w, x + w, hh, z + w, c); if (rnd() < 0.6) tree.box(x + w, h + (hh - h) * 0.45, z - w * 0.7, x + w * 3.2, h + (hh - h) * 0.45 + w * 1.4, z + w * 0.7, c), tree.box(x + w * 2, h + (hh - h) * 0.45, z - w * 0.7, x + w * 3.2, h + (hh - h) * 0.8, z + w * 0.7, c); }
            else { cone(x, h - 1, z, s0 * 0.55, h + t2 * 2.2, c, 3, tfl); if (rnd() < 0.5) cone(x + s0, h - 1, z + s0 * 0.4, s0 * 0.35, h + t2 * 1.2, c, 3, tfl); }   // 수정 기둥
        }
        const tuftN = Math.round(30000 * TREE_K * (TH.tuft === undefined ? 1 : TH.tuft)), LC = TH.land.map(hex);
        for (let k = 0; k < (HQ ? 0 : tuftN); k++) {   // 풀 덤불: 낮게 날 때 땅이 빠르게 지나가는 느낌
            const x = (rnd() * 2 - 1) * HALF * 0.95, z = (rnd() * 2 - 1) * HALF * 0.95, h = heightOf(x, z);
            if (h < 3 || h > 200 || cityOf(x, z) > 0.2 || PADS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + 40)) continue;
            const c = V.mul(LC[Math.floor(rnd() * LC.length)], 0.62 + rnd() * 0.15), a = rnd() * 3.14, w = 1.6 + rnd() * 2, dx = Math.cos(a) * w, dz = Math.sin(a) * w;
            tree.tri([x - dx, h - 0.3, z - dz], [x + dx, h - 0.3, z + dz], [x + dx * 0.2, h + 1.8 + rnd() * 2.2, z + dz * 0.2], c);
        }
        // 구름
        const cloud = new MB(), cw = hex(TH.cloud[0]), cp = hex(TH.cloud[1]);
        for (let k = 0; k < (HQ ? 0 : 700); k++) {
            const x = (rnd() * 2 - 1) * HALF, z = (rnd() * 2 - 1) * HALF, y = 230 + rnd() * 140;
            for (let m = 0; m < 4 + rnd() * 4; m++) { const ox = (rnd() - 0.5) * 90, oz = (rnd() - 0.5) * 60, w = 25 + rnd() * 35, hh = 8 + rnd() * 12; cloud.box(x + ox - w, y + rnd() * 6, z + oz - w * 0.7, x + ox + w, y + hh, z + oz + w * 0.7, m & 1 ? cp : cw, 0, cw); }
        }
        return { H, blds, grid, alp, hq: HQ ? buildHQ(gl, H, seed, alp) : null, terr: terr.up(gl), city: city.up(gl), tree: tree.up(gl), cloud: cloud.up(gl), base: base.up(gl) };
    }
    function freeWorld(gl, W) { if (!W) return; freeHQ(gl, W.hq); for (const k of ["terr", "city", "tree", "cloud", "base"]) if (W[k]) gl.deleteBuffer(W[k].b); }

    // ---------------------------------------------------------------- 땅속 터널 (곡선 관 · 장애물)
    const TR = 24;   // 터널 반지름
    function buildTunnel(gl, seed) {
        const rnd = Px.rnd(seed), O = [0, -6000, 0], ctrl = [];
        let p = O.slice(), yaw = 0, pitch = 0;
        for (let k = 0; k < 34; k++) { ctrl.push(p.slice()); if (k > 1) { yaw += (rnd() - 0.5) * 0.9; pitch = Math.max(-0.35, Math.min(0.35, pitch + (rnd() - 0.5) * 0.45)); } const d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]; p = V.add(p, V.mul(d, 70)); }
        const cr = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return [0, 1, 2].map((i) => 0.5 * (2 * b[i] + (-a[i] + c[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 + (-a[i] + 3 * b[i] - 3 * c[i] + d[i]) * t3)); };
        const pts = [];
        for (let k = 1; k < ctrl.length - 2; k++) for (let i = 0; i < 18; i++) pts.push(cr(ctrl[k - 1], ctrl[k], ctrl[k + 1], ctrl[k + 2], i / 18));
        const P = [], T = [], R = [], U = [], Sd = [0];
        for (let i = 0; i < pts.length; i++) { P.push(pts[i]); if (i) Sd.push(Sd[i - 1] + V.len(V.sub(pts[i], pts[i - 1]))); }
        let r = null;
        for (let i = 0; i < P.length; i++) {
            const t = V.norm(V.sub(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]));
            r = r ? V.norm(V.sub(r, V.mul(t, V.dot(r, t)))) : V.norm(V.cross(t, [0, 1, 0]));
            T.push(t); R.push(r); U.push(V.cross(r, t));
        }
        const L = Sd[Sd.length - 1];
        const at = (s) => {   // 길이 s 위치의 점 · 방향
            s = Math.max(0, Math.min(L - 0.01, s)); let lo = 0, hi = Sd.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Sd[m] <= s) lo = m; else hi = m; }
            const k = (s - Sd[lo]) / ((Sd[hi] - Sd[lo]) || 1);
            return { p: V.lerp(P[lo], P[hi], k), t: V.norm(V.lerp(T[lo], T[hi], k)), r: V.norm(V.lerp(R[lo], R[hi], k)), u: V.norm(V.lerp(U[lo], U[hi], k)) };
        };
        // 관 메시
        const m = new MB(), SIDES = 12, c0 = hex(TH.tube[0]), c1 = hex(TH.tube[1]), g0 = hex(TH.strip[0]), g1 = hex(TH.strip[1]);
        const ring = (i) => [...Array(SIDES)].map((_, k) => { const a = (k / SIDES) * 6.283; return V.add(P[i], V.add(V.mul(R[i], Math.cos(a) * TR), V.mul(U[i], Math.sin(a) * TR))); });
        let prev = ring(0), seg = 0;
        for (let i = 3; i < P.length; i += 3, seg++) {
            const cur = ring(i), strip = seg % 6 === 0;
            for (let k = 0; k < SIDES; k++) m.quad(prev[k], prev[(k + 1) % SIDES], cur[(k + 1) % SIDES], cur[k], strip ? (k & 1 ? g0 : g1) : (k + seg) & 1 ? c0 : c1, strip ? 3 : 0);
            prev = cur;
        }
        // 장애물 · 기뢰 · 아이템
        const obs = [];
        for (let s = 240; s < L - 160; s += 95 + rnd() * 50) {
            const q = rnd(), a0 = rnd() * 6.283, w = (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 1.2);
            if (q < 0.3) obs.push({ s, type: "bar", a0, w });
            else if (q < 0.48) obs.push({ s, type: "cross", a0, w: w * 0.6 });
            else if (q < 0.68) obs.push({ s, type: "half", a0, w: w * 0.5 });
            else if (q < 0.88) for (let k = 0; k < 3; k++) { const aa = rnd() * 6.283, rr = rnd() * (TR - 8); obs.push({ s: s + k * 14, type: "mine", ox: Math.cos(aa) * rr, oy: Math.sin(aa) * rr, hp: 1 }); }
            else { const aa = rnd() * 6.283, rr = rnd() * (TR - 10); obs.push({ s, type: "item", ox: Math.cos(aa) * rr, oy: Math.sin(aa) * rr, kind: ["shield", "fuel", "ammo2", "ammo3", "ammo4"][Math.floor(rnd() * 5)] }); }
        }
        return { L, at, mesh: m.up(gl), obs };
    }

    // 우리 비행기: 둥근 몸통(단면 8각형을 이어 붙임) · 물방울 조종석 · 뒤로 젖힌 날개 · 쌍둥이 꼬리 · 분홍 줄무늬
    function planeMesh(gl) {
        const m = new MB(), W = hex("#f6f3fb"), L = hex("#cfc6e6"), PK = hex("#ff7eb6"), PK2 = hex("#ffb3d4"), GL = hex("#7fe3f0"), GL2 = hex("#d8fbff"), DK = hex("#3d3850"), GLOW = hex("#ffb86b");
        // 몸통: [z, 가로 반지름, 세로 반지름, 높이 중심]
        const SEC = [[-11.5, 0.05, 0.05, -0.1], [-10, 0.55, 0.45, -0.05], [-7.5, 1.05, 0.9, 0], [-4, 1.4, 1.2, 0.05], [0, 1.5, 1.25, 0.05], [3.5, 1.35, 1.1, 0], [6, 1.15, 0.9, 0], [7.4, 1.1, 0.85, 0]];
        const SIDES = 8, ring = (q) => [...Array(SIDES)].map((_, k) => { const a = (k / SIDES) * 6.283 + 0.39; return [Math.cos(a) * q[1], q[3] + Math.sin(a) * q[2], q[0]]; });
        for (let i = 0; i < SEC.length - 1; i++) {
            const A = ring(SEC[i]), B = ring(SEC[i + 1]);
            for (let k = 0; k < SIDES; k++) {
                const top = k === 1 || k === 2, belly = k === 5 || k === 6, side = !top && !belly;
                let col = belly ? L : W;
                if (side && i >= 2 && i <= 4) col = PK;                     // 옆구리 분홍 줄
                if (top && i === 5) col = PK2;
                if (i === 0) col = PK;                                       // 분홍 코끝
                m.quad(A[k], A[(k + 1) % SIDES], B[(k + 1) % SIDES], B[k], col);
            }
        }
        // 엔진 노즐 두 개 (안쪽은 주황빛)
        for (const x of [-0.6, 0.6]) {
            const P = (z, r) => [...Array(6)].map((_, k) => { const a = (k / 6) * 6.283; return [x + Math.cos(a) * r, -0.05 + Math.sin(a) * r, z]; });
            const A = P(6.6, 0.55), B = P(8.0, 0.5);
            for (let k = 0; k < 6; k++) m.quad(A[k], A[(k + 1) % 6], B[(k + 1) % 6], B[k], DK);
            for (let k = 0; k < 6; k++) m.tri(B[k], B[(k + 1) % 6], [x, -0.05, 7.9], GLOW, 3);
        }
        // 물방울 조종석
        const CS = [[-7.6, 0.02, 0.02], [-6.4, 0.5, 0.55], [-4.6, 0.72, 0.85], [-2.6, 0.6, 0.65], [-0.8, 0.02, 0.05]];
        const cring = (q) => [...Array(7)].map((_, k) => { const a = (k / 6) * 3.1416; return [Math.cos(a) * q[1], 1.05 + Math.sin(a) * q[2], q[0]]; });
        for (let i = 0; i < CS.length - 1; i++) { const A = cring(CS[i]), B = cring(CS[i + 1]); for (let k = 0; k < 6; k++) m.quad(A[k], A[k + 1], B[k + 1], B[k], k === 2 || k === 3 ? GL2 : GL); }
        // 날개 (두께 있음 · 뒤로 젖힘 · 분홍 날개 끝)
        for (const s of [-1, 1]) {
            const r0 = [s * 1.3, 0, -3.2], r1 = [s * 1.3, 0, 3.6], t1 = [s * 10.5, -0.35, 4.6], t0 = [s * 9.6, -0.35, 2.4], up = [0, 0.22, 0];
            m.quad(V.add(r0, up), V.add(r1, up), V.add(t1, up), V.add(t0, up), W);
            m.quad(r0, r1, t1, t0, L);
            m.quad(V.add(r0, up), V.add(t0, up), t0, r0, W);
            m.quad(V.add(t0, up), V.add(t1, up), [s * 11.2, -0.3, 4.9], [s * 10.6, -0.3, 2.2], PK);   // 날개 끝 분홍
            m.quad(t0, t1, [s * 11.2, -0.3, 4.9], [s * 10.6, -0.3, 2.2], PK);
            m.tri([s * 6.5, -0.12, 3.2], [s * 8.8, -0.25, 3.9], [s * 6.5, -0.12, 4.0], PK2);      // 날개 위 줄무늬
            // 앞쪽 작은 날개 (카나드)
            m.tri([s * 1.0, 0.1, -7], [s * 3.6, 0.05, -5.2], [s * 1.0, 0.1, -5.4], PK2);
            // 쌍둥이 꼬리 날개 (바깥으로 살짝 기울임)
            m.quad([s * 0.9, 0.8, 3.4], [s * 0.9, 0.8, 7.0], [s * 2.0, 4.6, 7.6], [s * 1.75, 4.6, 5.8], W);
            m.quad([s * 1.75, 4.6, 5.8], [s * 2.0, 4.6, 7.6], [s * 2.1, 5.2, 7.9], [s * 1.85, 5.2, 6.6], PK);
            // 수평 꼬리 날개
            m.tri([s * 1.0, 0.1, 4.6], [s * 4.8, -0.05, 7.4], [s * 1.0, 0.1, 7.2], L);
        }
        return m.up(gl);
    }
    function droneMesh(gl) {
        const m = new MB(), b = hex("#5b3f80"), r = hex("#ff6b81"), e = hex("#ffe27a");
        const T = [0, 1.6, 0], B = [0, -1.6, 0], F = [0, 0, -4], K = [0, 0, 3], Lp = [-2, 0, 0], Rp = [2, 0, 0];
        for (const [p, q] of [[F, Lp], [Lp, K], [K, Rp], [Rp, F]]) { m.tri(T, p, q, b); m.tri(B, p, q, b); }
        m.tri([-1.5, 0, -1], [-7, 0.5, 2.5], [-1.5, 0, 2], r); m.tri([1.5, 0, -1], [7, 0.5, 2.5], [1.5, 0, 2], r);
        m.box(-1.1, 0.2, -3.3, -0.3, 0.8, -2.6, e, 3); m.box(0.3, 0.2, -3.3, 1.1, 0.8, -2.6, e, 3);   // 빛나는 눈
        return m.up(gl);
    }
    function turretMesh(gl) {   // 포탑 받침 (포신은 따로 돌려 그린다)
        const m = new MB(), b = hex("#5b3f80"), d = hex("#3d3850"), r = hex("#ff6b81");
        m.box(-6, 0, -6, 6, 4, 6, d, 0, b); m.box(-4.5, 4, -4.5, 4.5, 9, 4.5, b, 0, hex("#7a5aa6")); m.box(-1.2, 9, -1.2, 1.2, 10.5, 1.2, r, 3, r);
        return m.up(gl);
    }
    function barrelMesh(gl) { const m = new MB(), c = hex("#2a2635"); m.box(-0.8, -0.8, -9, 0.8, 0.8, 0, c); m.box(-1.1, -1.1, -9.6, 1.1, 1.1, -8.4, hex("#ff6b81"), 3); return m.up(gl); }
    function ringMesh(gl, col) {
        const m = new MB(), c = hex(col), R = 22, r = 2.6, S = 22, T = 6;
        const p = (i, j) => { const a = (i / S) * 6.283, b = (j / T) * 6.283, k = R + Math.cos(b) * r; return [Math.cos(a) * k, Math.sin(a) * k, Math.sin(b) * r]; };
        for (let i = 0; i < S; i++) for (let j = 0; j < T; j++) m.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1), (i & 1) ? c : V.lerp(c, [1, 1, 1], 0.35));
        return m.up(gl);
    }
    function cubeMesh(gl) { const m = new MB(); m.box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5, [1, 1, 1]); return m.up(gl); }
    function flameMesh(gl) {
        const m = new MB(), o = hex("#ffb86b"), y = hex("#fff2a8");
        for (const x of [-0.6, 0.6]) { const tip = [x, -0.05, 1], q = [[x - 0.4, -0.45, 0], [x + 0.4, -0.45, 0], [x + 0.4, 0.35, 0], [x - 0.4, 0.35, 0]]; for (let k = 0; k < 4; k++) m.tri(q[k], q[(k + 1) % 4], tip, k & 1 ? o : y, 3); }
        return m.up(gl);
    }


    function barMesh(gl) { const m = new MB(), y = hex("#ffd479"), k = hex("#2a2635"); for (let i = -6; i < 6; i++) m.box(i * 4, -1.6, -1.6, i * 4 + 4, 1.6, 1.6, i & 1 ? y : k, 3); return m.up(gl); }
    function halfMesh(gl) {   // 반원 판 (+y 쪽 절반을 막는다) — 노랑/빨강 경고 줄무늬
        const m = new MB(), a = hex("#ff6b81"), b = hex("#ffd479"), S2 = 10;
        for (let i = 0; i < S2; i++) { const t0 = (i / S2) * Math.PI, t1 = ((i + 1) / S2) * Math.PI; m.tri([0, 0, 0], [Math.cos(t0) * TR, Math.sin(t0) * TR, 0], [Math.cos(t1) * TR, Math.sin(t1) * TR, 0], i & 1 ? a : b, 3); }
        return m.up(gl);
    }
    function mineMesh(gl) {   // 가시 달린 기뢰
        const m = new MB(), c = hex("#5b3f80"), r = hex("#ff6b81");
        m.box(-2.5, -2.5, -2.5, 2.5, 2.5, 2.5, c); for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const t = V.mul(d, 5), b = basis(V.norm(d.map((x) => x + 0.001))); m.tri(V.add(V.mul(b.r, 1.2), V.mul(d, 2)), V.add(V.mul(b.u, 1.2), V.mul(d, 2)), t, r, 3); m.tri(V.add(V.mul(b.r, -1.2), V.mul(d, 2)), V.add(V.mul(b.u, -1.2), V.mul(d, 2)), t, r, 3); }
        return m.up(gl);
    }
    function bossMesh(gl) {   // 보스: 큰 원반 몸통 + 날개 + 포 + 빛나는 눈
        const m = new MB(), b = hex("#4a3070"), b2 = hex("#6a4a9a"), r = hex("#ff6b81"), e = hex("#ffe27a"), SD = 10;
        const R0 = (k, rad, y) => { const a = (k / SD) * 6.283; return [Math.cos(a) * rad, y, Math.sin(a) * rad]; };
        for (let k = 0; k < SD; k++) { m.quad(R0(k, 6, 3), R0(k + 1, 6, 3), R0(k + 1, 14, 0), R0(k, 14, 0), k & 1 ? b : b2); m.quad(R0(k, 14, 0), R0(k + 1, 14, 0), R0(k + 1, 8, -3), R0(k, 8, -3), b); m.tri(R0(k, 6, 3), R0(k + 1, 6, 3), [0, 5, 0], b2); m.tri(R0(k, 8, -3), R0(k + 1, 8, -3), [0, -4, 0], b); }
        for (const s of [-1, 1]) { m.tri([s * 12, 0, -3], [s * 30, 1, 6], [s * 12, 0, 6], r); m.box(s * 30 - 1.5, -1, 2, s * 30 + 1.5, 6, 8, b2); m.box(s * 6 - 1, -1, -20, s * 6 + 1, 1, -10, hex("#2a2635")); }
        m.box(-3, 2, -13, -1, 4, -11, e, 3); m.box(1, 2, -13, 3, 4, -11, e, 3); m.box(-1, 5, -1, 1, 8, 1, r, 3);
        return m.up(gl);
    }

    // ---------------------------------------------------------------- 무기 (터미널 벨로시티처럼 앞으로 쏘는 무기 여러 종 + 드물게 얻는 섬멸탄)
    const WEAPONS = [
        { name: "레이저", ammo0: Infinity, rate: 0.13, col: "#7fe3f0" },
        { name: "블래스터", ammo0: 40, rate: 0.24, col: "#ff7eb6" },
        { name: "로켓", ammo0: 10, rate: 0.5, col: "#ffb86b" },
        { name: "유도 미사일", ammo0: 4, rate: 0.6, col: "#ffd479" },
        { name: "섬멸탄", ammo0: 1, rate: 1.5, col: "#ffffff" },
    ];
    const ITEM = { shield: ["#7ee0a0", "실드 +35"], fuel: ["#7fe3f0", "애프터버너 연료"], ammo2: ["#ff7eb6", "블래스터 +25"], ammo3: ["#ffb86b", "로켓 +6"], ammo4: ["#ffd479", "유도 미사일 +3"], ammo5: ["#ffffff", "섬멸탄 +1"] };
    const GOALTXT = { cp: "체크포인트 통과", base: "적 기지 파괴", kill: "드론 처치", tunnel: "땅속 터널 통과", boss: "보스 격파", exit: "탈출 지점으로" };

    function icon(ctx, s) {
        const g = ctx.createLinearGradient(0, 0, 0, s); g.addColorStop(0, "#2a1f4a"); g.addColorStop(0.5, "#b0507a"); g.addColorStop(0.72, "#ffb86b"); g.addColorStop(0.73, "#3a2f35"); g.addColorStop(1, "#1d1a26");
        ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = "#0c0a14"; ctx.fillRect(4, 26, 12, 9); ctx.fillStyle = "#7fe3f0"; ctx.fillRect(3, 25, 14, 1); ctx.fillRect(3, 25, 1, 10); ctx.fillRect(16, 25, 1, 10);
        ctx.fillStyle = "#ff6b81"; ctx.fillRect(34, 12, 6, 2); ctx.fillRect(36, 10, 2, 6);
        ctx.fillStyle = "#7fe3f0"; for (let i = 0; i < 4; i++) ctx.fillRect(22 + i * 3, 24 - i * 3, 2, 1);
        ctx.fillStyle = "#f6f3fb"; ctx.fillRect(16, 36, 18, 3); ctx.fillRect(23, 31, 4, 12); ctx.fillStyle = "#ff7eb6"; ctx.fillRect(16, 37, 4, 1); ctx.fillRect(30, 37, 4, 1); ctx.fillStyle = "#ffb86b"; ctx.fillRect(24, 43, 2, 2);
    }

    GameHub.register({
        id: "skyflight", name: "스카이 벨로시티", group: "액션", desc: "행성 10곳 미션 · 경주 모드 · 터널 · 보스 3D 비행 슈팅",
        help: "처음 화면에서 <b>미션 · 경주</b>를 고릅니다. 비행 중 <b>P</b> 를 누르면 멈춤 메뉴가 나오고, 거기서 설정과 조작법을 볼 수 있습니다.<br>" +
            "<b>← →</b> 돌기 · <b>↓</b> 올라가기 · <b>↑</b> 내려가기 · <b>Shift</b> 가속 · <b>Space</b> 쏘기 · <b>F</b> 미사일 · <b>1~5</b> 무기 · <b>R</b> 구르기 · <b>C</b> 시점 · <b>X</b> 뒤 보기 · <b>K J</b> 배경음 · 효과음 크기 · <b>M</b> 모두 끄기<br>" +
            "<b>미션</b>: 화면 위 목표를 차례로 끝냅니다. 실드가 0 이 되면 점수가 200 줄고 그 자리에서 다시 출격합니다.<br><b>경주</b>: 링을 차례로 지나 3바퀴. 낮게 날거나 상대 뒤에 붙으면 연료가 찹니다.",
        credits: "그림 · 소리 · 지형 · 기체 모두 코드로 만들었습니다 (외부 그림 · 소리 · 라이브러리 없음). 고전 게임의 미션 비행 방식과 링 경주 방식을 참고해 새로 만들었습니다. 제작: hunterkmyp · Claude",
        icon,
        start(api) {
            const layout = () => {   // 창 비율에 맞춰 논리 화면을 정한다 (세로 화면은 너비 384 에 높이를 늘린다)
                const asp = api.el && api.el.clientHeight > 200 ? api.el.clientWidth / api.el.clientHeight : 1.25;
                PT = asp < 1;
                if (PT) { VW = 384; VH = Math.max(470, Math.min(832, Math.round(VW / asp / 2) * 2)); SC = 2.4; }
                else { VH = 307; VW = Math.max(384, Math.min(window.SKY_TOUCH ? 690 : 560, Math.round(VH * asp / 2) * 2)); SC = 1024 / VH; }   // 넓은 모니터에서는 좌우를 비우지 않고 더 넓게 본다
                PB = PT && window.SKY_TOUCH ? 216 : 0;
            };
            layout();
            let OX = (VW - 384) / 2;
            const vf = (fy) => (PT ? 2 * Math.atan(Math.tan(fy / 2) * Math.min(1.7, Math.sqrt(VH / VW) * 1.15)) : fy);   // 세로 화면은 위아래 시야를 넓혀 좌우가 덜 잘리게
            const { c, ctx } = api.canvas(Math.round(VW * SC), Math.round(VH * SC)), P = api.PAL; ctx.setTransform(SC, 0, 0, SC, 0, 0); ctx.imageSmoothingEnabled = false;   // 글씨는 3배 캔버스에 선명하게 · 3D 는 그대로 픽셀
            const gc = document.createElement("canvas"); gc.width = Math.round(VW * Math.sqrt(3)); gc.height = Math.round(VH * Math.sqrt(3));   // 3D 해상도: 화소 3배
            const gl = gc.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" }) || gc.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: false });
            const FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
            const txt = (t, x, y, col, size = 11, al = "left", b) => { size = Math.max(6, size); ctx.font = `${b ? "bold " : ""}${size}px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = "top"; if (col === P.dim) col = "#d6dee8"; const o = Math.max(0.5, size * 0.07); ctx.fillStyle = "rgba(6,12,22,.62)"; ctx.fillText(t, x + o, y + o); ctx.fillText(t, x - o * 0.4, y + o * 0.6); ctx.fillStyle = col; ctx.fillText(t, x, y); };
            const fail = (t) => { ctx.fillStyle = P.bg; ctx.fillRect(0, 0, VW, VH); txt(t, VW / 2, VH / 2 - 6, P.ink, 11, "center"); return { stop() {}, key() {} }; };
            if (!gl) return fail("이 PC 에서는 3D(WebGL)를 쓸 수 없습니다");
            let G, sp; const M = {};
            try {
                G = prog(gl, VS, FS); sp = prog(gl, SVS, SFS);
                M.plane = planeMesh(gl); M.drone = droneMesh(gl); M.ring = ringMesh(gl, "#ffd479"); M.cube = cubeMesh(gl); M.flame = flameMesh(gl);
                M.turret = turretMesh(gl); M.barrel = barrelMesh(gl); M.bar = barMesh(gl); M.half = halfMesh(gl); M.mine = mineMesh(gl); M.boss = bossMesh(gl); M.ringW = ringMesh(gl, "#ffffff");
            } catch (err) { return fail("3D 준비 실패: " + String(err.message || err).slice(0, 40)); }
            let HR = null, rs = 1, cur = G, shPass = false; try { HR = makeHQ(gl); } catch (err) { console.warn("고화질 준비 실패", err); HR = null; }
            M.planeP = M.plane; if (HR) M.planeH = planeHQ(gl); const rivalMesh = (i) => (HQ ? M["rv" + i] || (M["rv" + i] = planeHQ(gl, RIVALS[i].mesh)) : M.planeP); M.drone.gloss = 0.5; M.boss.gloss = 0.5; M.turret.gloss = 0.3; M.barrel.gloss = 0.4;
            function setGfx(on) {   // 고화질 / 픽셀 화면 바꾸기 (세계는 부른 쪽에서 다시 만든다)
                HQ = !!(on && HR); M.plane = HQ ? M.planeH : M.planeP; cur = G; ctx.imageSmoothingEnabled = HQ;
                const k = HQ ? SC * rs : Math.sqrt(3); gc.width = Math.round(VW * k); gc.height = Math.round(VH * k); if (HQ) HR.size(gc.width, gc.height);
            }
            const skyBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            const trailBuf = gl.createBuffer(), fixProj = () => persp(vf(1.1), VW / VH, 1, 5200);
            let PROJ = fixProj();
            function relayout() {   // 비행 중에 폰을 돌려도 판은 그대로 두고 화면만 다시 잡는다
                const oW = VW, oH = VH; layout(); if (oW === VW && oH === VH) return;
                OX = (VW - 384) / 2; c.width = Math.round(VW * SC); c.height = Math.round(VH * SC); ctx.setTransform(SC, 0, 0, SC, 0, 0); PROJ = fixProj(); if (HR && oW !== VW) HR.cock = null; setGfx(HQ); camPos = null;
            }
            const UNLOCK_KEY = "game.skyflight.unlock";
            let unlock = 0, legacy = 0; try { unlock = Math.max(0, Math.min(MISSIONS.length - 1, Math.floor(Number(localStorage.getItem(UNLOCK_KEY)) || 0))); } catch { /* 무시 */ }
            try {   // 행성 3곳이던 때 화산(예전 7~9번)을 열어 둔 저장: 지금 화산(28~30번)도 그만큼 열어 준다
                if (!localStorage.getItem("game.skyflight.v")) { if (unlock >= 6 && unlock <= 8) localStorage.setItem("game.skyflight.legacy", String(unlock)); localStorage.setItem("game.skyflight.v", "2"); }
                legacy = Number(localStorage.getItem("game.skyflight.legacy")) || 0;
            } catch { /* 무시 */ }
            const canPlay = (i) => i <= unlock || (legacy >= 6 && i >= 27 && i <= 27 + legacy - 6);

            // ---------------- 상태
            let W = null, TN = null, mi = 0, goals = [], gi = 0, mode = "air", raf = 0, last = 0, t = 0, keys = {}, paused = false;
            const craft = 0; let hover = false, roll360 = null, rollCd = 0, rails = [0, 0, 0, 0], fxRings = [], rotorA = 0, mx = 0, my = 0, mouseT = -9, gNow = 1;
            const SHIPS = [   // 기체: 보통 속도 · 가속 속도 · 돌기 · 오르내리기 · 기울기 빠르기 · 색 · 날개 너비
                { name: "팔콘 (균형형)", cruise: 150, boost: 280, yaw: 1.3, pitch: 1.25, rollK: 3.5, tint: [1.18, 1.15, 1.2], wing: 1 },
                { name: "스트라이커 (속도형)", cruise: 165, boost: 315, yaw: 1.05, pitch: 1.05, rollK: 3, tint: [0.75, 1.0, 1.5], wing: 0.82 },
                { name: "스왈로 (선회형)", cruise: 140, boost: 255, yaw: 1.7, pitch: 1.55, rollK: 5, tint: [0.85, 1.4, 1.0], wing: 1.22 },
            ];
            const OPT_KEY = "game.skyflight.opts"; let ship = 0, keyHelp = true, gfx = true, vMus = 2, vFx = 2;
            try { const o = JSON.parse(localStorage.getItem(OPT_KEY) || "{}") || {}; ship = [0, 1, 2].includes(o.ship) ? o.ship : 0; TREE_K = o.trees === "low" ? 0.35 : 1; keyHelp = o.keys !== false; gfx = o.gfx !== "px"; const vl = (x) => ([0, 1, 2, 3].includes(x) ? x : 2); vMus = vl(o.vm); vFx = vl(o.vs); } catch { /* 무시 */ }
            const saveOpts = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify({ ship, trees: TREE_K < 1 ? "low" : "high", keys: keyHelp, gfx: gfx ? "hq" : "px", vm: vMus, vs: vFx })); } catch { /* 무시 */ } };
            setGfx(gfx);
            SND.start({ vm: vMus, ve: vFx });
            const volKey = (k) => { if (k === "k") vMus = (vMus + 3) % 4; else vFx = (vFx + 3) % 4; SND.set(vMus, vFx); saveOpts(); setTimeout(() => SND.fx("ok", { v: 0.35, j: 0 }), 80); msg = `배경음 ${SND.VNAME[vMus]} · 효과음 ${SND.VNAME[vFx]}`; msgT = 1.5; };   // K 배경음 · J 효과음 크기 (보통 → 작게 → 끔 → 크게)
            const SKEY = [0, -2, 1, 3, -3, 2, -1, -4, -2, 1], songFly = () => `fly${1 + MISSIONS[mi].p % 2}:${SKEY[MISSIONS[mi].p % 10]}`, songRace = () => `race${1 + rc % 2}:${SKEY[rc % 10]}`;   // 행성마다 곡과 조가 다르다
            function soundStep(dt) {
                const live = !menu && !paused && (mode === "air" || mode === "tunnel"), rc1 = game === "race"; let song = "menu:0";
                if (!menu) song = mode === "done" || mode === "over" ? (doneT > 3.5 ? "menu:0" : "") : mode === "tunnel" ? "tunnel:0" : boss ? "boss:0" : rc1 ? (race.cd > 0 ? "" : songRace()) : songFly();
                if (menu) { if (SND.playing()) { const a = [songFly(), songRace()]; if (menuSel > 0) a.reverse(); a.forEach(SND.preload); } } else if (rc1) SND.preload(songRace()); else if (SND.playing()) { const g = goals.find((q) => !q.done && (q.type === "boss" || q.type === "tunnel")); if (g) SND.preload(g.type + ":0"); }
                SND.step({ live, p: pl.p, F: F0, v: pl.speed, base: mode === "tunnel" ? 95 : SHIPS[ship].cruise, pitch: [1, 1.12, 0.9][ship], burn: live && !!keys.Shift && boost > 0.03 && !(rc1 && race.cd > 0), alt: mode === "air" ? pl.p[1] - ground(pl.p[0], pl.p[2]) : 60, cam, tun: mode === "tunnel", near: rc1 ? race.rivals.map((q) => q.p) : [...enemies.map((q) => q.p), ...(boss ? [boss.p] : [])], shield: rc1 ? 100 : shield, song }, dt);
            }
            const ON = window.SkyOnline || null;
            const NET = window.SkyBattle || null;   // 실시간 대전 (인터넷 판에만 있음)
            let room = null, lob = null, netRace = null, seenRn = 0;   // 인터넷 판에서만 있는 온라인 순위 (본 프로그램에는 없음)
            let menu = false, menuSel = 0;   // 처음 화면: 모드 고르기 (0 미션 · 1 경주)
            let game = "mission", rc = 0, race = null, rush = 0, raceData = {};
            try { raceData = JSON.parse(localStorage.getItem(RACE_KEY) || "{}"); } catch { raceData = {}; } if (!raceData || typeof raceData !== "object") raceData = {};
            let pl, tn, enemies, bullets, parts, trail, items, turrets, boss, shield, lives, inv, score, kills, msg, msgT, hurtT, flashT, boost, outT, cam = 0, camPos, spawnT, shotT, wi, ammo, doneT;

            const ground = (x, z) => {
                const gx = (x + HALF) / CELL, gz = (z + HALF) / CELL; if (gx < 0 || gz < 0 || gx >= N || gz >= N) return 0;
                const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, h = (a, b) => Math.max(0, W.H[b * (N + 1) + a]);
                return fx > fz ? h(i, j) + (h(i + 1, j) - h(i, j)) * fx + (h(i + 1, j + 1) - h(i + 1, j)) * fz : h(i, j) + (h(i + 1, j + 1) - h(i, j + 1)) * fx + (h(i, j + 1) - h(i, j)) * fz;
            };
            const inBld = (p, m = 1.5) => { const L = W.grid.get(Math.floor(p[0] / 60) + "," + Math.floor(p[2] / 60)); return L && L.find((b) => p[0] > b.x0 - m && p[0] < b.x1 + m && p[2] > b.z0 - m && p[2] < b.z1 + m && p[1] < b.h + m && p[1] > (b.y0 === undefined ? -1e9 : b.y0 - m)); };
            const solidTop = (x, z) => { const y = ground(x, z), b = inBld([x, -1, z], 6); return b ? Math.max(y, b.h) : y; };
            const hd = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
            const flat = () => cam === 2 && mode === "air";
            const dist3 = (a, b) => (flat() ? hd(a, b) : V.len(V.sub(a, b)));

            // ---------------- 미션 불러오기 (목표 자리 정하기 → 지형 만들기)
            function loadMission(i, newRun) {
                if (race && race.deco) gl.deleteBuffer(race.deco.b);
                game = "mission"; race = null; CARVE = null; mi = i; const ms = MISSIONS[i]; TH = THEMES[ms.p];
                const rnd = Px.rnd(911 + i * 131);
                const start = [-900, 140, 1500]; let cur = [start[0], start[2]], head = 0;
                const clampXZ = (x) => Math.max(-LIMIT + 700, Math.min(LIMIT - 700, x));
                const step = (d0, d1) => {
                    for (let tr = 0; tr < 14; tr++) {   // 설원 행성: 마을 · 호수 · 고가교 근처에는 기지 등을 두지 않는다
                        const h2 = head + (rnd() - 0.5) * 1.5 + (tr > 6 ? (rnd() - 0.5) * 3 : 0), d = d0 + rnd() * (d1 - d0), q = [clampXZ(cur[0] + Math.sin(h2) * d), clampXZ(cur[1] - Math.cos(h2) * d)];
                        if (!TH.alpine || Math.hypot(q[0] + 900, q[1] - 300) > 1150 || tr === 13) { head = h2; cur = q; return cur.slice(); }
                    }
                };
                PADS = []; goals = [];
                if (TH.alpine) { PADS.push({ ...mkPad(ALP.village.x, ALP.village.z, ALP.village.r), kind: "village" }, { ...mkPad(ALP.liftA[0], ALP.liftA[1], 30), kind: "lift" }, { ...mkPad(ALP.liftB[0], ALP.liftB[1], 30), kind: "lift" }); }
                for (const g of ms.goals) {
                    const [t0, n] = g.split(":"), [type, at] = t0.split("@"), o = { type, n: Number(n) || 0, done: false };
                    if (type === "cp" && at === "arch") { o.pos = [ALP.via.x0 + 60 * 10 + 35, 26, ALP.via.z]; o.fixedY = true; o.normal = [0, 0, 1]; cur = [o.pos[0], o.pos[2]]; head = 0; }   // 고가교 아치 한가운데
                    else if (type === "cp") { const q = step(900, 1500); o.pos = [q[0], 0, q[1]]; }
                    else if (type === "base") { const q = step(1300, 2200); o.pad = { ...mkPad(q[0], q[1], 140), kind: "base" }; PADS.push(o.pad); o.pos = [q[0], o.pad.y, q[1]]; }
                    else if (type === "tunnel") {
                        const q = step(1200, 1800), dir = [Math.sin(head), 0, -Math.cos(head)];
                        o.pad = { ...mkPad(q[0], q[1], 70), kind: "gate", dir }; PADS.push(o.pad); o.pos = [q[0], o.pad.y + 20, q[1]];
                        cur = [clampXZ(q[0] + dir[0] * 1700), clampXZ(q[1] + dir[2] * 1700)]; o.out = { ...mkPad(cur[0], cur[1], 70), kind: "gate", dir: V.mul(dir, -1) }; o.outDir = dir; PADS.push(o.out);
                    }
                    else if (type === "boss") { const q = step(1300, 1900); o.pos = [q[0], 0, q[1]]; }
                    else if (type === "exit") { const q = step(1100, 1700); o.pad = { ...mkPad(q[0], q[1], 60), kind: "exit" }; PADS.push(o.pad); o.pos = [q[0], o.pad.y + 40, q[1]]; }
                    goals.push(o);
                }
                for (let k = 0; k < 3; k++) { const a = rnd() * 6.283, d = 3500 + rnd() * 3500; PADS.push({ ...mkPad(clampXZ(Math.sin(a) * d), clampXZ(Math.cos(a) * d), 140), kind: "base", extra: true }); }   // 목표가 아닌 기지 (점수용)
                freeWorld(gl, W); W = buildWorld(gl, 5000 + i * 77, goals);
                if (TN) { gl.deleteBuffer(TN.mesh.b); TN = null; }
                if (goals.some((g) => g.type === "tunnel")) TN = buildTunnel(gl, 7000 + i * 53);
                for (const g of goals) { if ((g.type === "cp" && !g.fixedY) || g.type === "boss") g.pos[1] = Math.min(560, solidTop(g.pos[0], g.pos[2]) + (g.type === "boss" ? 150 : 60)); }
                turrets = []; for (const b of PADS) if (b.kind === "base") { b.alive = true; for (const [ox, oz] of [[-100, 40], [100, -40], [-40, 110], [40, -115], [0, 30]]) turrets.push({ base: b, p: [b.x + ox, b.y, b.z + oz], c: [b.x + ox, b.y + 6, b.z + oz], hp: 4, cd: 1 + Math.random() * 2, yaw: 0, pitch: 0.3 }); }
                gi = 0; mode = "air"; boss = null; enemies = []; bullets = []; parts = []; trail = [[], []]; items = []; doneT = 0;
                pl = { p: start.slice(), yaw: 0, pitch: 0, roll: 0, speed: craft ? 120 : 150, vy: 0, side: 0, landed: false }; camPos = null; hover = false; roll360 = null; rails = [0, 0, 0, 0]; fxRings = [];
                if (newRun) { score = 0; kills = 0; ammo = WEAPONS.map((w) => w.ammo0); wi = 0; }
                shield = 100; inv = 2.5; hurtT = 0; flashT = 0.6; boost = 1; outT = 0; spawnT = 4; shotT = 0;
                msg = `${TH.name} · 미션 ${i + 1} "${ms.name}"`; msgT = 4;
                beginGoal(); api.clearOver(); api.score(score);
            }
            const ptsCache = {};
            function coursePts(ci) {   // 코스의 길 (위에서 본 점들 · 40 간격)
                if (!ptsCache[ci]) {
                    const rnd = Px.rnd(3100 + ci * 97), clampXZ = (x) => Math.max(-LIMIT + 700, Math.min(LIMIT - 700, x));
                    const Rx = 2300 + rnd() * 700, Rz = 1700 + rnd() * 500, cx = -900 + Rx, cz = 1500, NC = 12, ctrl = [];
                    for (let k = 0; k < NC; k++) { const a = Math.PI + (k / NC) * 6.283, rr = k === 0 ? 1 : 1 + (rnd() - 0.5) * 0.5; ctrl.push([clampXZ(cx + Math.cos(a) * Rx * rr), clampXZ(cz + Math.sin(a) * Rz * rr)]); }
                    const cr = (a, b, c2, d, u) => { const u2 = u * u, u3 = u2 * u; return [0, 1].map((j) => 0.5 * (2 * b[j] + (-a[j] + c2[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c2[j] - d[j]) * u2 + (-a[j] + 3 * b[j] - 3 * c2[j] + d[j]) * u3)); };
                    const pts = [];
                    for (let k = 0; k < NC; k++) { const A = ctrl[(k + NC - 1) % NC], B = ctrl[k], C2 = ctrl[(k + 1) % NC], D = ctrl[(k + 2) % NC], n = Math.max(4, Math.round(Math.hypot(C2[0] - B[0], C2[1] - B[1]) / 40)); for (let i = 0; i < n; i++) pts.push(cr(A, B, C2, D, i / n)); }
                    let L = 0; for (let i = 0; i < pts.length; i++) { const q = pts[(i + 1) % pts.length]; L += Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]); }
                    pts.L = L; ptsCache[ci] = pts;
                }
                return ptsCache[ci];
            }
            // 메달 기준 시간 [금, 은, 동] — 코스 길이로 정한다 (평균 속도 200 / 172 / 140)
            const medalT = (ci) => { const L = coursePts(ci).L * LAPS; return [L / 200 + 3, L / 172 + 3, L / 140 + 3]; };
            const medalOf = (ci, tm) => { if (!(tm > 0)) return 0; const m = medalT(ci); return tm <= m[0] ? 3 : tm <= m[1] ? 2 : tm <= m[2] ? 1 : 0; };
            const MEDAL = ["없음", "동", "은", "금"], MEDALC = ["#9a93ad", "#d08a50", "#d8dde8", "#ffd479"];
            const courseOpen = (ci) => ci === 0 || medalOf(ci - 1, raceData[ci - 1] && raceData[ci - 1].best) > 0;
            // 꾸밈 메시(활주로 · 다리)를 만들 때 쓰는 비스듬한 상자: c 가운데 · d 앞 방향 · 반길이 hl(옆) · 반폭 hw(앞)
            function obox(mb, cx, cz, d, hl, hw, y0, y1, col, f = 0) {
                const sx = d[2], sz = -d[0], P2 = (a, b2, y) => [cx + sx * a + d[0] * b2, y, cz + sz * a + d[2] * b2];
                const A = P2(-hl, -hw, y0), B = P2(hl, -hw, y0), C = P2(hl, hw, y0), D = P2(-hl, hw, y0), A2 = P2(-hl, -hw, y1), B2 = P2(hl, -hw, y1), C2 = P2(hl, hw, y1), D2 = P2(-hl, hw, y1);
                mb.quad(A2, B2, C2, D2, col, f); mb.quad(D, C, B, A, V.mul(col, 0.6)); mb.quad(A, B, B2, A2, col, f); mb.quad(C, D, D2, C2, col, f); mb.quad(B, C, C2, B2, V.mul(col, 0.85), f); mb.quad(D, A, A2, D2, V.mul(col, 0.85), f);
            }
            const addSolid = (o) => { for (let gx = Math.floor(o.x0 / 60); gx <= Math.floor(o.x1 / 60); gx++) for (let gz = Math.floor(o.z0 / 60); gz <= Math.floor(o.z1 / 60); gz++) { const k = gx + "," + gz; if (!W.grid.has(k)) W.grid.set(k, []); W.grid.get(k).push(o); } };
            // ---------------- 경주 불러오기 (코스 길 → 협곡 깎기 → 지형 → 링)
            function loadRace(ci) {
                game = "race"; netRace = null; rc = ci; const co = COURSES[ci]; TH = THEMES[co.p];
                const pts = coursePts(ci);
                CARVE = null; PADS = []; goals = [];
                if (TH.alpine) PADS.push({ ...mkPad(ALP.village.x, ALP.village.z, ALP.village.r), kind: "village" }, { ...mkPad(ALP.liftA[0], ALP.liftA[1], 30), kind: "lift" }, { ...mkPad(ALP.liftB[0], ALP.liftB[1], 30), kind: "lift" });
                const n = pts.length, g = pts.map((q) => Math.max(0, rawHeight(q[0], q[1])));
                const smooth = (a, w) => a.map((_, i) => { let s2 = 0; for (let d = -w; d <= w; d++) s2 += a[(i + d + n) % n]; return s2 / (2 * w + 1); });
                const lowAt = (i) => co.low && i / n >= co.low[0] && i / n <= co.low[1];   // 저공 구간: 길이 땅 · 물 바로 위로 내려온다
                let ys = smooth(g, 7).map((v, i) => Math.max(lowAt(i) ? 11 : 18, Math.min(170, v + (lowAt(i) ? 11 : co.lo)))); ys = smooth(smooth(ys, 5), 5);
                const path = pts.map((q, i) => [q[0], ys[i], q[1]]);
                CARVE = makeCarve(path);
                // 활주로: 출발 링 320 앞(코스 마지막 구간)에 평평한 자리를 만든다
                const iS = n - 8, qS = path[iS], dS0 = V.sub(path[(iS + 2) % n], path[iS - 2]), dS = V.norm([dS0[0], 0, dS0[2]]);
                const rw = { x: qS[0], z: qS[2], r: 160, sea: false, y: Math.max(4, Math.min(qS[1] - 8, rawHeight(qS[0], qS[2]))), kind: "runway", d: dS }; PADS.push(rw);
                freeWorld(gl, W); W = buildWorld(gl, 8000 + ci * 61, []);
                if (TN) { gl.deleteBuffer(TN.mesh.b); TN = null; }
                if (race && race.deco) { gl.deleteBuffer(race.deco.b); race.deco = null; }
                const rings = []; let acc = 560;
                for (let i = 0; i < n; i++) {
                    if (i) acc += V.len(V.sub(path[i], path[i - 1]));
                    if (acc >= 560) { acc = 0; const q = path[i].slice(), nn = V.norm(V.sub(path[(i + 1) % n], path[(i + n - 1) % n])); if (inBld([q[0], q[1], q[2]], 10)) q[1] = solidTop(q[0], q[2]) + 22; q[1] = Math.max(q[1], ground(q[0], q[2]) + 16); rings.push({ p: q, n: nn }); }
                }
                for (let pass = 0; pass < 4; pass++) {   // 링과 링을 곧게 이은 길이 땅 · 건물에 걸리면 그 두 링을 올린다
                    let fixed = 0;
                    rings.forEach((A, i) => { const B = rings[(i + 1) % rings.length]; let need = 0;
                        for (let u = 0; u <= 1.001; u += 0.04) { const q = V.lerp(A.p, B.p, u), c = q[1] - ground(q[0], q[2]); if (c < 12) need = Math.max(need, 12 - c); const bb = inBld(q, 8); if (bb) need = Math.max(need, bb.h + 16 - q[1]); }   // 건물 · 고가교는 위로 넘는다
                        if (need > 0) { A.p[1] += need; B.p[1] += need; fixed++; } });
                    if (!fixed) break;
                }
                // 꾸밈: 활주로 + 밑으로 지나가는 다리 2개
                const deco = new MB(), stone = hex(TH.bld[0]), stone2 = V.mul(stone, 0.8), asph = hex("#3a3a44");
                obox(deco, rw.x, rw.z, dS, 26, 150, rw.y + 0.05, rw.y + 0.35, asph);
                for (let k = -6; k <= 6; k++) obox(deco, rw.x + dS[0] * k * 22, rw.z + dS[2] * k * 22, dS, 0.6, 5, rw.y + 0.36, rw.y + 0.42, [0.95, 0.95, 0.95]);
                for (const e of [-1, 1]) { for (let k = -4; k <= 4; k++) if (k) obox(deco, rw.x + dS[0] * e * 142 + dS[2] * k * 5.4, rw.z + dS[2] * e * 142 - dS[0] * k * 5.4, dS, 1.6, 6, rw.y + 0.36, rw.y + 0.42, [0.95, 0.95, 0.95]); }
                for (let k = -7; k <= 7; k++) for (const e of [-1, 1]) obox(deco, rw.x + dS[0] * k * 20 + dS[2] * e * 27.5, rw.z + dS[2] * k * 20 - dS[0] * e * 27.5, dS, 0.5, 0.5, rw.y + 0.3, rw.y + 1.1, k % 2 ? [1, 0.85, 0.4] : [0.5, 0.9, 1], 3);
                const brs = [];
                for (const fr of [0.3, 0.63]) {
                    let bi = Math.round(rings.length * fr); const R = rings[bi]; if (!R || bi === 0) continue;
                    const d = V.norm([R.n[0], 0, R.n[2]]), gy0 = ground(R.p[0], R.p[2]);
                    if (inBld([R.p[0], R.p[1], R.p[2]], 60) || Math.hypot(R.p[0] - rw.x, R.p[2] - rw.z) < 500) continue;
                    const y0 = R.p[1] + 34, y1 = y0 + 6, sx = d[2], sz = -d[0];
                    obox(deco, R.p[0], R.p[2], d, 78, 7, y0, y1, stone); obox(deco, R.p[0], R.p[2], d, 78, 8, y1, y1 + 0.5, asph);
                    for (const e of [-1, 1]) { obox(deco, R.p[0] + d[0] * e * 7.5, R.p[2] + d[2] * e * 7.5, d, 78, 0.5, y1, y1 + 2.2, stone2);
                        const px = R.p[0] + sx * e * 48, pz = R.p[2] + sz * e * 48; obox(deco, px, pz, d, 6, 6, Math.min(gy0, ground(px, pz)) - 6, y0, stone2); obox(deco, R.p[0] + sx * e * 40, R.p[2] + sz * e * 40, d, 8, 6.5, y0 - 7, y0, stone2);
                        addSolid({ x0: px - 7, x1: px + 7, z0: pz - 7, z1: pz + 7, h: y0 }); }
                    for (let a2 = -72; a2 <= 72; a2 += 12) { const bx = R.p[0] + sx * a2, bz = R.p[2] + sz * a2; addSolid({ x0: bx - 8, x1: bx + 8, z0: bz - 8, z1: bz + 8, h: y1 + 1, y0, bridge: true }); }
                    brs.push(bi);
                }
                const decoM = deco.up(gl);
                const R0 = rings[0], sv = raceData[ci];
                race = { ci, path, rings, ri: 0, passed: 0, cd: 3, t0: 0, lapT0: 0, laps: [], rec: [], recT: 0, ghost: sv && sv.g ? sv.g : null, best: sv ? sv.best : 0, bestLap: sv ? sv.lap : 0, prevP: null, fin: 0, nb: false,
                    deco: decoM, brs, toT: 0, lowT: 0, medal: 0, rank: null, low: co.low ? [Math.round(co.low[0] * rings.length), Math.round(co.low[1] * rings.length)] : null };
                if (ON) try { ON.load(ci, (rows) => { if (race && race.ci === ci) race.rank = rows; }); } catch { /* 무시 */ }
                mode = "air"; boss = null; enemies = []; bullets = []; parts = []; trail = [[], []]; items = []; turrets = []; doneT = 0; gi = 0;
                const sp = [rw.x - dS[0] * 120, rw.y + 3.4, rw.z - dS[2] * 120];
                pl = { p: sp, yaw: Math.atan2(dS[0], -dS[2]), pitch: 0, roll: 0, speed: 0, vy: 0, side: 0, landed: false }; race.prevP = pl.p.slice(); setupRivals(rw, dS);
                camPos = null; roll360 = null; rails = [0, 0, 0, 0]; fxRings = []; score = 0; kills = 0; ammo = WEAPONS.map((w) => w.ammo0); wi = 0;
                shield = 100; inv = 0; hurtT = 0; flashT = 0.6; boost = 1; outT = 0; spawnT = 99; shotT = 0;
                msg = `${TH.name} · 경주 "${co.name}" · ${LAPS}바퀴`; msgT = 3;
                api.clearOver(); api.score(0);
            }
            // ---------------- 경쟁기: 링을 부드럽게 이은 길을 따라 난다
            function setupRivals(rw, dS) {
                const R = race.rings, n = R.length, P2 = [], C2 = [0], cr = (a, b, c, d, u) => [0, 1, 2].map((j) => 0.5 * (2 * b[j] + (-a[j] + c[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u * u + (-a[j] + 3 * b[j] - 3 * c[j] + d[j]) * u * u * u));
                for (let i = 0; i < n; i++) for (let k = 0; k < 14; k++) P2.push(cr(R[(i + n - 1) % n].p, R[i].p, R[(i + 1) % n].p, R[(i + 2) % n].p, k / 14));
                for (let i = 1; i <= P2.length; i++) C2.push(C2[i - 1] + V.len(V.sub(P2[i % P2.length], P2[i - 1])));
                race.loop = { P: P2, C: C2, L: C2[P2.length], at: R.map((_, i) => C2[i * 14]) }; const rt = [-dS[2], 0, dS[0]];
                race.rivals = RIVALS.map((q, i) => { const row = 2 - Math.floor(i / 2), sd = i % 2 ? 1 : -1, g = [rw.x + dS[0] * (-80 + row * 40) + rt[0] * sd * 13, rw.y + 3.4, rw.z + dS[2] * (-80 + row * 40) + rt[2] * sd * 13]; return { q, i, g, lead: V.len(V.sub(R[0].p, g)) * 1.02, d: 0, speed: 0, p: g.slice(), f: dS.slice(), roll: 0, fin: 0, hit: 0, ph: i * 1.7, on: false }; });
                race.dS = dS; race.place = 7;
            }
            function loopAt(d) { const O = race.loop; d = ((d % O.L) + O.L) % O.L; let lo = 0, hi = O.P.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (O.C[m] <= d) lo = m; else hi = m; } return V.lerp(O.P[lo], O.P[(lo + 1) % O.P.length], (d - O.C[lo]) / ((O.C[lo + 1] - O.C[lo]) || 1)); }
            function rivalPos(r, d) {
                const lane = (c, f, k) => { const b = basis(V.norm([f[0], 0, f[2]])); return V.add(c, V.add(V.mul(b.r, r.q.lane[0] * k), [0, r.q.lane[1] * k, 0])); };
                const x = d - r.lead; if (x >= 0) { const c = loopAt(x); return lane(c, V.sub(loopAt(x + 12), loopAt(x - 12)), 1); }
                const u = Math.max(0, d / r.lead), u2 = u * u, u3 = u2 * u, a = r.g, b = lane(race.rings[0].p, V.sub(loopAt(12), loopAt(-12)), 1), T1 = V.mul(race.dS, r.lead * 0.9), T2 = V.mul(V.norm(V.sub(loopAt(12), loopAt(-12))), r.lead * 0.9);
                const q = [0, 1, 2].map((j) => (2 * u3 - 3 * u2 + 1) * a[j] + (u3 - 2 * u2 + u) * T1[j] + (-2 * u3 + 3 * u2) * b[j] + (u3 - u2) * T2[j]); q[1] = a[1] + (b[1] - a[1]) * sstep(0.3, 1, u); return q;
            }
            const myProg = () => { const n = race.rings.length, O = race.loop, d = V.len(V.sub(race.rings[race.ri].p, pl.p)); if (!race.passed) return -d; const k = (race.passed - 1) % n, lap = Math.floor((race.passed - 1) / n), seg = (k + 1 < n ? O.at[k + 1] : O.L) - O.at[k]; return lap * O.L + O.at[k] + Math.max(0, Math.min(seg, seg - d)); };
            function rivalStep(dt) {
                const me = mode === "done" ? race.meEnd : myProg(), O = race.loop; let ahead = 0;
                for (const r of race.rivals) {
                    if (r.slot !== undefined) { netRemote(r, dt); if (mode === "air") { const pg2 = r.d - r.lead; if (r.fin || pg2 > me) ahead++; const df = V.sub(r.p, pl.p), bk = V.dot(df, r.f), sd = Math.sqrt(Math.max(0, V.dot(df, df) - bk * bk)); if (bk > 14 && bk < 130 && sd < 11 && race.toT <= 0) { boost = Math.min(1, boost + dt * 0.16); race.slip = 0.25; } } continue; }
                    const pg = r.d - r.lead, a = V.norm(V.sub(loopAt(pg + 60), loopAt(pg))), b = V.norm(V.sub(loopAt(pg + 200), loopAt(pg + 140))), turn = pg > 0 ? 1 - V.dot(a, b) : 0;
                    const rub = netRace ? 0 : Math.max(-0.09, Math.min(0.09, (me - pg) / 9000)), want = r.q.v * (0.955 + rc * 0.008) * (1 + rub) * (1 + 0.05 * Math.sin((netRace ? t - race.t0 : t) * 0.31 + r.ph * 2)) * (1 - Math.min(0.16, turn * 0.6)) * (r.hit > 0 && !netRace ? 0.75 : 1);
                    r.on = want > r.speed + 3 || Math.sin((netRace ? t - race.t0 : t) * 0.31 + r.ph * 2) > 0.6; r.speed += (want - r.speed) * Math.min(1, dt * (pg < 0 ? 0.8 : 1.4)); r.hit -= dt; r.d += r.speed * dt;
                    const p = rivalPos(r, r.d), q = rivalPos(r, r.d + 14); let lf = 0; if (pg > 0) for (const k of [0, 30, 60, 90]) { const w = rivalPos(r, r.d + k), bb = inBld(w, 6); if (bb && !bb.bridge) lf = Math.max(lf, bb.h + 9 - w[1]); } r.lift = (r.lift || 0) + (lf - (r.lift || 0)) * Math.min(1, dt * 4); p[1] = Math.max(p[1] + r.lift, ground(p[0], p[2]) + (pg < 0 ? 3.4 : 9)); q[1] = Math.max(q[1] + r.lift, ground(q[0], q[2]) + (pg < 0 ? 3.4 : 9));
                    const f = V.norm(V.sub(q, p)), tr = f[0] * r.f[2] - f[2] * r.f[0]; r.roll += (Math.max(-1.1, Math.min(1.1, -tr / Math.max(dt, 0.004) * 1.5)) - r.roll) * Math.min(1, dt * 3); r.f = f; r.p = p;
                    if (!r.fin && pg >= O.L * LAPS) { r.fin = t - race.t0; }
                    if (mode !== "air") continue;
                    if (r.fin || pg > me) ahead++;
                    const df = V.sub(pl.p, r.p); if (flat()) df[1] = 0; const ds = V.len(df);
                    if (ds < 9 && r.hit <= 0 && race.toT <= 0) { r.hit = 1.2; pl.speed *= 0.85; pl.p = V.add(pl.p, V.mul(V.norm(ds > 0.1 ? df : [0, 1, 0]), 4)); hurtT = 0.2; msg = `${r.q.name} 와(과) 부딪힘`; msgT = 1; SND.fx("hurt", { v: 0.45 }); }
                    const bk = -V.dot(df, r.f), sd = Math.sqrt(Math.max(0, ds * ds - bk * bk)); if (bk > 14 && bk < 130 && sd < 11 && race.toT <= 0) { boost = Math.min(1, boost + dt * 0.16); race.slip = 0.25; }   // 바로 뒤에 붙으면 연료가 찬다
                }
                if (race.slip > 0) race.slip -= dt;
                if (mode === "air") { const pv = race.place; race.place = ahead + 1; if (race.place < pv && race.passed > 0 && t - race.t0 > 4) { race.up = 1.2; SND.fx("pass", { v: 0.4, w: 0.2 }); } } if (race.up > 0) race.up -= dt;
            }
            const standings = () => { const L = race.rivals.map((r) => ({ name: r.q.name, col: r.q.col, fin: r.fin, pg: r.d - r.lead })); L.push({ name: "나", col: "#ffffff", me: true, fin: mode === "done" ? race.fin : 0, pg: mode === "done" ? race.meEnd : myProg() }); return L.sort((a, b) => (a.fin && b.fin ? a.fin - b.fin : a.fin ? -1 : b.fin ? 1 : b.pg - a.pg)); };
            const fmtT = (x) => { if (!(x > 0)) return "--:--.--"; const m = Math.floor(x / 60), s2 = x - m * 60; return `${m}:${s2 < 10 ? "0" : ""}${s2.toFixed(2)}`; };
            function raceStep(dt) {   // 링 통과 · 바퀴 · 고스트 기록
                const R = race.rings[race.ri], a = V.dot(V.sub(race.prevP, R.p), R.n), b = V.dot(V.sub(pl.p, R.p), R.n);
                if ((a < 0 && b >= 0 && dist3(pl.p, R.p) < 34) || dist3(pl.p, R.p) < 22) {
                    race.passed++; boost = Math.min(1, boost + 0.22); explode(R.p, ["#ffd479", "#fff2a8", "#7fe3f0"], 10, 40); SND.fx("ring", { v: 0.42, j: 0, w: 0.25, r: [1, 1.1225, 1.2599, 1.4983, 1.6818][(race.passed - 1) % 5] });
                    if (race.ri === 0 && race.passed > 1) {
                        const lt = t - race.lapT0; race.laps.push(lt); race.lapT0 = t;
                        if (race.laps.length >= LAPS) { raceFinish(); return; }
                        msg = `${race.laps.length}바퀴 ${fmtT(lt)}` + (race.laps.length === LAPS - 1 ? " · 마지막 바퀴!" : ""); msgT = 2; SND.fx("lap", { v: 0.45, j: 0, w: 0.3 });
                    }
                    race.ri = (race.ri + 1) % race.rings.length;
                }
                race.prevP = pl.p.slice();
                if (pl.p[1] - ground(pl.p[0], pl.p[2]) < 16 && race.toT <= 0) { boost = Math.min(1, boost + dt * 0.1); race.lowT += dt; race.lowNow = 0.3; } else if (race.lowNow > 0) race.lowNow -= dt;   // 저공 비행: 애프터버너가 찬다
                race.recT -= dt; if (race.recT <= 0) { race.recT += 0.1; race.rec.push(Math.round(pl.p[0]), Math.round(pl.p[1] * 10) / 10, Math.round(pl.p[2]), Math.round(pl.yaw * 100), Math.round(pl.pitch * 100), Math.round(pl.roll * 100)); }
            }
            function raceFinish() {
                const tot = t - race.t0; race.fin = tot; race.meEnd = race.loop.L * LAPS; race.place = 1 + race.rivals.filter((r) => r.fin && r.fin <= tot).length;
                if (netRace) room.finish(netRace.rn, Math.round(tot * 1000)); mode = "done"; doneT = 0; SND.fx("win", { v: 0.55, j: 0, w: 0.3 });
                const bl = Math.min(...race.laps), old = raceData[rc] || {};
                race.nb = !old.best || tot < old.best; race.medal = medalOf(rc, tot);
                const wasOpen = rc + 1 < COURSES.length && courseOpen(rc + 1);
                const nd = { best: race.nb ? tot : old.best, lap: old.lap ? Math.min(old.lap, bl) : bl, g: race.nb ? race.rec : old.g, pos: old.pos ? Math.min(old.pos, race.place) : race.place };
                raceData[rc] = nd; race.best = nd.best; race.bestLap = nd.lap;
                race.opened = rc + 1 < COURSES.length && !wasOpen && courseOpen(rc + 1);
                if (ON) try { ON.submit(rc, tot, SHIPS[ship].name, (rows) => { if (race && race.ci === rc) race.rank = rows; }); } catch { /* 무시 */ }
                try { localStorage.setItem(RACE_KEY, JSON.stringify(raceData)); } catch { nd.g = null; try { localStorage.setItem(RACE_KEY, JSON.stringify(raceData)); } catch { /* 무시 */ } }
            }
            function ghostAt(tt) {   // 고스트: 0.1초마다 적어 둔 위치를 이어 그린다
                const G2 = race.ghost; if (!G2 || tt < 0) return null; const k = tt / 0.1, i = Math.floor(k), f = k - i; if ((i + 1) * 6 + 5 >= G2.length) return null;
                const A = (j) => G2[i * 6 + j], B = (j) => G2[(i + 1) * 6 + j], L2 = (j, s2 = 1) => (A(j) + (B(j) - A(j)) * f) / s2;
                return { p: [L2(0), L2(1), L2(2)], yaw: L2(3, 100), pitch: L2(4, 100), roll: L2(5, 100) };
            }
            // ---------------- 실시간 대전
            function netLeave() { if (room) room.leave(); room = null; netRace = null; lob = null; }
            function netEnter(p) {   // 방 만들기 · 들어가기의 결과를 받는다
                const L = lob; L.busy = true; L.err = "";
                p.then((rm) => { if (lob !== L) { rm.leave(); return; } room = rm; L.busy = false; L.scr = "room"; const v = rm.view(); seenRn = v.start && v.start > rm.now() ? v.rn - 1 : v.rn; SND.fx("ok", { v: 0.35, j: 0, w: 0.2 }); })
                    .catch((e) => { L.busy = false; L.err = String((e && e.message) || e); SND.fx("no", { v: 0.35, j: 0 }); });
            }
            function netBegin(v) {   // 모두 같은 코스에서 같은 서버 시각에 출발
                seenRn = v.rn; menu = false; paused = false; lob = null;
                loadRace(v.course % COURSES.length);
                const others = v.players.filter((q) => !q.me), bots = RIVALS.length - others.length, rt = [-race.dS[2], 0, race.dS[0]];
                netRace = { rn: v.rn, start: v.start, sendT: 0, sent: false };
                race.ghost = null;
                race.rivals.forEach((r0, i) => { if (i < bots) return; const q = others[i - bots]; r0.q = { ...r0.q, name: q.name }; r0.slot = q.slot; r0.buf = []; r0.d = 0; r0.lead = 0; });
                others.forEach((q, k) => netPlace(race.rivals[bots + k], q.slot));
                const my = netSide(room.slot); pl.p = V.add(pl.p, V.mul(rt, my)); race.prevP = pl.p.slice(); camPos = null;
                msg = `대전 · ${v.players.length}명 — 곧 출발`; msgT = 3;
            }
            const netSide = (slot) => (slot - 1.5) * 16;   // 출발 자리: 옆으로 나란히
            function netPlace(r0, slot) { const rt = [-race.dS[2], 0, race.dS[0]], k = netSide(slot); r0.p = [pl.p[0] + rt[0] * k, pl.p[1], pl.p[2] + rt[2] * k]; r0.f = race.dS.slice(); r0.d = -120; }
            function netRemote(r0, dt) {   // 상대 기체: 받은 위치를 0.15초 늦게 이어서 그린다
                const B = r0.buf; if (!B.length) return;
                const T = room.now() - 150; while (B.length > 2 && B[1][8] < T) B.shift();
                const a = B[0], b = B[1] || B[0], span = b[8] - a[8], u = span > 0 ? Math.max(0, Math.min(1 + 400 / span, (T - a[8]) / span)) : 1, L2 = (j) => a[j] + (b[j] - a[j]) * u;
                const turn = (j) => { let d = (b[j] - a[j]) / 1000; d = Math.atan2(Math.sin(d), Math.cos(d)); return a[j] / 1000 + d * Math.min(1, u); };
                const yaw = turn(3), pitch = turn(4), sp = L2(6); r0.p = [L2(0), L2(1), L2(2)]; r0.f = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]; r0.roll = turn(5);
                r0.on = sp > r0.speed + 1; r0.speed = sp; r0.d = L2(7);
            }
            function netStep(dt) {   // 매 프레임: 상대 위치 받기 · 내 위치 보내기
                const v = room.view(), N = netRace;
                if (v.rn > N.rn) { netBack(); netWait(); return; }
                netScore(v);
                for (const r0 of race.rivals) {
                    if (r0.slot === undefined) continue;
                    const q = v.players.find((x) => x.slot === r0.slot);
                    if (!q) { if (!r0.fin) r0.gone = true; continue; }
                    if (q.r && q.r[9] === N.rn) { const last = r0.buf[r0.buf.length - 1]; if (!last || q.r[8] > last[8]) r0.buf.push(q.r.slice()); }
                    if (q.f && q.f.n === N.rn) r0.fin = q.f.t / 1000;
                }
                if (race.rivals.some((r0) => r0.gone)) { for (const r0 of race.rivals) if (r0.gone) { msg = `${r0.q.name} 님이 나갔습니다`; msgT = 2; } race.rivals = race.rivals.filter((r0) => !r0.gone); }
                N.sendT -= dt;
                if (N.sendT <= 0) { N.sendT = 0.1; const n = Math.round; room.send([n((N.park || pl.p)[0] * 10) / 10, n((N.park || pl.p)[1] * 10) / 10, n((N.park || pl.p)[2] * 10) / 10, n(pl.yaw * 1000), n(pl.pitch * 1000), n(pl.roll * 1000), n(pl.speed), n(mode === "done" ? race.meEnd : myProg()), n(room.now()), N.rn]); }
            }
            const specList = () => race.rivals.filter((q) => !q.fin);
            function specNext() {   // Space: 다음 기체 (마지막 다음은 내 결과 화면)
                const N = netRace, L = specList(), i = L.indexOf(N.spec);
                if (!N.park) N.park = pl.p.slice();
                N.spec = L[i + 1] || null; camPos = null; trail = [[], []]; SND.fx("nav", { v: 0.3 });
                if (!N.spec) specEnd();
            }
            function specEnd() { const N = netRace; N.spec = null; if (N.park) pl.p = N.park.slice(); pl.speed = 0; camPos = null; trail = [[], []]; }
            function specStep() {
                const N = netRace; if (!N.spec) return;
                if (N.spec.fin || !race.rivals.includes(N.spec)) { const L = specList(); if (!L.length) { specEnd(); return; } N.spec = L[0]; camPos = null; trail = [[], []]; }
                const q = N.spec, f = q.f; pl.p = q.p.slice(); pl.yaw = Math.atan2(f[0], -f[2]); pl.pitch = Math.asin(Math.max(-1, Math.min(1, f[1]))); pl.roll = q.roll; pl.speed = q.speed;
            }
            // 전적: 사람 중에서 가장 먼저 들어온 쪽이 1승 (결과가 오갈 시간을 두고 판단)
            function netScore(v) {
                const N = netRace; if (N.scored || mode !== "done" || doneT < 0.8) return; N.scored = true;
                const mine = Math.round(race.fin * 1000), others = v.players.filter((q) => !q.me && q.f && q.f.n === N.rn);
                if (race.rivals.some((q) => q.slot !== undefined) || others.length) { if (others.every((q) => q.f.t >= mine)) room.win(); }
            }
            function netBack() { netRace = null; menu = true; menuSel = 2; keys = {}; lob = { scr: "room", code: "", err: "", busy: false }; }
            let listAt = 0, listing = false;
            function netList() {   // 대전 첫 화면: 열린 방 목록을 3초마다 새로 읽는다
                const L = lob; if (!NET.list || listing || L.busy || Date.now() - listAt < 3000) return; listing = true;
                NET.list().then((a) => { L.rooms = a; if (L.err && L.err === L.listErr) L.err = ""; L.listErr = ""; }, (e) => { L.rooms = []; if (!L.err || L.err === L.listErr) L.err = L.listErr = String((e && e.message) || e); }).then(() => { listing = false; listAt = L === lob ? Date.now() : 0; });
            }
            function netWait() {   // 대기실에서 방장이 출발시키기를 기다린다
                if (NET && lob && lob.scr === "home") return netList();
                if (!room || !lob || lob.scr !== "room") return;
                if (room.lost) { netLeave(); lob = { scr: "home", code: "", err: "방 연결이 끊겼습니다", busy: false }; return; }
                const v = room.view(); if (v.rn > seenRn && v.start) { if (room.now() < v.start - 500) netBegin(v); else seenRn = v.rn; }
            }
            function netKey(k) {
                const L = lob; if (L.busy && k !== "b") return;
                if (L.scr === "home") {
                    if (k === "1") netEnter(NET.create(nextCourse(), ship));
                    else if (k === "2") { L.scr = "code"; L.code = ""; L.err = ""; }
                    else if (k === "b" || k === "Backspace") lob = null;
                } else if (L.scr === "code") {
                    if (/^[0-9]$/.test(k) && L.code.length < 4) { L.code += k; SND.fx("nav", { v: 0.3 }); }
                    else if (k === "Backspace") { if (L.code) L.code = L.code.slice(0, -1); else L.scr = "home"; }
                    else if (k === "Enter" && L.code.length === 4) netEnter(NET.join(L.code, ship));
                    else if (k === "b") L.scr = "home";
                } else if (room) {
                    const v = room.view();
                    if (k === "b") { netLeave(); lob = { scr: "home", code: "", err: "", busy: false }; SND.fx("nav", { v: 0.3 }); }
                    else if (v.host && (k === "ArrowLeft" || k === "ArrowRight")) { room.setCourse((v.course + (k === "ArrowLeft" ? COURSES.length - 1 : 1)) % COURSES.length); SND.fx("nav", { v: 0.3 }); }
                    else if (v.host && (k === "Enter" || k === " ")) { if (v.players.length < 2) { L.err = "두 명 이상이어야 출발합니다"; SND.fx("no", { v: 0.35, j: 0 }); } else {
                        const busy = v.players.filter((q) => !q.me && q.r && q.r[9] === v.rn && !(q.f && q.f.n === v.rn) && room.now() - q.r[8] < 3000);
                        if (busy.length && !L.force) { L.force = true; L.err = `${busy.map((q) => q.name).join(", ")} 님이 아직 달리는 중 — 한 번 더 누르면 바로 새 판`; SND.fx("no", { v: 0.35, j: 0 }); } else { L.err = ""; L.force = false; room.start(); }
                    } }
                }
            }
            function beginGoal() {
                const g = goals[gi]; if (!g) return;
                if (g.type === "kill") g.k0 = kills;
                if (g.type === "boss") { const hp = 60 + MISSIONS[mi].p * 7; boss = { p: V.add(g.pos, [0, 60, -500]), f: [0, 0, 1], hp, max: hp, ang: 0, cd: 2, cd2: 5, site: g.pos }; msg = "보스 출현!"; msgT = 2; SND.fx("boss", { v: 0.7, j: 0, w: 0.4 }); }
            }
            function goalDone() {
                const g = goals[gi]; g.done = true; gi++; score += 300; SND.fx("goal", { v: 0.45, j: 0, w: 0.3 });
                const n = goals[gi]; msg = n ? `목표 완료! 다음: ${GOALTXT[n.type]}` : "목표 완료!"; msgT = 2; beginGoal();
            }
            function missionDone() {
                mode = "done"; doneT = 0; score += 500 + Math.round(shield) * 5; api.score(score); SND.fx("win", { v: 0.55, j: 0, w: 0.3 });
                if (mi + 1 > unlock && mi + 1 < MISSIONS.length) { unlock = mi + 1; try { localStorage.setItem(UNLOCK_KEY, String(unlock)); } catch { /* 무시 */ } }
                if (mi === MISSIONS.length - 1) { mode = "over"; const nb = api.record(score); api.over(nb ? `모든 행성 해방! 새 기록 ${score.toLocaleString()}점` : `모든 행성 해방! ${score.toLocaleString()}점`, true); }
            }

            // ---------------- 피해 · 목숨
            function explode(p, cols, n = 18, s0 = 60) { for (let k = 0; k < n; k++) parts.push({ p: p.slice(), v: [(Math.random() - 0.5) * s0 * 2, Math.random() * s0, (Math.random() - 0.5) * s0 * 2], life: 0.5 + Math.random() * 0.6, max: 1.1, c: hex(cols[k % cols.length]), s: 1.5 + Math.random() * 2.5 }); if (HQ && n >= 10) for (let k = 0; k < n * 0.5; k++) parts.push({ p: p.slice(), v: [(Math.random() - 0.5) * s0 * 0.7, Math.random() * s0 * 0.5, (Math.random() - 0.5) * s0 * 0.7], life: 1.2 + Math.random() * 1.1, max: 2.3, c: [0.42, 0.38, 0.4], s: 2.4 + Math.random() * 2.6, g: -7, sm: 1 }); }
            function impactFx(p) {   // 물: 물기둥 + 퍼지는 동심원 · 눈/땅: 가루 먼지 · 용암: 불똥
                const gy = ground(p[0], p[2]);
                if (gy <= 0.1) {
                    for (let k = 0; k < 22; k++) parts.push({ p: [p[0] + (Math.random() - 0.5) * 6, 0.5, p[2] + (Math.random() - 0.5) * 6], v: [(Math.random() - 0.5) * 16, 30 + Math.random() * 45, (Math.random() - 0.5) * 16], life: 0.9 + Math.random() * 0.5, max: 1.4, c: hex(TH.lava ? (k & 1 ? "#ffb347" : "#ff7a2a") : (k & 1 ? "#ffffff" : "#bff3ff")), s: 1.8 + Math.random() * 2 });
                    for (let k = 0; k < 3; k++) fxRings.push({ p: [p[0], 0.4, p[2]], t: -k * 0.25, max: 1.8, c: TH.lava ? [1, 0.6, 0.3] : [0.95, 1, 1] });
                } else {
                    const c1 = TH.alpine ? "#ffffff" : TH.land[0], c2 = TH.alpine ? "#dce5f0" : TH.rock[0];
                    for (let k = 0; k < 20; k++) parts.push({ p: [p[0], gy + 1, p[2]], v: [(Math.random() - 0.5) * 40, 6 + Math.random() * 18, (Math.random() - 0.5) * 40], life: 0.8 + Math.random() * 0.6, max: 1.4, c: hex(k & 1 ? c1 : c2), s: 2 + Math.random() * 2.5, g: 12 });
                    fxRings.push({ p: [p[0], gy + 0.6, p[2]], t: 0, max: 0.8, c: [1, 0.8, 0.5] });
                }
            }
            function damage(n, why) {
                if (inv > 0 || mode === "over" || mode === "done") return;
                if (game === "race") { pl.speed *= 0.4; inv = 0.7; hurtT = 0.3; SND.fx("hurt", { v: 0.65, duck: 0.3 }); if (why) { msg = why + " (속도 줄어듦)"; msgT = 1.2; } return; }
                shield -= n; hurtT = 0.35; SND.fx("hurt", { v: 0.55, duck: 0.25 }); if (why) { msg = why; msgT = 1.2; }
                if (shield <= 0) loseLife();
            }
            function loseLife() {
                // 목숨 없음: 실드가 0 이 되면 점수 200 을 잃고 그 자리에서 실드 가득 · 3초 무적으로 다시 출격
                explode(pl.p, ["#ffb86b", "#ff6b81", "#fff2a8", "#ffffff"], 30, 80); SND.fx("boomL", { v: 0.8, w: 0.3, duck: 0.6 }); score = Math.max(0, score - 200); api.score(score);
                shield = 100; inv = 3; msg = "기체 파손! 수리 후 다시 출격 (점수 -200)"; msgT = 2.2;
                if (mode === "tunnel") { tn.s = 0; tn.ox = tn.oy = tn.vx = tn.vy = 0; } else { pl.p[1] = Math.max(pl.p[1], solidTop(pl.p[0], pl.p[2]) + 90); pl.pitch = 0.2; }
            }
            function drop(p, chance) {
                if (Math.random() > chance) return;
                const r = Math.random(), kind = r < 0.32 ? "shield" : r < 0.5 ? "fuel" : r < 0.7 ? "ammo2" : r < 0.85 ? "ammo3" : r < 0.97 ? "ammo4" : "ammo5";
                items.push({ p: p.slice(), kind, t: 0 });
            }
            function take(kind) {
                const [, label] = ITEM[kind]; SND.fx("item", { v: 0.4, w: 0.15 }); msg = label; msgT = 1;
                if (kind === "shield") shield = Math.min(100, shield + 35); else if (kind === "fuel") boost = 1;
                else { const k = Number(kind.slice(4)) - 1; ammo[k] += [0, 25, 6, 3, 1][k]; }
            }

            // ---------------- 맞힐 수 있는 것들 (드론 · 포탑 · 보스 · 기뢰)
            function targets() {
                const L = [];
                for (const e of enemies) if (e.hp > 0) L.push({ o: e, p: e.p, r: flat() ? 15 : 8, kind: "drone" });
                for (const tu of turrets) if (tu.hp > 0) L.push({ o: tu, p: tu.c, r: flat() ? 15 : 10, kind: "turret" });
                if (boss && boss.hp > 0) L.push({ o: boss, p: boss.p, r: 26, kind: "boss" });
                if (mode === "tunnel") for (const ob of TN.obs) if (ob.type === "mine" && ob.hp > 0 && ob.p) L.push({ o: ob, p: ob.p, r: 6, kind: "mine" });
                return L;
            }
            function hit(tg, dmg) {
                const o = tg.o; if (o.hp <= 0) return; o.hp -= dmg;
                if (o.hp > 0) { explode(tg.p, ["#ffb86b", "#fff2a8"], 4, 25); SND.fx("tick", { v: 0.14, p: tg.p, j: 0.15 }); return; }
                if (tg.kind === "drone") { score += 150; kills++; explode(o.p, ["#b58cff", "#ff6b81", "#ffd479", "#fff2a8"], 22, 70); SND.fx("boomM", { v: 0.8, p: o.p, w: 0.25, j: 0.12, duck: 0.2 }); drop(o.p, 0.4); }
                else if (tg.kind === "turret") {
                    score += 200; explode(o.c, ["#ff6b81", "#ffb86b", "#5b3f80", "#fff2a8"], 26, 80); SND.fx("boomM", { v: 0.95, p: o.c, w: 0.3, r: 0.88, j: 0.1, duck: 0.3 }); drop([o.c[0], o.c[1] + 10, o.c[2]], 0.5);
                    const bb = o.base;
                    if (bb.alive && !turrets.some((q) => q.base === bb && q.hp > 0)) {
                        bb.alive = false; score += 1000; msg = "적 기지 파괴! +1000"; msgT = 2; SND.fx("boomL", { v: 1, p: [bb.x, bb.y + 10, bb.z], w: 0.4, duck: 0.5 }); SND.fx("goal", { v: 0.45, j: 0, w: 0.3 });
                        for (let k = 0; k < 5; k++) explode([bb.x + (Math.random() - 0.5) * 200, bb.y + 10, bb.z + (Math.random() - 0.5) * 200], ["#ff6b81", "#ffb86b", "#fff2a8"], 20, 90);
                        const g = goals[gi]; if (g && g.type === "base" && g.pad === bb && mode === "air") goalDone();
                    }
                }
                else if (tg.kind === "boss") { score += 3000; for (let k = 0; k < 8; k++) explode(V.add(o.p, [(Math.random() - 0.5) * 40, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 40]), ["#ff6b81", "#ffb86b", "#fff2a8", "#b58cff"], 24, 110); SND.fx("boomL", { v: 1, r: 0.8, w: 0.5, duck: 0.7 }); drop(o.p, 1); drop(V.add(o.p, [20, 0, 0]), 1); boss = null; const g = goals[gi]; if (g && g.type === "boss") goalDone(); }
                else if (tg.kind === "mine") { score += 50; explode(o.p, ["#ff6b81", "#b58cff"], 12, 40); SND.fx("boomS", { v: 0.6, p: o.p, w: 0.4 }); }
            }

            // ---------------- 비행기 방향
            function frameOf() {
                const cp = Math.cos(pl.pitch), f = [Math.sin(pl.yaw) * cp, Math.sin(pl.pitch), -Math.cos(pl.yaw) * cp];
                const r0 = V.norm(V.cross(f, [0, 1, 0])), u0 = V.cross(r0, f), cr = Math.cos(pl.roll), sr = Math.sin(pl.roll);
                return { f, r0, u0, r: V.sub(V.mul(r0, cr), V.mul(u0, sr)), u: V.add(V.mul(u0, cr), V.mul(r0, sr)) };
            }
            function tunnelFrame() {
                const a = TN.at(tn.s), roll = -tn.vx / 55 * 0.6, cr = Math.cos(roll), sr = Math.sin(roll);
                pl.p = V.add(a.p, V.add(V.mul(a.r, tn.ox), V.mul(a.u, tn.oy)));
                return { f: a.t, r0: a.r, u0: a.u, r: V.sub(V.mul(a.r, cr), V.mul(a.u, sr)), u: V.add(V.mul(a.u, cr), V.mul(a.r, sr)) };
            }
            function enterTunnel() {
                mode = "tunnel"; tn = { s: 0, ox: 0, oy: 0, vx: 0, vy: 0 }; flashT = 0.5; SND.fx("gate", { v: 0.6, w: 0.4 });
                for (const ob of TN.obs) { if (ob.type === "mine") ob.hp = 1; if (ob.type === "item") ob.got = false; ob.hitT = 0; }
                enemies = []; bullets = []; msg = "터널 진입! 장애물을 피하세요"; msgT = 2;
            }
            function exitTunnel() {
                const g = goals[gi], o = g.out, d = g.outDir;
                pl.p = [o.x + d[0] * 30, o.y + 22, o.z + d[2] * 30]; pl.yaw = Math.atan2(d[0], -d[2]); pl.pitch = 0.1; pl.roll = 0; camPos = null;
                mode = "air"; flashT = 0.5; SND.fx("gate", { v: 0.45, r: 1.3, w: 0.3 }); bullets = []; goalDone();
            }

            // ---------------- 쏘기
            function fire(F) {
                const w = WEAPONS[wi]; if (ammo[wi] <= 0) { wi = 0; return; }
                if (ammo[wi] !== Infinity) ammo[wi]--;
                const base = V.add(pl.p, V.mul(F.f, 6)), sp0 = pl.speed;
                if (wi === 0) { SND.fx("laser", { v: 0.075, j: 0.05 }); for (const s of [-1, 1]) bullets.push({ p: V.add(base, V.mul(F.r, s * 3)), v: V.mul(F.f, sp0 + 520), life: 1.3, mine: true, dmg: 1, col: w.col, size: 1.6 }); }
                else if (wi === 1) { SND.fx("spread", { v: 0.11, j: 0.05 }); for (const s of [-1, 0, 1]) bullets.push({ p: base.slice(), v: V.mul(V.norm(V.add(F.f, V.mul(F.r, s * 0.06))), sp0 + 480), life: 1.2, mine: true, dmg: 1.5, col: w.col, size: 2 }); }
                else if (wi === 2) { SND.fx("plasma", { v: 0.15, w: 0.15 }); bullets.push({ p: base.slice(), v: V.mul(F.f, sp0 + 330), life: 2.2, mine: true, dmg: 4, splash: 32, col: w.col, size: 2.6 }); }
                else if (wi === 3) {
                    SND.fx("missile", { v: 0.17, w: 0.15 }); let best = null, bd = 1e9;
                    for (const tg of targets()) { const d = V.sub(tg.p, pl.p), l = V.len(d); if (l < 1100 && V.dot(V.norm(d), F.f) > 0.55 && l < bd) { bd = l; best = tg.o; } }
                    bullets.push({ p: base.slice(), v: V.mul(F.f, sp0 + 200), life: 4, mine: true, dmg: 5, splash: 18, homing: best, col: w.col, size: 2.4 });
                }
                else if (wi === 4) {   // 섬멸탄: 둘레 900 안의 적을 한꺼번에
                    SND.fx("boomL", { v: 0.6, r: 0.7, w: 0.5, duck: 0.8 }); flashT = 0.8; msg = "섬멸탄!"; msgT = 1.2;
                    for (const tg of targets()) if (V.len(V.sub(tg.p, pl.p)) < 900) hit(tg, tg.kind === "boss" ? 25 : 99);
                }
                if (ammo[wi] <= 0) { wi = 0; msg = `${w.name} 다 씀 → 레이저`; msgT = 1; }
            }

            // ---------------- 갱신
            function update(dt) {
                t += dt; if (inv > 0) inv -= dt; if (hurtT > 0) hurtT -= dt; if (msgT > 0) msgT -= dt; if (flashT > 0) flashT -= dt;
                const L = keys.ArrowLeft || keys.a, R = keys.ArrowRight || keys.d, U = keys.ArrowUp || keys.w, D = keys.ArrowDown || keys.s;
                const live = mode === "air" || mode === "tunnel", B = keys.Shift && boost > 0.02 && live;
                boost = B ? Math.max(0, boost - dt * 0.3) : Math.min(1, boost + dt * 0.04);
                if (mode === "over") doneT += dt;
                if (mode === "done") { doneT += dt; if (netRace && netRace.spec) specStep(); else { pl.p = V.add(pl.p, [0, dt * 30, 0]); if (netRace && netRace.park) netRace.park = pl.p.slice(); } }
                if (netRace) { const el = (room.now() - netRace.start) / 1000; netStep(dt); if (!netRace) return frameOf(); if (mode === "air") race.t0 = t - Math.max(0, el); }
                if (game === "race" && race.cd > 0 && mode === "air") {   // 3 · 2 · 1 · 출발
                    const c0 = Math.ceil(race.cd); if (netRace) race.cd = (netRace.start - room.now()) / 1000; else race.cd -= dt; const c1 = Math.ceil(race.cd);
                    if (c1 !== c0 && c1 <= 3) SND.fx(c1 > 0 ? "beep" : "go", { v: 0.4, j: 0, w: 0.15 });
                    if (race.cd <= 0) { race.t0 = netRace ? t - (room.now() - netRace.start) / 1000 : t; race.lapT0 = race.t0; race.toT = 2.2; msg = "출발! — 이륙"; msgT = 1.4; }
                    rush *= 0.9; return frameOf();
                }
                if (game === "race" && race.cd <= 0) rivalStep(dt);
                let F;
                if (mode === "tunnel") {
                    pl.speed += ((B ? (craft ? 125 : 155) : (craft ? 75 : 95)) - pl.speed)   /* 터널 속도 (예전 150/260 → 95/155) */ * Math.min(1, dt * 2); tn.s += pl.speed * dt;
                    tn.vx += (((R ? 1 : 0) - (L ? 1 : 0)) * 55 - tn.vx) * Math.min(1, dt * 6); tn.vy += (((D ? 1 : 0) - (U ? 1 : 0)) * 55 - tn.vy) * Math.min(1, dt * 6);
                    tn.ox += tn.vx * dt; tn.oy += tn.vy * dt;
                    const rr = Math.hypot(tn.ox, tn.oy), lim = TR - 4;
                    if (rr > lim) { tn.ox *= lim / rr; tn.oy *= lim / rr; if (inv <= 0) { shield -= 14 * dt; hurtT = 0.1; SND.fx("scrape", { v: 0.3, gap: 0.3, j: 0.15 }); if (msgT <= 0) { msg = "벽에 긁힙니다!"; msgT = 0.6; } if (shield <= 0) loseLife(); } }
                    if (mode === "tunnel" && tn.s >= TN.L - 1) { exitTunnel(); F = frameOf(); }
                    else {
                        F = tunnelFrame();
                        for (const ob of TN.obs) {
                            const ds = ob.s - tn.s; if (ds < -30 || ds > 600) continue;
                            if (ob.type === "mine" || ob.type === "item") { const a = TN.at(ob.s); ob.p = V.add(a.p, V.add(V.mul(a.r, ob.ox), V.mul(a.u, ob.oy))); }
                            if (Math.abs(ds) > 3) continue;
                            const ang = ob.a0 + (ob.w || 0) * t, sx = -Math.sin(ang), cy = Math.cos(ang);
                            let blocked = false;
                            if (ob.type === "bar") blocked = Math.abs(sx * tn.ox + cy * tn.oy) < 3.6;
                            else if (ob.type === "cross") blocked = Math.abs(sx * tn.ox + cy * tn.oy) < 3.6 || Math.abs(cy * tn.ox - sx * tn.oy) < 3.6;
                            else if (ob.type === "half") blocked = sx * tn.ox + cy * tn.oy > -1.5;
                            else if (ob.type === "mine" && ob.hp > 0 && Math.hypot(ob.ox - tn.ox, ob.oy - tn.oy) < 6) { ob.hp = 0; explode(ob.p, ["#ff6b81", "#ffb86b"], 14, 40); damage(18, "기뢰에 부딪혔습니다!"); }
                            else if (ob.type === "item" && !ob.got && Math.hypot(ob.ox - tn.ox, ob.oy - tn.oy) < 9) { ob.got = true; take(ob.kind); }
                            if (blocked && ob.hitT <= 0) { ob.hitT = 1; damage(20, "장애물에 부딪혔습니다!"); explode(pl.p, ["#ffd479", "#ff6b81"], 10, 40); }
                        }
                        for (const ob of TN.obs) if (ob.hitT > 0) ob.hitT -= dt;
                    }
                } else {
                    const fl = flat(), tp = (U ? 1 : 0) - (D ? 1 : 0), mouseOn = live && t - mouseT < 1.5 && Math.hypot(mx, my) > 0.06;
                    let tr = (R ? 1 : 0) - (L ? 1 : 0), tpv = tp;
                    if (mouseOn) { tr = Math.max(-1, Math.min(1, mx * 1.7)); tpv = Math.max(-1, Math.min(1, my * 1.7)); }   // 마우스: 가운데에서 떨어진 만큼 돌기 · 오르내리기
                    if (live && (Math.abs(pl.p[0]) > LIMIT || Math.abs(pl.p[2]) > LIMIT)) { let dy = Math.atan2(-pl.p[0], pl.p[2]) - pl.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); pl.yaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * 1.6); outT = 0.5; } else if (outT > 0) outT -= dt;
                    const ff = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)], rf = [Math.cos(pl.yaw), 0, Math.sin(pl.yaw)];
                    if (rollCd > 0) rollCd -= dt;
                    if (craft === 0) {   // ---- 전투기
                        let yawRate = 0;
                        if (live) {
                            pl.roll += ((tr * 0.95) - pl.roll) * Math.min(1, dt * SHIPS[ship].rollK);
                            if (fl) pl.pitch *= 1 - Math.min(1, dt * 4); else if (tpv) pl.pitch -= tpv * dt * SHIPS[ship].pitch; else pl.pitch *= 1 - Math.min(1, dt * 0.9);
                            pl.pitch = Math.max(-1.2, Math.min(1.2, pl.pitch)); yawRate = Math.sin(pl.roll) * SHIPS[ship].yaw; pl.yaw += yawRate * dt;
                        }
                        const SH = SHIPS[ship], target = !live ? 90 : B ? SH.boost : fl ? SH.cruise + tp * 60 : SH.cruise; pl.speed += (target - pl.speed) * Math.min(1, dt * (game === "race" && race.toT > 0 ? 0.9 : 2));
                        if (game === "race" && race.toT > 0) { race.toT -= dt; if (!tpv && live) pl.pitch += (0.2 - pl.pitch) * Math.min(1, dt * 2.5); }   // 활주로 이륙: 손을 대지 않으면 스스로 기수를 든다
                        gNow = 1 + Math.abs(yawRate * pl.speed) / 40;
                        let extra = 0;
                        if (roll360) { roll360.t += dt; extra = roll360.dir * 6.283 * Math.min(1, roll360.t / 0.7); pl.p = V.add(pl.p, V.mul(rf, roll360.dir * 55 * dt)); if (roll360.t >= 0.7) roll360 = null; }
                        const r0 = pl.roll; pl.roll += extra; F = frameOf(); pl.roll = r0;
                        if (mode !== "done") pl.p = V.add(pl.p, V.mul(F.f, pl.speed * dt));
                    }
                    if (pl.p[1] > 640) { pl.p[1] = 640; pl.pitch = Math.min(pl.pitch, 0); pl.vy = Math.min(0, pl.vy || 0); }
                    const g0 = goals[gi], roofAt = (x, z, y) => { const L2 = W.grid.get(Math.floor(x / 60) + "," + Math.floor(z / 60)); let top = 0; if (L2) for (const b of L2) if (b.y0 === undefined && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y >= b.h - 4) top = Math.max(top, b.h); return top; };
                    if (fl) {
                        let ty = 0; for (const k of [0, 60, 140]) ty = Math.max(ty, solidTop(pl.p[0] + F.f[0] * k, pl.p[2] + F.f[2] * k) + 45);
                        if (g0 && g0.pos && hd(g0.pos, pl.p) < 300) ty = Math.max(ty - 30, g0.pos[1]);
                        if (game === "race") { const q = race.rings[race.ri].p, d2 = hd(q, pl.p); if (d2 < 420) ty = d2 < 160 ? Math.max(q[1], ground(pl.p[0], pl.p[2]) + 8) : Math.max(ty - 30, q[1]); }
                        pl.p[1] += (ty - pl.p[1]) * Math.min(1, dt * 2.5);
                    }
                    const gy = ground(pl.p[0], pl.p[2]);
                    if (live && !fl && craft === 0 && (pl.p[1] < gy + 2.5 || inBld(pl.p))) {
                        const ib = inBld(pl.p); damage(15, gy <= 0.1 && !ib ? (TH.lava ? "용암에 닿았습니다!" : "물에 빠졌습니다!") : ib ? "건물에 부딪혔습니다!" : "땅에 부딪혔습니다!");
                        if (ib && ib.bridge) { pl.p[1] = pl.p[1] > (ib.y0 + ib.h) / 2 ? ib.h + 8 : ib.y0 - 8; pl.pitch = 0; } else { pl.p[1] = Math.max(pl.p[1], solidTop(pl.p[0], pl.p[2]) + 25); pl.pitch = 0.35; }
                    }
                    // 물 위 저공: 물보라 · 항적 (화산 행성은 불똥)
                    const alt0 = pl.p[1] - gy;
                    if (live && gy <= 0.1 && alt0 < 16 && Math.random() < 0.7) {
                        const back = V.add(pl.p, V.mul(ff, -8)); parts.push({ p: [back[0] + (Math.random() - 0.5) * 6, 0.6, back[2] + (Math.random() - 0.5) * 6], v: [(Math.random() - 0.5) * 20, 8 + Math.random() * 14, (Math.random() - 0.5) * 20], life: 0.6, max: 0.6, c: hex(TH.lava ? "#ffb347" : "#f4fbff"), s: 1.6 + Math.random() });
                        if (Math.random() < 0.06) fxRings.push({ p: [back[0], 0.4, back[2]], t: 0, max: 1.6, c: TH.lava ? [1, 0.6, 0.3] : [0.9, 0.97, 1] });
                    } else if (live && gy > 0.1 && alt0 < 12 && Math.random() < 0.45) {   // 땅 위 저공: 흙먼지 · 눈가루
                        const back = V.add(pl.p, V.mul(ff, -8)), dc = hex(TH.alpine ? "#ffffff" : TH.land[Math.floor(Math.random() * TH.land.length)]);
                        parts.push({ p: [back[0] + (Math.random() - 0.5) * 8, gy + 0.6, back[2] + (Math.random() - 0.5) * 8], v: [(Math.random() - 0.5) * 18, 5 + Math.random() * 10, (Math.random() - 0.5) * 18], life: 0.7, max: 0.7, c: V.lerp(dc, [1, 1, 1], 0.3), s: 1.8 + Math.random(), g: 6 });
                    }
                    // 목표 확인
                    const g = goals[gi];
                    if (live && g) {
                        if (g.type === "cp" && dist3(pl.p, g.pos) < (g.fixedY ? 30 : 26)) { explode(g.pos, ["#ffd479", "#fff2a8", "#7fe3f0"], 14, 40); goalDone(); }
                        else if (g.type === "kill" && kills - g.k0 >= g.n) goalDone();
                        else if (g.type === "tunnel" && hd(pl.p, [g.pad.x, 0, g.pad.z]) < 26 && (fl || pl.p[1] - g.pad.y < 46)) enterTunnel();
                        else if (g.type === "exit" && hd(pl.p, g.pos) < 45 && (fl || Math.abs(pl.p[1] - g.pos[1]) < 50)) missionDone();
                    }
                    if (game === "race" && live && mode === "air") raceStep(dt);
                    if (mode === "air" && game !== "race") {
                        // 드론
                        const nearBase = PADS.find((b) => b.kind === "base" && b.alive && hd([b.x, 0, b.z], pl.p) < 1800), gk = goals[gi] && goals[gi].type === "kill";
                        spawnT -= dt;
                        if (spawnT <= 0 && enemies.length < 2 + (gk ? 3 : 0) + (nearBase ? 2 : 0)) {
                            spawnT = (gk ? 2.5 : nearBase ? 3.5 : 7) + Math.random() * 3; const a = pl.yaw + (Math.random() - 0.5) * 1.6, dd = 650 + Math.random() * 200;
                            const x = pl.p[0] + Math.sin(a) * dd, z = pl.p[2] - Math.cos(a) * dd, y = Math.max(solidTop(x, z) + 50, pl.p[1] + (Math.random() - 0.5) * 60);
                            enemies.push({ p: [x, y, z], f: V.norm(V.sub(pl.p, [x, y, z])), cd: 2 + Math.random() * 2, hp: 3 });
                        }
                        for (const e of enemies) {
                            const to = V.sub(V.add(pl.p, V.mul(F.f, 60)), e.p), dist = V.len(to);
                            e.f = V.norm(V.lerp(e.f, V.norm(to), Math.min(1, dt * (dist < 150 ? 0.2 : 0.55))));
                            e.p = V.add(e.p, V.mul(e.f, 78 * dt)); if (fl) e.p[1] += (pl.p[1] - e.p[1]) * Math.min(1, dt * 3);
                            const g2 = solidTop(e.p[0], e.p[2]); if (e.p[1] < g2 + 25) e.p[1] += (g2 + 25 - e.p[1]) * Math.min(1, dt * 4);
                            e.cd -= dt;
                            if (e.cd <= 0 && dist < 520 && V.dot(e.f, V.norm(to)) > 0.75) { e.cd = 2.2 + Math.random(); const aim = V.norm(V.sub(V.add(pl.p, V.mul(F.f, pl.speed * 0.9)), e.p)); if (fl) aim[1] = 0; bullets.push({ p: e.p.slice(), v: V.mul(V.norm(aim), 240), life: 3.5, mine: false, dmg: 8, col: "#ff6b81", size: 2.6 }); SND.fx("eshot", { v: 0.2, p: e.p, j: 0.08 }); }
                            if (dist3(e.p, pl.p) < 9) { e.hp = 0; explode(e.p, ["#b58cff", "#ff6b81", "#ffd479"]); damage(20, "드론과 부딪혔습니다!"); }
                            if (dist > 1600) e.hp = -1;
                        }
                        enemies = enemies.filter((e) => e.hp > 0);
                        // 포탑
                        for (const tu of turrets) {
                            if (tu.hp <= 0) continue;
                            const mz = [tu.p[0], tu.p[1] + 9, tu.p[2]], to = V.sub(pl.p, mz), dist = V.len(to);
                            if (dist > 1300) continue;
                            tu.yaw = Math.atan2(to[0], -to[2]); tu.pitch = Math.atan2(to[1], Math.hypot(to[0], to[2])); tu.cd -= dt;
                            if (dist < 900 && tu.cd <= 0) { tu.cd = 1.8 + Math.random() * 1.2; const aim = V.norm(V.sub(V.add(pl.p, V.mul(F.f, pl.speed * (dist / 300) * 0.8)), mz)); if (fl) aim[1] = 0; bullets.push({ p: V.add(mz, V.mul(aim, 9)), v: V.mul(V.norm(aim), 300), life: 4, mine: false, dmg: 12, col: "#ffb86b", size: 3.4 }); SND.fx("turret", { v: 0.26, p: mz, w: 0.2, j: 0.08 }); }
                        }
                        // 보스
                        if (boss) {
                            boss.ang += dt * 0.32; const tg = V.add(boss.site, [Math.cos(boss.ang) * 360, Math.sin(t * 0.7) * 40, Math.sin(boss.ang) * 360]);
                            const mv = V.sub(tg, boss.p), ml = V.len(mv); if (ml > 1) boss.p = V.add(boss.p, V.mul(mv, Math.min(1, 95 * dt / ml)));
                            if (fl) boss.p[1] += (pl.p[1] - boss.p[1]) * Math.min(1, dt * 2);
                            const to = V.sub(pl.p, boss.p), dist = V.len(to); boss.f = V.norm(V.lerp(boss.f, V.norm(to), Math.min(1, dt * 1.5)));
                            boss.cd -= dt; boss.cd2 -= dt;
                            if (dist < 1100 && boss.cd <= 0) { boss.cd = 1.1; for (const s of [-1, 0, 1]) { const b0 = basis(V.norm(to)); const aim = V.norm(V.add(V.norm(to), V.mul(b0.r, s * 0.08))); if (fl) aim[1] = 0; bullets.push({ p: V.add(boss.p, V.mul(boss.f, 14)), v: V.mul(V.norm(aim), 260), life: 4.5, mine: false, dmg: 10, col: "#ff6b81", size: 3.2 }); } SND.fx("eshot", { v: 0.24, p: boss.p, r: 0.75, w: 0.2 }); }
                            if (dist < 1100 && boss.cd2 <= 0) { boss.cd2 = 4.5; bullets.push({ p: V.add(boss.p, [0, 8, 0]), v: V.mul(V.norm(to), 170), life: 6, mine: false, dmg: 18, seek: true, col: "#ffe27a", size: 3.6 }); SND.fx("missile", { v: 0.32, p: boss.p, r: 0.85, w: 0.2 }); }
                            if (dist3(boss.p, pl.p) < 28) damage(25, "보스와 부딪혔습니다!");
                        }
                    }
                }
                // 날개 레일 미사일 (F · 오른쪽 클릭): 4발, 한 발마다 3.5초 뒤 다시 채워진다
                for (let k = 0; k < 4; k++) if (rails[k] > 0) rails[k] = Math.max(0, rails[k] - dt);
                if (keys.f && live && game !== "race") {
                    keys.f = false; const k = rails.findIndex((x) => x === 0);
                    if (k >= 0) { rails[k] = 3.5; const side = k % 2 ? 1 : -1, sp0 = V.add(V.add(pl.p, V.mul(F.r, side * (craft ? 3.6 : 5))), V.mul(F.u, -1)); SND.fx("missile", { v: 0.17, r: 1.1, w: 0.15 });
                        bullets.push({ p: sp0, v: V.mul(F.f, pl.speed + 340), life: 3.2, mine: true, dmg: 6, splash: 30, col: "#ffb86b", size: 2.4, smoke: true, rail: true }); }
                    else { msg = "미사일 재장전 중"; msgT = 0.6; }
                }
                // 쏘기
                shotT -= dt;
                if (keys[" "] && shotT <= 0 && live && game !== "race") { shotT = WEAPONS[wi].rate; fire(F); }
                // 총알
                const TG = targets();
                for (const b of bullets) {
                    if (b.homing && b.homing.hp > 0) { const hp = b.homing.c || b.homing.p, want = V.norm(V.sub(hp, b.p)), sp0 = V.len(b.v); b.v = V.mul(V.norm(V.lerp(V.norm(b.v), want, Math.min(1, dt * 3.2))), Math.min(620, sp0 + 200 * dt)); }
                    if (b.seek) { const want = V.norm(V.sub(pl.p, b.p)); if (flat()) want[1] = 0; b.v = V.mul(V.norm(V.lerp(V.norm(b.v), want, Math.min(1, dt * 1.4))), 170); }
                    b.p = V.add(b.p, V.mul(b.v, dt)); b.life -= dt;
                    if (mode === "air" && !flat() && (b.p[1] < ground(b.p[0], b.p[2]) || inBld(b.p, 0))) { b.life = 0; b.ground = true; }
                    if (b.smoke && Math.random() < 0.85) parts.push({ p: b.p.slice(), v: [(Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4], life: 1.3, max: 1.3, c: hex("#d8d6e0"), s: 2.2, g: -4 });
                    if (b.mine) { for (const tg of TG) if (tg.o.hp > 0 && dist3(tg.p, b.p) < tg.r) { hit(tg, b.dmg); b.life = 0; break; } }
                    else if (!roll360 && dist3(pl.p, b.p) < (b.seek ? 7 : 5)) { b.life = 0; hitDir = { a: Math.atan2(-b.v[0], b.v[2]), t }; damage(b.dmg, b.seek ? "추적 미사일에 맞았습니다!" : "총알에 맞았습니다!"); }
                    if (b.life <= 0 && b.splash) { explode(b.p, ["#ffb86b", "#fff2a8"], 10, 50); SND.fx("boomS", { v: 0.4, p: b.p, w: 0.25, j: 0.12, duck: 0.15 }); if (b.ground) impactFx(b.p); else if (mode === "air" && b.life <= 0 && b.rail && b.p[1] - ground(b.p[0], b.p[2]) < 30) impactFx([b.p[0], ground(b.p[0], b.p[2]), b.p[2]]); for (const tg of TG) if (tg.o.hp > 0 && V.len(V.sub(tg.p, b.p)) < b.splash) hit(tg, b.dmg * 0.6); }
                }
                bullets = bullets.filter((b) => b.life > 0);
                // 아이템
                for (const it of items) { it.t += dt; if (live && dist3(it.p, pl.p) < 16) { it.got = true; take(it.kind); } }
                items = items.filter((it) => !it.got && it.t < 40);
                for (const q of parts) { q.p = V.add(q.p, V.mul(q.v, dt)); q.v[1] -= (q.g === undefined ? 60 : q.g) * dt; q.life -= dt; }
                for (const r of fxRings) r.t += dt; fxRings = fxRings.filter((r) => r.t < r.max);
                parts = parts.filter((q) => q.life > 0);
                if (live) [-1, 1].forEach((s, i) => { trail[i].push(V.add(V.add(pl.p, V.mul(F.r, s * 11)), V.mul(F.f, -3.5))); if (trail[i].length > (mode === "tunnel" ? 20 : 50)) trail[i].shift(); });
                {   // 속도감 세기 (빠를수록 · 땅에 가까울수록)
                    const alt = mode === "air" ? pl.p[1] - ground(pl.p[0], pl.p[2]) : 60;
                    let want = mode === "tunnel" ? Math.max(0, (pl.speed - 80) / 90) : Math.max(0, Math.min(1, (pl.speed - 130) / 150));
                    if (mode === "air" && alt < 45 && cam !== 2) want += (1 - alt / 45) * 0.55 * Math.min(1, pl.speed / 150);
                    if (mode !== "air" && mode !== "tunnel") want = 0;
                    rush += (Math.min(1.3, want) - rush) * Math.min(1, dt * 3);
                }
                if (game === "race") { api.status(`${TH.name} · 경주 "${COURSES[rc].name}" · 최고 ${fmtT(race.best)}`); return F; }
                api.score(score);
                api.status(`${TH.name} · 미션 ${mi + 1}/${MISSIONS.length} "${MISSIONS[mi].name}"`);
                return F;
            }

            // ---------------- 그리기
            function bindMesh(m) {
                gl.bindBuffer(gl.ARRAY_BUFFER, m.b); const A = cur.A;
                gl.enableVertexAttribArray(A.aP); gl.vertexAttribPointer(A.aP, 3, gl.FLOAT, false, 40, 0);
                gl.enableVertexAttribArray(A.aN); gl.vertexAttribPointer(A.aN, 3, gl.FLOAT, false, 40, 12);
                gl.enableVertexAttribArray(A.aC); gl.vertexAttribPointer(A.aC, 3, gl.FLOAT, false, 40, 24);
                gl.enableVertexAttribArray(A.aF); gl.vertexAttribPointer(A.aF, 1, gl.FLOAT, false, 40, 36);
            }
            const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
            function draw(m, mat = I4, tint = [1, 1, 1], emis = 0, mode2 = gl.TRIANGLES) { if (shPass && emis > 0.5) return; bindMesh(m); const U = cur.U; gl.uniformMatrix4fv(U.uM, false, mat); if (!shPass) { gl.uniform3fv(U.uTint, tint); gl.uniform1f(U.uEmis, emis); if (HQ) gl.uniform1f(U.uGloss, m.gloss || 0); } gl.drawArrays(mode2, 0, m.n); }
            const spin = (a) => basis([Math.sin(a), 0, -Math.cos(a)]);
            const rotIn = (a, r, u) => ({ r: V.add(V.mul(r, Math.cos(a)), V.mul(u, Math.sin(a))), u: V.add(V.mul(r, -Math.sin(a)), V.mul(u, Math.cos(a))) });

            // 움직이는 것 · 건물 (고화질에서는 그림자용으로도 두 번 더 불린다)
            const rivalBasis = (r) => { const b = basis(r.f), c = Math.cos(r.roll), s2 = Math.sin(r.roll); return { r: V.add(V.mul(b.r, c), V.mul(b.u, -s2)), u: V.add(V.mul(b.u, c), V.mul(b.r, s2)), f: r.f }; };
            function drawObjs(F, inT) {
                if (game === "race" && race.rivals && !inT) for (const r of race.rivals) { const far = V.len(V.sub(r.p, pl.p)); if (far > 3500) continue; const b = rivalBasis(r); draw(rivalMesh(r.i), model(HQ ? b.r : V.mul(b.r, r.q.wing), b.u, b.f, r.p, tk(TOPK)), HQ ? [1, 1, 1] : r.q.tint); if (!HQ) draw(M.flame, model(b.r, b.u, b.f, V.add(r.p, V.mul(b.f, -7.9)), 1, r.on ? 4 : 1.8), [1, 1, 1], 1); }
                if (inT) {
                    draw(TN.mesh, I4, HQ ? [2, 2, 2.1] : [1, 1, 1]);
                    for (const ob of TN.obs) {
                        const ds = ob.s - tn.s; if (ds < -40 || ds > 650) continue;
                        const a = TN.at(ob.s), ang = ob.a0 + (ob.w || 0) * t, rr = rotIn(ang, a.r, a.u);
                        if (ob.type === "bar") draw(M.bar, model(rr.r, rr.u, a.t, a.p, 1));
                        else if (ob.type === "cross") { draw(M.bar, model(rr.r, rr.u, a.t, a.p, 1)); draw(M.bar, model(rr.u, V.mul(rr.r, -1), a.t, a.p, 1)); }
                        else if (ob.type === "half") draw(M.half, model(rr.r, rr.u, a.t, a.p, 1));
                        else if (ob.type === "mine" && ob.hp > 0 && ob.p) { const b = spin(t * 2 + ob.s); draw(M.mine, model(b.r, b.u, b.f, ob.p, 1)); }
                        else if (ob.type === "item" && !ob.got && ob.p) { const b = spin(t * 3); draw(M.cube, model(b.r, b.u, b.f, ob.p, 4.5), hex(ITEM[ob.kind][0]), 1); }
                    }
                } else {
                    if (HQ) { draw(W.city); draw(W.base); } else { draw(W.terr); draw(W.city); draw(W.tree); if (cam !== 2) draw(W.cloud); draw(W.base); }
                    const g = goals[gi];
                    if (game === "race" && race.deco) draw(race.deco);
                    if (game === "race") for (let k = 2; k >= 0; k--) {
                        const R = race.rings[(race.ri + k) % race.rings.length], b = basis(R.n), st = (race.ri + k) % race.rings.length === 0;
                        draw(M.ring, model(b.r, b.u, b.f, R.p, (k ? 1.15 : 1.25 + Math.sin(t * 7) * 0.05)), k === 0 ? (st ? [1.3, 1.3, 1.3] : [1.2, 1.1, 0.6]) : V.mul([0.9, 1, 1.2], k === 1 ? 0.8 : 0.5), k === 0 ? 1 : 0);
                    }
                    if (g && g.type === "cp") { const b = basis(g.normal || V.norm([g.pos[0] - pl.p[0], 0, g.pos[2] - pl.p[2]])); draw(M.ring, model(b.r, b.u, b.f, g.pos, 1.1 + Math.sin(t * 6) * 0.05), [0.6, 1.2, 1.3], 1); }
                    for (const tu of turrets) { if (tu.hp <= 0) continue; draw(M.turret, model([1, 0, 0], [0, 1, 0], [0, 0, -1], tu.p, 1), tu.hp < 4 ? [1.2, 0.8, 0.8] : [1, 1, 1]); const cp = Math.cos(tu.pitch), f = [Math.sin(tu.yaw) * cp, Math.sin(tu.pitch), -Math.cos(tu.yaw) * cp], bs = basis(f); draw(M.barrel, model(bs.r, bs.u, bs.f, [tu.p[0], tu.p[1] + 7, tu.p[2]], 1)); }
                    for (const e of enemies) { const b = basis(e.f); draw(M.drone, model(b.r, b.u, b.f, e.p, 1.6 * tk(2)), TH.drone); }
                    if (boss) { const b = basis(boss.f); draw(M.boss, model(b.r, b.u, b.f, boss.p, 1.8 * tk(1.3)), hurtT > 0 ? [1, 1, 1] : TH.drone); }
                    for (const it of items) { const b = spin(t * 3); draw(M.cube, model(b.r, b.u, b.f, V.add(it.p, [0, Math.sin(t * 3) * 2, 0]), 5 * tk(2)), hex(ITEM[it.kind][0]), 1); }
                }
                if (!inT && W.alp) {   // 설원 행성: 기차 · 차 · 곤돌라 · 스키어
                    const A2 = W.alp, Y = ALP.via.y, span = ALP.via.x1 - ALP.via.x0 + 400, red = hex("#d23c3c"), win = hex("#ffd98a");
                    for (let k = 0; k < 6; k++) { const x = ALP.via.x0 - 200 + ((t * 32 + 760 - k * 15.5 + span) % span); if (x < ALP.via.x0 - 8 || x > ALP.via.x1 + 8) continue; draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, Y + 3.4, ALP.via.z], 14, 6, 5), k ? red : hex("#a82a2a")); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, Y + 4.4, ALP.via.z], 12.6, 1.4, 5.1), win, 1); }
                    const carC = ["#ffd479", "#7fb8ff", "#ffffff", "#ff7eb6", "#7ee0a0", "#3a3548", "#ffb86b", "#b58cff"].map(hex);
                    for (let k = 0; k < 9; k++) { const sd = (t * 22 + k * A2.L / 9) % A2.L; let i = 1; while (i < A2.cum.length - 1 && A2.cum[i] < sd) i++; const a = A2.road[i - 1], b = A2.road[i], u = (sd - A2.cum[i - 1]) / ((A2.cum[i] - A2.cum[i - 1]) || 1), q = V.lerp(a, b, u), dir = V.norm([b[0] - a[0], 0, b[2] - a[2]]), bs = basis(dir); draw(M.cube, modelS(bs.r, [0, 1, 0], bs.f, [q[0] + bs.r[0] * 2, q[1] + 1.2, q[2] + bs.r[2] * 2], 2.6, 2, 4.6), carC[k]); }
                    for (let k = 0; k < 10; k++) { const u = (t * 0.02 + k / 10) % 1, up = k % 2 === 0, q = A2.cable(up ? u : 1 - u, up ? -4 : 4); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [q[0], q[1] - 3.5, q[2]], 3.2, 3.2, 3.2), hex(k % 3 ? "#d23c3c" : "#ffd479")); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [q[0], q[1] - 1.2, q[2]], 0.3, 2.4, 0.3), hex("#2a2635")); }
                    for (let k = 0; k < 12; k++) { const sd = (t * 16 + k * A2.sL / 12) % A2.sL; let i = 1; while (i < A2.scum.length - 1 && A2.scum[i] < sd) i++; const a = A2.ski[i - 1], b = A2.ski[i], u = (sd - A2.scum[i - 1]) / ((A2.scum[i] - A2.scum[i - 1]) || 1), x = a[0] + (b[0] - a[0]) * u, z = a[2] + (b[2] - a[2]) * u, y = A2.gAt(x, z); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, y + 1.2, z], 0.9, 1.8, 0.9), carC[k % 8]); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, y + 2.5, z], 0.7, 0.7, 0.7), hex("#ffd0b0")); }
                }
                if (!HQ) return;
                if (!shPass) for (const r of fxRings) { if (r.t < 0) continue; const k = r.t / r.max, sc = 0.15 + k * (r.max > 1 ? 1.4 : 0.8); draw(M.ringW, modelS([1, 0, 0], [0, 0, 1], [0, -1, 0], r.p, sc, sc, 0.12), V.mul(r.c, 0.75 * (1 - k)), 1); }
                if (cam !== 1 && mode !== "over" && !(netRace && netRace.spec) && !(inv > 0 && Math.floor(t * 12) % 2)) draw(M.plane, model(V.mul(F.r, SHIPS[ship].wing), F.u, F.f, pl.p, tk(TOPK)), V.mul(SHIPS[ship].tint, 0.87));
                if (!shPass && game === "race" && race.ghost && !inT && mode === "air") {
                    const gh = ghostAt(race.cd > 0 ? 0 : t - race.t0);
                    if (gh) { const s0 = { pitch: pl.pitch, yaw: pl.yaw, roll: pl.roll }; pl.pitch = gh.pitch; pl.yaw = gh.yaw; pl.roll = gh.roll; const GF = frameOf(); Object.assign(pl, s0);
                        gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 0.35); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); gl.depthMask(false); draw(M.plane, model(GF.r, GF.u, GF.f, gh.p, 1), [0.5, 0.9, 1.1], 1); gl.depthMask(true); gl.disable(gl.BLEND); }
                }
            }
            // 고화질: 총알 · 불꽃 · 연기 · 날개 끝 구름줄을 부드러운 점으로 [x y z 크기 · 빛(미리 곱함) 가림 · 회전]
            const LC2 = {}, hexL = (c) => LC2[c] || (LC2[c] = lin(hex(c)));
            function sprites(F, inT) {
                const L = [], day = inT ? 0.5 : 0.85 * (1 - 0.75 * (TH.night || 0));
                if (cam !== 1 && mode !== "done") for (const tr of trail) for (let k = 1; k < tr.length; k++) for (let i = 0; i < 4; i++) { const q = V.lerp(tr[k - 1], tr[k], i / 4), u = (k - 1 + i / 4) / tr.length; if (u < 0.45) continue; const a = 0.13 * (u - 0.45) * 1.8 * day * Math.min(1, 0.35 + rush); L.push([q[0], q[1], q[2], 0.34 + (1 - u) * 0.5, a, a, a, a * 0.7, 0]); }
                if (game === "race" && race.rivals && !inT) for (const r of race.rivals) { const far = V.len(V.sub(r.p, pl.p)); if (far > 2200) continue; const b = rivalBasis(r), ps = tk(TOPK), one = r.q.mesh.eng === 1, n = r.on ? 9 : 5; for (const s of one ? [0] : [-0.68, 0.68]) for (let k = 0; k < n; k++) { const u = k / n, q = V.add(V.add(r.p, V.mul(b.r, s * ps)), V.mul(b.f, (-8.7 - k * (r.on ? 0.95 : 0.5)) * ps)), e = (1 - u) * (r.on ? 4.5 : 2.4); L.push([q[0], q[1], q[2], (0.62 - u * 0.4) * ps * (one ? 1.5 : 1), e, e * (0.62 - u * 0.25), e * (0.9 - u * 0.75), 0, 0]); } if (r.speed > 120 && far < 900) for (const s of [-1, 1]) for (let k = 0; k < 14; k++) { const u = k / 14, q = V.add(V.add(r.p, V.mul(b.r, s * r.q.mesh.w[4])), V.mul(b.f, -r.q.mesh.w[5] - k * 2.4)), a = 0.05 * (1 - u) * day; L.push([q[0], q[1], q[2], 0.4 + u * 0.7, a, a, a, a * 0.7, 0]); } }
                for (const q of parts) {
                    const u = Math.max(0, q.life / q.max), c = q.c, fire = c[0] > 0.85 && c[2] < 0.78 && c[1] < 0.97, sm = q.g === -4 || q.sm;
                    q.sd = q.sd || 0.1 + Math.random() * 6;
                    if (fire) { const l = V.lerp([1.5, 0.22, 0.03], [3.4, 1.7, 0.5], u * u), k = Math.min(1, u * 1.6) * 0.62; L.push([q.p[0], q.p[1], q.p[2], q.s * (1.5 + (1 - u) * 2.2), l[0] * k, l[1] * k, l[2] * k, (0.85 - 0.35 * u) * k, q.sd]); }
                    else { const l = lin(c), a = (sm ? 0.5 : 0.42) * u, k = (q.sm ? 0.35 : 1) * day; L.push([q.p[0], q.p[1], q.p[2], q.s * (1.3 + (1 - u) * (sm ? 4 : 2.4)), l[0] * a * k, l[1] * a * k, l[2] * a * k, a, q.sd]); }
                }
                for (const b of bullets) { const l = hexL(b.col), v = V.norm(b.v), n = b.smoke || b.seek ? 3 : 7; for (let k = 0; k < n; k++) { const q = V.add(b.p, V.mul(v, -k * b.size * 0.75 * tk(2))), e = (1 - k / n) * 9; L.push([q[0], q[1], q[2], tk(2) * b.size * (1.25 - k / n * 0.7), l[0] * e + 0.6 * e * (k < 2), l[1] * e + 0.6 * e * (k < 2), l[2] * e + 0.6 * e * (k < 2), 0, 0]); } }
                if (cam !== 1 && mode !== "over" && mode !== "done" && !(inv > 0 && Math.floor(t * 12) % 2)) {
                    const ps = tk(TOPK), on = keys.Shift && boost > 0.02, n = on ? 11 : 6, len = on ? 0.95 : 0.5;
                    for (const s of [-0.68, 0.68]) for (let k = 0; k < n; k++) { const u = k / n, q = V.add(V.add(pl.p, V.mul(F.r, s * ps)), V.mul(F.f, (-8.7 - k * len * (0.9 + Math.random() * 0.2)) * ps)), e = (1 - u) * (on ? 5 : 2.6); L.push([q[0], q[1] - 0.05, q[2], (0.62 - u * 0.4) * ps * (on ? 1.15 : 1), e * (0.75 + u * 0.6), e * (0.6 - u * 0.25), e * (1.15 - u * 0.95), 0, 0]); }
                }
                return L;
            }

            function render(F) {
                if (PT && cam === 1) { cam = 2; camPos = null; }   // 세로 화면에는 조종석 시점이 없다
                let eye, look, up;
                const inT = mode === "tunnel";
                if (inT) {
                    if (cam === 1) { eye = V.add(pl.p, V.mul(F.u, 1.4)); look = V.add(eye, V.mul(F.f, 100)); up = F.u; }
                    else { const a = TN.at(tn.s - 24), b = TN.at(tn.s + 30); eye = V.add(a.p, V.add(V.mul(a.r, tn.ox * 0.6), V.mul(a.u, tn.oy * 0.6 + 6))); look = V.add(b.p, V.add(V.mul(b.r, tn.ox * 0.3), V.mul(b.u, tn.oy * 0.3))); up = a.u; }
                } else if (cam === 0) { 
                    if (lookBack) { eye = V.add(V.add(pl.p, V.mul(F.f, 30)), V.mul(F.u0, 9)); look = V.add(pl.p, V.add(V.mul(F.f, -60), V.mul(F.u0, 5))); up = F.u0; }
                    else {   // 기체에서 떨어진 만큼(offset)만 부드럽게 따라간다 — 주사율 · 속도와 상관없이 거리가 같다
                        const want = V.add(V.mul(F.f, -31 - rush * 7), V.mul(F.u0, 9.5)), k = 1 - Math.exp(-Math.max(0, Math.min(0.1, t - camT)) * 6.5); camPos = camPos ? V.lerp(camPos, want, k) : want; eye = V.add(pl.p, camPos); eye[1] = Math.max(eye[1], ground(eye[0], eye[2]) + 2.5);
                        look = V.add(pl.p, V.add(V.mul(F.f, 62), V.add(V.mul(F.u0, 6), V.mul(F.r0, Math.sin(pl.roll) * 13)))); up = V.norm(V.lerp(F.u0, F.u, 0.3)); }
                    camT = t; }
                else if (cam === 1) { eye = V.add(V.add(pl.p, V.mul(F.u, 1.4)), V.mul(F.f, -1)); look = V.add(eye, V.mul(F.f, 100)); up = F.u; camPos = null; }
                else {   // 위에서: 높이 떠서 앞쪽을 넓게 본다 · 빠를수록 더 앞을 본다 · 도는 것은 조금 늦게 따라간다
                    const dY = topYaw === null ? 0 : Math.atan2(Math.sin(pl.yaw - topYaw), Math.cos(pl.yaw - topYaw)); topYaw = topYaw === null || Math.abs(dY) > 1.2 || t < camT ? pl.yaw : topYaw + dY * (1 - Math.exp(-Math.min(0.1, t - camT) * 5)); camT = t;
                    const d = [Math.sin(topYaw), 0, -Math.cos(topYaw)], ah = 95 + Math.min(1, rush) * 35; eye = V.add(pl.p, V.add(V.mul(d, ah - 70), [0, 520 + rush * 50, 0])); look = V.add(pl.p, V.mul(d, ah)); up = d; camPos = null; }
                if (hurtT > 0) eye = V.add(eye, [(Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0]);
                if (keys.Shift && boost > 0.02 && (mode === "air" || mode === "tunnel") && cam !== 2) { const k = 0.35 * rush * rush; eye = V.add(eye, [(Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k]); }
                const fov = cam === 2 && !inT ? 0.8 : 1.1 + Math.min(1.2, rush) * (inT ? 0.14 : 0.3);
                const VIEW = lookAt(eye, look, up), VP = mmul(fov === 1.1 ? PROJ : persp(vf(fov), VW / VH, 1, 5200), VIEW);
                const fog = inT ? V.mul(hex(TH.tube[0]), 0.5) : TH.fog;
                if (HQ) {
                    const SN = V.norm(TH.sun), VP2 = HR.frame({ eye, look, up, fov: vf(fov), asp: VW / VH, inT, SUN: SN, W, t, cam2: cam === 2, rush: cam === 2 || mode === "over" ? 0 : rush, hurt: Math.min(1, Math.max(0, hurtT * 2.5)), tunC: V.mul(lin(hex(TH.tube[0])), 0.6), shadows: true, cock: cam === 1 && mode !== "over" ? HR.cock || (HR.cock = cockpitHQ(gl, VW / 2)) : null, ck: ckMove(), pts: sprites(F, inT),
                        objs: (pr, sh) => { cur = pr; shPass = sh; drawObjs(F, inT); shPass = false; } });
                    cur = G; ctx.imageSmoothingEnabled = true; ctx.drawImage(gc, 0, 0, VW, VH); return VP2;
                }
                gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gc.width, gc.height); gl.clearColor(fog[0], fog[1], fog[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                const SUN = inT ? V.norm(V.add(TN.at(tn.s).u, V.mul(TN.at(tn.s).t, -0.4))) : V.norm(TH.sun);
                if (!inT) {
                    gl.useProgram(sp.p); gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
                    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf); for (let k = 0; k < 8; k++) gl.disableVertexAttribArray(k);
                    gl.enableVertexAttribArray(sp.A.aQ); gl.vertexAttribPointer(sp.A.aQ, 2, gl.FLOAT, false, 0, 0);
                    gl.uniformMatrix4fv(sp.U.uInv, false, invert(VP)); gl.uniform3fv(sp.U.uSun, SUN); gl.uniform3fv(sp.U.uHor, TH.hor); gl.uniform3fv(sp.U.uMid, TH.mid); gl.uniform3fv(sp.U.uTop, TH.top);
                    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disableVertexAttribArray(sp.A.aQ);
                }
                gl.useProgram(G.p); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
                gl.uniformMatrix4fv(G.U.uVP, false, VP); gl.uniform3fv(G.U.uCam, eye); gl.uniform3fv(G.U.uSun, SUN); gl.uniform3fv(G.U.uFog, fog); gl.uniform1f(G.U.uT, t);
                gl.uniform3fv(G.U.uAmb, inT ? [0.6, 0.55, 0.72] : TH.amb); gl.uniform3fv(G.U.uSunC, TH.sunc); gl.uniform1f(G.U.uLava, TH.lava); gl.uniform1f(G.U.uFogD, inT ? 650 : 2600);
                const box = (p, s, col, e = 1) => draw(M.cube, model([1, 0, 0], [0, 1, 0], [0, 0, -1], p, s), col, e);
                drawObjs(F, inT);
                for (const r of fxRings) { if (r.t < 0) continue; const k = r.t / r.max, sc = 0.15 + k * (r.max > 1 ? 1.4 : 0.8); draw(M.ringW, modelS([1, 0, 0], [0, 0, 1], [0, -1, 0], r.p, sc, sc, 0.25), V.mul(r.c, 1 - k * 0.6), 1); }
                if (!inT && cam !== 1 && mode !== "over") {   // 기체 그림자 (땅 · 지붕 위) — 높이를 가늠하게
                    const sy = solidTop(pl.p[0], pl.p[2]), ps = tk(TOPK), rfS = [Math.cos(pl.yaw), 0, Math.sin(pl.yaw)], ffS = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)];
                    if (pl.p[1] - sy < 420) { const sc = V.lerp(TH.fog, [0.12, 0.1, 0.2], 0.75); draw(M.plane, modelS(rfS, [0, 1, 0], ffS, [pl.p[0], sy + 0.5, pl.p[2]], ps, 0.02, ps), sc, 1); if (craft) draw(M.rotor, modelS(rfS, [0, 1, 0], ffS, [pl.p[0], sy + 0.6, pl.p[2]], ps, 0.02, ps), sc, 1); }
                }
                for (const b of bullets) box(b.p, b.size * tk(2), hex(b.col));
                for (const q of parts) box(q.p, q.s * Math.max(0.2, q.life / q.max), q.c);
                const arr = [];
                for (const tr of trail) for (let k = 1; k < tr.length; k++) for (const v of [tr[k - 1], tr[k]]) arr.push(v[0], v[1], v[2], 0, 1, 0, 1, 1, 1, 3);
                if (arr.length && cam !== 1 && mode !== "done") { gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW); draw({ b: trailBuf, n: arr.length / 10 }, I4, [0.95, 0.95, 1], 1, gl.LINES); }
                if (cam !== 1 && mode !== "over" && !(netRace && netRace.spec) && !(inv > 0 && Math.floor(t * 12) % 2)) {
                    const ps = tk(TOPK);
                    if (craft === 0) {
                        draw(M.plane, model(V.mul(F.r, SHIPS[ship].wing), F.u, F.f, pl.p, ps), SHIPS[ship].tint);
                        const fl = 1.2 + (keys.Shift && boost > 0.02 ? 3.5 : 0.6) + Math.random() * 0.8;
                        draw(M.flame, model(F.r, F.u, F.f, V.add(pl.p, V.mul(F.f, -7.9 * ps)), ps, fl * ps), [1, 1, 1], 1);
                    }
                }
                if (game === "race" && race.ghost && !inT && mode === "air") {   // 최고 기록 고스트 (반투명)
                    const gh = ghostAt(race.cd > 0 ? 0 : t - race.t0);
                    if (gh) { const s0 = { pitch: pl.pitch, yaw: pl.yaw, roll: pl.roll }; pl.pitch = gh.pitch; pl.yaw = gh.yaw; pl.roll = gh.roll; const GF = frameOf(); Object.assign(pl, s0);
                        gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 0.42); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); gl.depthMask(false);
                        draw(M.plane, model(GF.r, GF.u, GF.f, gh.p, 1), [0.7, 1.1, 1.4], 1); gl.depthMask(true); gl.disable(gl.BLEND); }
                }
                ctx.drawImage(gc, 0, 0, VW, VH);
                if (rush > 0.12 && cam !== 2 && mode !== "over") {   // 속도감: 가운데로 모이는 줌 블러
                    ctx.save(); ctx.imageSmoothingEnabled = true;
                    for (let k = 1; k <= 3; k++) { const sc = 1 + 0.016 * k * rush; ctx.globalAlpha = Math.min(0.34, 0.3 * rush / k); ctx.drawImage(gc, VW / 2 * (1 - sc), VH / 2 * (1 - sc), VW * sc, VH * sc); }
                    ctx.restore();
                }
                return VP;
            }

            // ---------------- 화면 글자 · 계기
            const proj = (VP, p) => { const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13], w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15]; return { x: (x / w * 0.5 + 0.5) * VW, y: (0.5 - y / w * 0.5) * VH, w }; };
            const bar = (x, y, w, h, v, col, lab) => { ctx.fillStyle = "#00000088"; ctx.fillRect(x, y, w, h); ctx.fillStyle = col; ctx.fillRect(x + 1, y + 1, Math.max(0, (w - 2) * v), h - 2); if (lab) txt(lab, x, y - 9, P.ink, 8); };
            const shipIcon = (x, y, on) => { ctx.fillStyle = on ? P.pink2 : "#00000066"; ctx.fillRect(x + 3, y, 2, 6); ctx.fillRect(x, y + 3, 8, 2); ctx.fillRect(x + 2, y + 6, 4, 1); };
            function gauge(x, y, r, v, lab, val) {
                ctx.fillStyle = "#11191f"; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.strokeStyle = "#5d7480"; ctx.lineWidth = 1; ctx.stroke();
                const a = -3.93 + Math.max(0, Math.min(1, v)) * 7.85; ctx.strokeStyle = P.orange; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); ctx.stroke(); ctx.lineWidth = 1;
                txt(lab, x, y + r + 1, "#9fb3bb", 8, "center"); txt(val, x, y + 3, P.ink, 8, "center");
            }
            // 조종석 HUD: 피치 사다리는 실제 바깥 수평선 위치에 맞춰 그린다 (그 방향의 먼 점을 화면에 투영)
            function headUp(VP) {
                if (HQ) return headHQ(VP);
                const G2 = "#7ee0a0", ff = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)], rf = [Math.cos(pl.yaw), 0, Math.sin(pl.yaw)];
                ctx.save(); ctx.beginPath(); ctx.rect(70, 8, VW - 140, 140 + CY()); ctx.clip(); ctx.strokeStyle = G2; ctx.fillStyle = G2; ctx.lineWidth = 1;
                for (let deg = -30; deg <= 30; deg += 10) {
                    const a = deg * Math.PI / 180, dir = V.add(V.mul(ff, Math.cos(a)), [0, Math.sin(a), 0]), c0 = V.add(pl.p, V.mul(dir, 600));
                    const L1 = proj(VP, V.add(c0, V.mul(rf, -70))), L2 = proj(VP, V.add(c0, V.mul(rf, -22))), R1 = proj(VP, V.add(c0, V.mul(rf, 22))), R2 = proj(VP, V.add(c0, V.mul(rf, 70)));
                    if (L1.w <= 0 || R2.w <= 0) continue;
                    ctx.setLineDash(deg < 0 ? [2, 2] : []); ctx.beginPath(); ctx.moveTo(L1.x, L1.y); ctx.lineTo(L2.x, L2.y); ctx.moveTo(R1.x, R1.y); ctx.lineTo(R2.x, R2.y); ctx.stroke();
                    if (deg) { txt(String(deg), L1.x - 3, L1.y - 4, G2, 8, "right"); } else { ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(L2.x, L2.y); ctx.lineTo(R1.x, R1.y); ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1; }
                }
                ctx.setLineDash([]);
                // 방위 띠
                const hdg = ((pl.yaw * 180 / Math.PI) % 360 + 360) % 360;
                for (let d = -40; d <= 40; d += 5) { const v = Math.round(hdg / 5) * 5 + d, x = VW / 2 + (v - hdg) * 2.4; if (x < 90 || x > VW - 90) continue; const vv = ((v % 360) + 360) % 360; ctx.fillRect(Math.round(x), 22, 1, vv % 10 ? 2 : 4); if (vv % 30 === 0) txt(vv === 0 ? "북" : vv === 90 ? "동" : vv === 180 ? "남" : vv === 270 ? "서" : String(vv / 10), x, 27, G2, 8, "center"); }
                ctx.fillRect(VW / 2, 18, 1, 3);
                // 속도 · 고도 · G · 레이더 고도 · 미사일
                ctx.strokeRect(80.5, 70.5, 30, 11); txt(String(Math.round(pl.speed)), 108, 72, G2, 8, "right"); txt("속도", 82, 84, G2, 8);
                ctx.strokeRect(VW - 112.5, 70.5, 32, 11); txt(String(Math.round(pl.p[1])), VW - 82, 72, G2, 8, "right"); txt("고도", VW - 110, 84, G2, 8);
                txt(`G ${gNow.toFixed(1)}`, 82, 100, G2, 8); txt(`R ${Math.round(pl.p[1] - ground(pl.p[0], pl.p[2]))}`, VW - 110, 100, G2, 8);
                txt("미사일 " + rails.map((x) => (x === 0 ? "■" : "□")).join(""), 82, 130, G2, 8);
                
                if (pl.p[1] - ground(pl.p[0], pl.p[2]) < 30 && Math.floor(t * 4) % 2) txt("PULL UP", VW / 2, 110, P.red, 9, "center", true);
                ctx.restore();
            }
            // ================ 고화질 조종석의 화면들 (입체 조종석 위 정해진 자리에 그린다)
            const lowAlt = (a) => pl.speed > 100 && a < (game === "race" ? 10 : 26);   // 활주로 위 · 경주 저공 구간에서는 울리지 않게
            let ckx = 0, cky = 0, mapC = null, mapW = null;
            function ckMove() {   // 몸이 쏠리는 만큼 조종석이 조금 움직인다 · 가속할 때 떨림
                const q = keys.Shift && boost > 0.02 ? rush * 0.5 : 0; ckx += ((mode === "tunnel" ? 0 : -Math.sin(pl.roll) * 6) - ckx) * 0.12; cky += ((mode === "tunnel" ? 0 : Math.max(-4, Math.min(4, (gNow - 1) * 2.2))) - cky) * 0.12;
                ckMove.x = ckx + (Math.random() - 0.5) * q; ckMove.y = cky + (Math.random() - 0.5) * q; return [ckMove.x / VW * 2, -ckMove.y / VH * 2];
            }
            function mapOf() {   // 지형 지도 그림 (세계를 만들 때 한 번)
                if (mapW === W) return mapC; mapW = W; mapC = document.createElement("canvas"); mapC.width = mapC.height = N; const g = mapC.getContext("2d"), I = g.createImageData(N, N), sea = hex(TH.deep), sh = hex(TH.mid2), rk = hex(TH.rock[0]), sn = hex(TH.snow), av = V.mul(TH.land.map(hex).reduce((a, b) => V.add(a, b), [0, 0, 0]), 1 / TH.land.length);
                for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = W.H[j * (N + 1) + i], hx = W.H[j * (N + 1) + Math.min(N, i + 1)], lit = Math.max(0.55, Math.min(1.35, 1 + (h - hx) * 0.012)); let c = h <= 0 ? V.lerp(sh, sea, Math.min(1, -h / 30)) : V.mul(h > 280 ? sn : h > 150 ? V.lerp(av, rk, Math.min(1, (h - 150) / 80)) : av, lit); if (h > 0 && cityOf(i * CELL - HALF, j * CELL - HALF) > 0.5) c = [0.62, 0.6, 0.68]; c = V.mul(c, 0.72); const o = (j * N + i) * 4; I.data[o] = c[0] * 255; I.data[o + 1] = c[1] * 255; I.data[o + 2] = c[2] * 255; I.data[o + 3] = 255; }
                g.putImageData(I, 0, 0); return mapC;
            }
            const GRN = "#8dffb0", scr = (cx, y, w, h, fn) => { ctx.save(); ctx.beginPath(); ctx.rect(cx - w / 2, y, w, h); ctx.clip(); fn(cx - w / 2, y, w, h); const g = ctx.createLinearGradient(cx - w / 2, y, cx + w / 2, y + h); g.addColorStop(0, "rgba(255,255,255,.13)"); g.addColorStop(0.32, "rgba(255,255,255,.03)"); g.addColorStop(0.33, "rgba(255,255,255,0)"); ctx.fillStyle = g; ctx.fillRect(cx - w / 2, y, w, h); ctx.restore(); };
            const T2 = (s, x, y, c, z = 6, al = "left", b) => { ctx.font = `${b ? "bold " : ""}${z}px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = "top"; ctx.fillStyle = c; ctx.fillText(s, x, y); };
            function mapBody(x, y, w, h, cx, cy, rad, round) {
                    const RG = game === "race" ? 1100 : 2400, blink = Math.floor(t * 5) % 2, k = rad / RG, cs = Math.cos(pl.yaw), sn = Math.sin(pl.yaw), rel = (px, pz) => { const dx = px - pl.p[0], dz = pz - pl.p[2]; return [cx + (dx * cs + dz * sn) * k, cy + (dz * cs - dx * sn) * k]; };
                    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-pl.yaw); ctx.scale(CELL * k, CELL * k); ctx.imageSmoothingEnabled = true; ctx.drawImage(mapOf(), -(pl.p[0] + HALF) / CELL, -(pl.p[2] + HALF) / CELL); ctx.restore();
                    ctx.strokeStyle = "#ffffff44"; ctx.lineWidth = 0.5; for (const f of [0.5, 1]) { ctx.beginPath(); ctx.arc(cx, cy, RG * k * f * 0.95, 0, 6.283); ctx.stroke(); }
                    const mk = (px, pz, c, r2, keep) => { let [a, b] = rel(px, pz); if (keep && round) { const l = Math.hypot(a - cx, b - cy), m = rad - 3; if (l > m) { a = cx + (a - cx) * m / l; b = cy + (b - cy) * m / l; } } else if (keep) { a = Math.max(x + 4, Math.min(x + w - 4, a)); b = Math.max(y + 4, Math.min(y + h - 4, b)); } ctx.fillStyle = "#000a"; ctx.beginPath(); ctx.arc(a, b, r2 + 0.7, 0, 6.283); ctx.fill(); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(a, b, r2, 0, 6.283); ctx.fill(); };
                    if (game === "race") { ctx.strokeStyle = "#7fe3f0"; ctx.lineWidth = 0.9; ctx.beginPath(); race.rings.forEach((q, i) => { const [a, b] = rel(q.p[0], q.p[2]); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); }); ctx.closePath(); ctx.stroke(); for (const r of race.rivals) mk(r.p[0], r.p[2], r.q.col, 1.7); const R = race.rings[race.ri]; mk(R.p[0], R.p[2], blink ? "#ffd05a" : "#fff", 2.1, true); }
                    else { for (const b of PADS) if (b.kind === "base" && b.alive) mk(b.x, b.z, "#ffb86b", 2); for (const it of items) mk(it.p[0], it.p[2], "#7ee0a0", 1.3); for (const e of enemies) mk(e.p[0], e.p[2], blink ? "#ff4a5a" : "#ffb3c0", 1.7); if (boss) mk(boss.p[0], boss.p[2], "#ff4a5a", 3); const g = goals[gi]; if (g && g.pos) mk(g.pos[0], g.pos[2], blink ? "#7fe3f0" : "#fff", 2.2, true); }
                    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(cx, cy - 4); ctx.lineTo(cx + 3, cy + 3); ctx.lineTo(cx, cy + 1.4); ctx.lineTo(cx - 3, cy + 3); ctx.closePath(); ctx.fill(); ctx.stroke();
                    return RG;
            }
            function cockpitPanels() {
                ctx.save(); ctx.translate(VW / 2 + ckMove.x, ckMove.y); const air = mode !== "tunnel", D = CK_MFD(VW / 2), alt = air ? pl.p[1] - ground(pl.p[0], pl.p[2]) : 0, blink = Math.floor(t * 5) % 2, low = shield < 30;
                // 왼쪽: 기체 상태
                scr(...D[0], (x, y, w, h) => {
                    ctx.fillStyle = "#07131a"; ctx.fillRect(x, y, w, h); T2(game === "race" ? "순위" : "기체 상태", x + 4, y + 3, "#7fe3f0", 6, "left", true); T2(SHIPS[ship].name.split(" ")[0], x + w - 4, y + 3, "#9fb6c4", 6, "right");
                    if (game === "race" && race.rivals) standings().forEach((q, i) => { const yy = y + 11.5 + i * 6.7; if (q.me) { ctx.fillStyle = "#ffd05a33"; ctx.fillRect(x + 2, yy - 0.3, w * 0.49, 6.7); } T2(String(i + 1), x + 9, yy, "#9fb6c4", 5.6, "right"); T2(q.name, x + 12, yy, q.me ? "#ffd05a" : q.col, 5.6, "left", true); });
                    const cx = x + w * 0.27 + (game === "race" ? 9999 : 0), cy = y + 34, sc = low ? (blink ? "#ff5a5a" : "#7a2430") : shield < 60 ? "#ffd05a" : "#5ff0a0"; ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = sc + "33"; ctx.strokeStyle = sc; ctx.lineWidth = 0.9; ctx.beginPath();
                    [[0, -20], [2.4, -11], [3, -4], [17, 7], [17, 10], [3.4, 8], [3.4, 12], [8, 16], [8, 18], [0, 16.5], [-8, 18], [-8, 16], [-3.4, 12], [-3.4, 8], [-17, 10], [-17, 7], [-3, -4], [-2.4, -11]].forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fill(); ctx.stroke();
                    if (air && game !== "race") rails.forEach((v, i) => { ctx.fillStyle = v === 0 ? "#ffb86b" : "#3a3f46"; ctx.fillRect([-14, -9, 7.4, 12.4][i], 0.5 + (i === 0 || i === 3 ? 2 : -1), 1.7, 6); }); ctx.restore();
                    const bx = x + w * 0.54, bw = w * 0.42, meter = (yy, lab, v, c, tx) => { T2(lab, bx, yy, "#9fb6c4", 6); T2(tx, bx + bw, yy, "#e8f6ff", 6, "right", true); ctx.fillStyle = "#16303c"; ctx.fillRect(bx, yy + 8, bw, 3.4); ctx.fillStyle = c; ctx.fillRect(bx, yy + 8, bw * Math.max(0, Math.min(1, v)), 3.4); ctx.fillStyle = "#07131a"; for (let k = 1; k < 10; k++) ctx.fillRect(bx + bw * k / 10 - 0.25, yy + 8, 0.5, 3.4); };
                    meter(y + 13, "실드", shield / 100, sc, `${Math.max(0, Math.round(shield))}%`); meter(y + 28, "연료", boost, boost < 0.2 ? "#ff7a5a" : "#5fd0ff", `${Math.round(boost * 100)}%`); const th = keys.Shift && boost > 0.02 ? 1 : Math.min(1, pl.speed / SHIPS[ship].boost); meter(y + 43, "추력", th, th > 0.9 ? "#ff9a4a" : "#c8d8e4", `${Math.round(th * 100)}%`);
                });
                // 가운데: 자세 · 속도 · 고도 (터널에서는 진행)
                scr(...D[1], (x, y, w, h) => {
                    const cx = x + w / 2, cy = y + h / 2 + 2;
                    if (!air) { ctx.fillStyle = "#07131a"; ctx.fillRect(x, y, w, h); T2("땅속 터널", cx, y + 4, "#7fe3f0", 7, "center", true); const u = tn.s / TN.L; for (let k = 0; k < 6; k++) { const q = ((k + (t * 1.6) % 1) / 6) ** 2; ctx.strokeStyle = `rgba(127,227,240,${0.15 + q * 0.7})`; ctx.lineWidth = 0.6 + q; ctx.beginPath(); ctx.arc(cx, cy, 2 + q * 34, 0, 6.283); ctx.stroke(); } ctx.fillStyle = "#ff7eb6"; ctx.beginPath(); ctx.arc(cx + tn.ox * 0.8, cy - tn.oy * 0.8, 1.8, 0, 6.283); ctx.fill(); ctx.fillStyle = "#16303c"; ctx.fillRect(x + 6, y + h - 7, w - 12, 3); ctx.fillStyle = "#7fe3f0"; ctx.fillRect(x + 6, y + h - 7, (w - 12) * u, 3); return; }
                    const P1 = 1.05, off = pl.pitch * 57.3 * P1; ctx.save(); ctx.translate(cx, cy); ctx.rotate(-pl.roll); let g = ctx.createLinearGradient(0, off - 60, 0, off); g.addColorStop(0, "#0d3f86"); g.addColorStop(1, "#58a8ea"); ctx.fillStyle = g; ctx.fillRect(-90, off - 160, 180, 160); g = ctx.createLinearGradient(0, off, 0, off + 60); g.addColorStop(0, "#9a6a3c"); g.addColorStop(1, "#3c2614"); ctx.fillStyle = g; ctx.fillRect(-90, off, 180, 160); ctx.fillStyle = "#fff"; ctx.fillRect(-90, off - 0.4, 180, 0.8);
                    for (let d = -60; d <= 60; d += 5) { if (!d) continue; const yy = off - d * P1, l = d % 10 ? 4 : 9; if (Math.abs(yy) > 25) continue; ctx.fillRect(-l, yy - 0.25, l * 2, 0.5); if (d % 10 === 0) { T2(String(Math.abs(d)), l + 1.5, yy - 2.6, "#fff", 4.6); } } ctx.restore();
                    ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = "#ffffffaa"; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.arc(0, 0, 27, -2.6, -0.54); ctx.stroke(); for (const a of [-60, -45, -30, -15, 0, 15, 30, 45, 60]) { const q = (a - 90) * 0.01745, l = a % 30 ? 2 : 3.4; ctx.beginPath(); ctx.moveTo(Math.cos(q) * 27, Math.sin(q) * 27); ctx.lineTo(Math.cos(q) * (27 + l), Math.sin(q) * (27 + l)); ctx.stroke(); } ctx.rotate(-pl.roll); ctx.fillStyle = "#ffd05a"; ctx.beginPath(); ctx.moveTo(0, -26.6); ctx.lineTo(-2.2, -22.6); ctx.lineTo(2.2, -22.6); ctx.fill(); ctx.restore();
                    ctx.fillStyle = "#ffd05a"; ctx.fillRect(cx - 14, cy - 0.6, 8, 1.3); ctx.fillRect(cx + 6, cy - 0.6, 8, 1.3); ctx.fillRect(cx - 0.8, cy - 0.8, 1.6, 1.6);
                    const tape = (tx, v, st, right, col) => { const tw = 16; ctx.save(); ctx.beginPath(); ctx.rect(tx, y, tw, h); ctx.clip(); ctx.fillStyle = "#05080ccc"; ctx.fillRect(tx, y, tw, h); for (let k = Math.ceil(v / st) - 5; k <= v / st + 5; k++) { const yy = cy - (k * st - v) / st * 7; ctx.fillStyle = "#cfe0ea"; ctx.fillRect(right ? tx : tx + tw - 3, yy - 0.25, 3, 0.5); if (k % 2 === 0 && k >= 0 && Math.abs(yy - cy) > 6.5) T2(String(k * st), right ? tx + tw - 1 : tx + tw - 4, yy - 2.6, "#cfe0ea", 4.6, "right"); } ctx.fillStyle = "#05080c"; ctx.fillRect(tx, y, tw, 8.4); ctx.fillStyle = "#000"; ctx.fillRect(tx, cy - 4.4, tw, 8.8); ctx.strokeStyle = col; ctx.lineWidth = 0.7; ctx.strokeRect(tx + 0.4, cy - 4.4, tw - 0.8, 8.8); T2(String(Math.round(v)), tx + tw - 2, cy - 3.6, col, 6.4, "right", true); ctx.restore(); };
                    tape(x, pl.speed, 20, false, pl.speed > 230 ? "#ff9a4a" : "#8dffb0"); tape(x + w - 16, alt, 20, true, lowAlt(alt) ? "#ff6b6b" : "#8dffb0"); T2("속도", x + 2, y + 1.6, "#7fe3f0", 5); T2("고도", x + w - 2, y + 1.6, "#7fe3f0", 5, "right");
                });
                // 오른쪽: 움직이는 지형 지도
                scr(...D[2], (x, y, w, h) => {
                    ctx.fillStyle = "#07131a"; ctx.fillRect(x, y, w, h); const cx = x + w / 2, cy = y + h * 0.66;
                    if (!air) { T2("신호 없음", cx, y + h / 2 - 4, blink ? "#ff7a5a" : "#5a3a34", 8, "center", true); return; }
                    const RG = mapBody(x, y, w, h, cx, cy, h * 0.62, false);
                    ctx.fillStyle = "#07131acc"; ctx.fillRect(x, y, w, 9); T2("지도", x + 4, y + 1.5, "#7fe3f0", 6, "left", true); T2(`${(RG / 1000).toFixed(1)}km`, x + w - 4, y + 1.5, "#9fb6c4", 6, "right");
                });
                // 경고등 줄
                const hot = !!bullets.find((b) => !b.mine && b.seek), W4 = [["저고도", air && lowAlt(alt), "#ff5a5a"], ["연료", boost < 0.15, "#ffb84a"], ["실드", low, "#ff5a5a"], ["미사일", hot, "#ff5a5a"], ["가속", keys.Shift && boost > 0.02, "#5ff0a0"]];
                W4.forEach(([s2, on, c], i) => { const x = (i - 2) * 17, lit = on && (c !== "#ff5a5a" || blink); ctx.fillStyle = "#0a0b0e"; ctx.fillRect(x - 8, 226, 16, 7); if (lit) { ctx.shadowColor = c; ctx.shadowBlur = 14; } ctx.fillStyle = lit ? c : "#1c1d22"; ctx.fillRect(x - 7.2, 226.8, 14.4, 5.4); ctx.shadowBlur = 0; T2(s2, x, 227.2, lit ? "#1a0a08" : "#5a5d68", 4.4, "center", true); });
                ctx.restore();
                // 유리 비침
                ctx.save(); const g = ctx.createLinearGradient(0, 0, VW, 210); g.addColorStop(0.1, "rgba(255,255,255,0)"); g.addColorStop(0.2, "rgba(255,255,255,.055)"); g.addColorStop(0.27, "rgba(255,255,255,.01)"); g.addColorStop(0.62, "rgba(255,255,255,0)"); g.addColorStop(0.7, "rgba(255,255,255,.04)"); g.addColorStop(0.74, "rgba(255,255,255,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, VW, 209); ctx.restore();
            }
            function headHQ(VP) {   // 앞 유리판(HUD): 초록 글씨가 유리판 안에만 보인다
                const cx = VW / 2 + ckMove.x, oy = ckMove.y; ctx.save(); ctx.beginPath(); ctx.moveTo(cx - 103, 206 + oy); ctx.lineTo(cx - 102, 74 + oy); ctx.lineTo(cx - 90, 63 + oy); ctx.lineTo(cx + 90, 63 + oy); ctx.lineTo(cx + 102, 74 + oy); ctx.lineTo(cx + 103, 206 + oy); ctx.closePath(); ctx.fillStyle = "rgba(4,30,22,.2)"; ctx.fill(); ctx.clip();
                ctx.shadowColor = "rgba(0,34,14,.95)"; ctx.shadowBlur = 4; ctx.strokeStyle = GRN; ctx.fillStyle = GRN; ctx.lineWidth = 0.9; const L = (a, b, c, d) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); }, G = (s2, x, y, z = 7, al = "left", b) => { ctx.save(); ctx.font = `${b ? "bold " : ""}${z}px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = "top"; ctx.lineJoin = "round"; ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(2,28,14,.75)"; ctx.strokeText(s2, x, y); ctx.restore(); T2(s2, x, y, GRN, z, al, b); };
                const ff = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)], rf = [Math.cos(pl.yaw), 0, Math.sin(pl.yaw)];
                ctx.save(); ctx.beginPath(); ctx.rect(cx - 64, 84 + oy, 128, 116); ctx.clip();
                for (let d = -60; d <= 60; d += 5) { const a = d * Math.PI / 180, c0 = V.add(pl.p, V.mul(V.add(V.mul(ff, Math.cos(a)), [0, Math.sin(a), 0]), 600)), w1 = d === 0 ? 120 : 46, w0 = d === 0 ? 16 : 18, q = [-w1, -w0, w0, w1].map((e) => proj(VP, V.add(c0, V.mul(rf, e)))); if (q.some((e) => e.w <= 0)) continue; if (d % 10 && Math.abs(d) > 5 && d) continue; ctx.setLineDash(d < 0 ? [3, 2] : []); L(q[0].x, q[0].y, q[1].x, q[1].y); L(q[2].x, q[2].y, q[3].x, q[3].y); ctx.setLineDash([]); if (d) { const s2 = d > 0 ? 3 : -3, nx = Math.sin(pl.roll) * 0; L(q[0].x, q[0].y, q[0].x + nx, q[0].y + s2); L(q[3].x, q[3].y, q[3].x + nx, q[3].y + s2); G(String(Math.abs(d)), q[0].x - 2, q[0].y - 3.4, 6, "right"); } }
                const vf = frameOf().f, fv = proj(VP, V.add(pl.p, V.mul(vf, 600))); if (fv.w > 0) { ctx.beginPath(); ctx.arc(fv.x, fv.y, 3.4, 0, 6.283); ctx.stroke(); L(fv.x - 9, fv.y, fv.x - 3.4, fv.y); L(fv.x + 3.4, fv.y, fv.x + 9, fv.y); L(fv.x, fv.y - 7, fv.x, fv.y - 3.4); } ctx.restore();
                const hdg = ((pl.yaw * 180 / Math.PI) % 360 + 360) % 360, hy = 79 + oy; for (let d = -30; d <= 30; d += 5) { const v = Math.round(hdg / 5) * 5 + d, x = cx + (v - hdg) * 1.9; if (Math.abs(x - cx) > 52) continue; const vv = ((v % 360) + 360) % 360; L(x, hy, x, hy + (vv % 10 ? 2 : 3.6)); if (vv % 30 === 0) G({ 0: "북", 90: "동", 180: "남", 270: "서" }[vv] || String(vv / 10), x, hy - 8.4, 6.6, "center", true); } ctx.beginPath(); ctx.moveTo(cx, hy + 4.4); ctx.lineTo(cx - 2.4, hy + 8); ctx.lineTo(cx + 2.4, hy + 8); ctx.closePath(); ctx.fill();
                const alt = pl.p[1] - ground(pl.p[0], pl.p[2]), y0 = 146 + oy; for (const [s1, v, st, lab] of [[-1, pl.speed, 20, "속도"], [1, alt, 20, "고도"]]) { const x = cx + s1 * 70; ctx.save(); ctx.beginPath(); ctx.rect(x - 28, y0 - 32, 56, 64); ctx.clip(); L(x, y0 - 32, x, y0 + 32); for (let k = Math.ceil(v / st) - 4; k <= v / st + 4; k++) { if (k < 0) continue; const yy = y0 - (k * st - v) / st * 9; L(x, yy, x + s1 * (k % 2 ? 2.5 : 4.5), yy); if (k % 2 === 0 && Math.abs(yy - y0) > 8 && Math.abs(yy - y0) < 28) G(String(k * st), x + s1 * 6.5, yy - 3.4, 6, s1 < 0 ? "right" : "left"); } ctx.restore(); ctx.save(); ctx.shadowBlur = 0; ctx.fillStyle = "#04140ccc"; ctx.fillRect(s1 < 0 ? x - 30 : x + 5, y0 - 5.5, 25, 11); ctx.restore(); ctx.strokeRect(s1 < 0 ? x - 30 : x + 5, y0 - 5.5, 25, 11); G(String(Math.round(v)), s1 < 0 ? x - 7.5 : x + 27.5, y0 - 4.2, 8.4, "right", true); G(lab, x + s1 * 17.5, y0 - 43, 6.6, "center"); }
                G(`${gNow.toFixed(1)} G`, cx - 98, 184 + oy, 7); if (game === "race") G(`${race.place}위`, cx + 98, 184 + oy, 8, "right", true); else { G(WEAPONS[wi].name, cx + 98, 184 + oy, 7, "right", true); G(ammo[wi] === Infinity ? "∞" : String(ammo[wi]), cx + 98, 193 + oy, 7, "right"); G(`미사일 ${rails.filter((v) => v === 0).length}`, cx - 98, 193 + oy, 7); }
                if (lowAlt(alt) && Math.floor(t * 4) % 2) { ctx.shadowColor = "#ff2a2a"; T2("PULL UP", cx, 176 + oy, "#ff6b6b", 11, "center", true); } ctx.restore();
            }
            // ================ 뒤에서 · 위에서 보기의 화면 글자 (왼쪽 아래 상태판 · 오른쪽 아래 지형 지도)
            const TOPK = 2.5, tk = (v) => (cam === 2 && mode !== "tunnel" ? v : 1);   // 위에서 볼 때 기체 · 적 · 총알을 키우는 배수
            let lookBack = false, topYaw = null, camT = 0, hitDir = null;
            function plate(x, y, w, h) { ctx.fillStyle = "rgba(8,12,22,.62)"; ctx.beginPath(); ctx.moveTo(x + 5, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - 5); ctx.lineTo(x + w - 5, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + 5); ctx.closePath(); ctx.fill(); ctx.strokeStyle = "rgba(127,227,240,.4)"; ctx.lineWidth = 0.7; ctx.stroke(); }
            function roundMap() {
                const R = 33, cx = VW - R - 9, cy = VH - R - 9 - PB; ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.fillStyle = "#07131a"; ctx.fill(); ctx.clip(); const RG = mapBody(cx - R, cy - R, R * 2, R * 2, cx, cy, R, true); ctx.restore();
                ctx.strokeStyle = "rgba(127,227,240,.75)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.stroke(); const a = -pl.yaw - Math.PI / 2, nx = cx + Math.cos(a) * R, ny = cy + Math.sin(a) * R; ctx.fillStyle = "#07131a"; ctx.beginPath(); ctx.arc(nx, ny, 4.6, 0, 6.283); ctx.fill(); T2("북", nx, ny - 3.6, "#ff9a8a", 6.4, "center", true); T2(`${(RG / 1000).toFixed(1)}km`, cx, cy + R - 9, "#dbe8f0", 5.6, "center");
            }
            // 조준: 겨누는 적까지의 거리에 맞춰 십자를 놓고, 적이 갈 자리를 동그라미로 알려 준다
            function aimMarks(VP, F) {
                let best = null, bs = 0.93; if (game !== "race" && mode === "air") for (const g of targets()) { const d = V.sub(g.p, pl.p), l = V.len(d), k = V.dot(d, F.f) / l; if (l < 950 && k > bs) { bs = k; best = { g, l }; } }
                const q = proj(VP, V.add(pl.p, V.mul(F.f, best ? best.l : 400))); let on = false;
                if (best) {
                    const tt = best.l / (pl.speed + [520, 480, 330, 260, 520][wi]), lead = best.g.kind === "drone" ? V.add(best.g.p, V.mul(best.g.o.f, 78 * tt)) : best.g.p, d = V.sub(lead, pl.p), al = V.dot(d, F.f), ql = proj(VP, lead); on = V.len(V.sub(d, V.mul(F.f, al))) < best.g.r;
                    if (ql.w > 0) { ctx.strokeStyle = on ? "#ff5a5a" : "#ffd05a"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(ql.x, ql.y, 5.5, 0, 6.283); ctx.stroke(); if (!on && q.w > 0) { ctx.globalAlpha = 0.45; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(ql.x, ql.y); ctx.stroke(); ctx.globalAlpha = 1; } if (best.g.kind !== "boss") txt((on ? "조준됨 " : "") + Math.round(best.l) + "m", ql.x, ql.y + 8, on ? "#ff8a8a" : "#ffe09a", 7, "center"); }
                }
                if (q.w > 0) { ctx.strokeStyle = ctx.fillStyle = on ? "#ff5a5a" : P.cyan; ctx.lineWidth = 1.3; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(q.x + a * 3, q.y + b * 3); ctx.lineTo(q.x + a * 8, q.y + b * 8); ctx.stroke(); } ctx.fillRect(q.x - 0.7, q.y - 0.7, 1.4, 1.4); }
            }
            function topMarks(VP, F) {   // 위에서 보기: 쏘는 방향 · 갈 길 · 링 자리
                if (mode !== "air") return; const at = (p) => proj(VP, p), me = at(pl.p); ctx.save(); ctx.lineCap = "round";
                const line = (L, c, w2, dash) => { ctx.strokeStyle = c; ctx.lineWidth = w2; ctx.setLineDash(dash); ctx.beginPath(); L.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.stroke(); ctx.setLineDash([]); };
                if (game === "race") {
                    const n = race.rings.length, R0 = race.rings[race.ri], s1 = race.loop.at[race.ri], L = [me, at(R0.p)]; for (let d = 35; d < 900; d += 35) L.push(at(loopAt(s1 + d))); line(L, "rgba(255,208,90,.6)", 2.2, [5, 6]);
                    for (let k = 2; k >= 0; k--) { const R = race.rings[(race.ri + k) % n], q = at(R.p), b = basis(R.n); line([at(V.add(R.p, V.mul(b.r, 26))), at(V.add(R.p, V.mul(b.r, -26)))], k ? "rgba(200,225,255,.75)" : "#ffd05a", k ? 2 : 4, []); if (!k) { ctx.strokeStyle = "#ffd05a"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(q.x, q.y, 18 + Math.sin(t * 6) * 2, 0, 6.283); ctx.stroke(); } }
                } else {
                    line([at(V.add(pl.p, V.mul(F.f, 40))), at(V.add(pl.p, V.mul(F.f, 420)))], "rgba(127,227,240,.45)", 1.2, [3, 5]);
                    const g = goals[gi]; if (g && g.pos) { const q = at(g.type === "boss" && boss ? boss.p : g.pos); ctx.translate(me.x, me.y); ctx.rotate(Math.atan2(q.y - me.y, q.x - me.x)); ctx.fillStyle = P.cyan; ctx.beginPath(); ctx.moveTo(42, 0); ctx.lineTo(33, -5); ctx.lineTo(36, 0); ctx.lineTo(33, 5); ctx.closePath(); ctx.fill(); }
                }
                ctx.restore();
            }
            function hitMark() {   // 맞은 방향: 화면 가운데 둘레의 붉은 호
                if (!hitDir || t - hitDir.t > 1.1 || t < hitDir.t || cam === 2) return; const a = hitDir.a - pl.yaw - Math.PI / 2; ctx.save(); ctx.globalAlpha = 1 - (t - hitDir.t) / 1.1; ctx.strokeStyle = "#ff4a4a"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(VW / 2, cam === 1 ? 137 : VH / 2, 58, a - 0.38, a + 0.38); ctx.stroke(); ctx.restore();
            }
            function present(F) {   // 한 장 그리기 (X 를 누르는 동안 뒤 보기)
                const c0 = cam; lookBack = !!keys.x && !menu && mode === "air" && cam !== 2; if (lookBack) cam = 0;
                try { const VP = render(F); if (!menu) hud(VP, F); } finally { if (lookBack) { camPos = null; cam = c0; } lookBack = false; }
            }

            const CY = () => (HQ ? 68 : 0);
            function cockpit() {
                if (HQ) return cockpitPanels();
                ctx.fillStyle = HQ ? "#14161c" : "#1c2830";
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(70, 0); ctx.lineTo(18, 70); ctx.lineTo(10, 150 + CY() * 1.15); ctx.lineTo(0, 150 + CY() * 1.15); ctx.fill();
                ctx.beginPath(); ctx.moveTo(VW, 0); ctx.lineTo(VW - 70, 0); ctx.lineTo(VW - 18, 70); ctx.lineTo(VW - 10, 150 + CY() * 1.15); ctx.lineTo(VW, 150 + CY() * 1.15); ctx.fill();
                ctx.fillRect(0, 0, VW, 6); ctx.fillRect(VW / 2 - 2, 0, 4, 18);
                if (HQ) { const g = ctx.createLinearGradient(0, 214, 0, VH); g.addColorStop(0, "#3a3f4c"); g.addColorStop(0.05, "#20232c"); g.addColorStop(1, "#0c0d12"); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 226); ctx.quadraticCurveTo(VW / 2, 206, VW, 226); ctx.lineTo(VW, VH); ctx.lineTo(0, VH); ctx.fill(); ctx.fillStyle = "#07090d"; ctx.fillRect(OX - 2, 224, 388, 58); ctx.strokeStyle = "#454b5a"; ctx.strokeRect(OX - 2, 224, 388, 58); }
                else { ctx.fillStyle = "#24353d"; ctx.fillRect(0, 150, VW, VH - 150); ctx.fillStyle = "#33464f"; ctx.fillRect(0, 150, VW, 2); }
                ctx.save(); ctx.translate(OX, CY());
                gauge(92, 178, 16, (pl.speed - 60) / 240, "속도", Math.round(pl.speed) + "");
                if (mode === "air") {
                    gauge(232, 178, 16, pl.p[1] / 650, "고도", Math.round(pl.p[1] - ground(pl.p[0], pl.p[2])) + "");
                    const ax = 162, ay = 178, ar = 18; ctx.save(); ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.283); ctx.clip(); ctx.translate(ax, ay); ctx.rotate(-pl.roll); const off = pl.pitch * 30;
                    ctx.fillStyle = "#6fb6e8"; ctx.fillRect(-30, -40 + off, 60, 40); ctx.fillStyle = "#9a6a48"; ctx.fillRect(-30, off, 60, 40); ctx.fillStyle = "#fff"; ctx.fillRect(-30, off, 60, 1); ctx.restore();
                    ctx.strokeStyle = "#5d7480"; ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.283); ctx.stroke(); ctx.fillStyle = P.yellow; ctx.fillRect(ax - 9, ay, 6, 1); ctx.fillRect(ax + 3, ay, 6, 1);
                } else if (mode === "tunnel") { txt("터널", 162, 168, P.cyan, 11, "center", true); bar(122, 186, 80, 6, tn.s / TN.L, P.cyan); }
                bar(10, 166, 50, 6, shield / 100, shield < 30 ? P.red : P.mint, "실드"); bar(10, 186, 50, 5, boost, P.cyan, "연료");
                txt(weaponTxt(), 290, 200, WEAPONS[wi].col, 8, "center");
                ctx.restore();
            }
            const weaponTxt = () => `${wi + 1}.${WEAPONS[wi].name} ${ammo[wi] === Infinity ? "∞" : ammo[wi]}`;
            function radar(cx, cy, R) {
                const RANGE = game === "race" ? 900 : 2500, cs = Math.cos(pl.yaw), sn = Math.sin(pl.yaw);
                const pt = (x, z, cl) => { const dx = x - pl.p[0], dz = z - pl.p[2]; const k = R / RANGE; let px = (dx * cs + dz * sn) * k, py = (dz * cs - dx * sn) * k; const l = Math.hypot(px, py); if (l > R - 2) { if (!cl) return null; px *= (R - 2) / l; py *= (R - 2) / l; } return [cx + px, cy + py]; };
                ctx.fillStyle = "#0d1a1fcc"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.fill(); ctx.strokeStyle = "#4f8a7a"; ctx.lineWidth = 1; ctx.stroke();
                ctx.beginPath(); ctx.arc(cx, cy, R / 2, 0, 6.283); ctx.stroke();
                const dot = (q, col, s2) => { if (q) { ctx.fillStyle = col; ctx.fillRect(Math.round(q[0] - s2 / 2), Math.round(q[1] - s2 / 2), s2, s2); } };
                for (const b of PADS) if (b.kind === "base" && b.alive) dot(pt(b.x, b.z, !b.extra), P.orange, 3);
                for (const it of items) dot(pt(it.p[0], it.p[2], false), P.mint, 2);
                for (const e of enemies) dot(pt(e.p[0], e.p[2], true), Math.floor(t * 5) % 2 ? P.red : "#ffb3c0", 3);
                if (game === "race" && race.rivals) for (const r of race.rivals) dot(pt(r.p[0], r.p[2], false), r.q.col, 3);
                if (boss) dot(pt(boss.p[0], boss.p[2], true), P.red, 5);
                const g = goals[gi]; if (g && g.pos) dot(pt(g.pos[0], g.pos[2], true), Math.floor(t * 3) % 2 ? P.cyan : P.white, 4);
                ctx.fillStyle = P.white; ctx.fillRect(cx - 1, cy - 2, 2, 4); ctx.fillRect(cx - 2, cy, 4, 1);
            }
            function speedLines() {   // 화면 가장자리에서 흘러가는 바람 줄
                if (rush < 0.35 || cam === 2 || (mode !== "air" && mode !== "tunnel")) return;
                const n = Math.round(34 * (rush - 0.3)), cy = cam === 1 ? 75 : VH / 2; ctx.lineWidth = 1;
                for (let k = 0; k < n; k++) {
                    const a = Math.random() * 6.283, r0 = 0.55 + Math.random() * 0.35, l = (0.08 + Math.random() * 0.2) * rush, ca = Math.cos(a) * VW / 2, sa = Math.sin(a) * (cam === 1 ? 75 : VH / 2);
                    ctx.strokeStyle = `rgba(255,255,255,${(0.12 + Math.random() * 0.22) * Math.min(1, rush)})`; ctx.beginPath(); ctx.moveTo(VW / 2 + ca * r0, cy + sa * r0); ctx.lineTo(VW / 2 + ca * (r0 + l), cy + sa * (r0 + l)); ctx.stroke();
                }
            }
            // 비행 중 표시 (19차): 둥근 판 위에 큰 글씨, 한 곳에 한 가지 정보만
            const pill = (x, y, w, h, a = 0.62) => { ctx.fillStyle = `rgba(11,22,38,${a})`; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 4) : ctx.rect(x, y, w, h); ctx.fill(); };
            const meterBar = (x, y, w, h, v, col) => { ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(x, y, w, h); ctx.fillStyle = col; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h); };
            const wide = (s, z, b) => { ctx.font = `${b ? "bold " : ""}${z}px ${FONT}`; return ctx.measureText(s).width; };
            function banner(s, y, col, z = 10) { const w = wide(s, z, true) + 18; pill(VW / 2 - w / 2, y, w, z + 8, 0.7); T2(s, VW / 2, y + 4, col, z, "center", true); }
            function raceHud(VP, onScr, edge) {
                const R = race.rings[race.ri], glass = cam === 1 && HQ;
                if (mode === "air") { const q = proj(VP, R.p), dd = Math.round(V.len(V.sub(R.p, pl.p))); if (!onScr(q)) edge(q, "#ffc938", dd + "m"); else if (!glass || q.y < 170) txt(dd + "m", q.x, q.y + 26 * Math.min(1.5, 300 / Math.max(60, q.w)), "#ffc938", 8, "center", true); }
                if (mode === "done") return;
                if (race.cd <= 0) for (const [d, r] of race.rivals.map((r) => [V.len(V.sub(r.p, pl.p)), r]).sort((a, b) => a[0] - b[0]).filter((q) => q[0] > 30 && q[0] < 700).slice(0, 2)) { const q = proj(VP, V.add(r.p, [0, 7, 0])); if (onScr(q)) txt(r.q.name, q.x, q.y - 9, "#ffffff", 7, "center"); }
                // 왼쪽 위: 순위 + 바로 앞 · 뒤
                const up = race.up > 0, L = standings(), me = L.findIndex((q) => q.me), f = L[me - 1], b = L[me + 1], x0 = 8, my = race.cd > 0;
                pill(x0, 8, 78, my ? 30 : f && b ? 58 : 46); T2(String(race.place), x0 + 8, 9, up ? "#62e39a" : "#fff", 25, "left", true); T2(`위 / ${L.length}`, x0 + 12 + wide(String(race.place), 25, true), 20, "#b9c6d6", 9);
                if (!my) { const gap = (q) => `${Math.abs(Math.round(q.pg - L[me].pg))}m`; if (f) { T2("앞", x0 + 8, 40, "#b9c6d6", 7); T2(f.name.slice(0, 5), x0 + 19, 40, "#fff", 7, "left", true); T2(f.fin ? "완주" : gap(f), x0 + 72, 40, "#b9c6d6", 7, "right"); } if (b) { const y2 = f ? 52 : 40; T2("뒤", x0 + 8, y2, "#b9c6d6", 7); T2(b.name.slice(0, 5), x0 + 19, y2, "#fff", 7, "left", true); T2(gap(b), x0 + 72, y2, "#b9c6d6", 7, "right"); } }
                // 가운데 위: 시간 · 바퀴 · 링
                const lap = Math.min(LAPS, race.laps.length + 1), n = race.rings.length, rn = race.ri === 0 && race.passed ? n : race.ri, cur = my ? 0 : t - race.t0, mt = medalT(rc), k = mt.findIndex((q) => cur < q);
                pill(VW / 2 - 62, 8, 124, 42); T2(fmtT(cur), VW / 2, 10, "#fff", 16, "center", true); T2(`${lap} / ${LAPS} 바퀴`, VW / 2 - 55, 31, "#fff", 8, "left", true); T2(`링 ${rn} / ${n}`, VW / 2 + 55, 31, "#b9c6d6", 8, "right"); meterBar(VW / 2 - 55, 43.5, 110, 2.5, rn / n, "#ffc938");
                if (race.passed > 0 && !glass) txt(k >= 0 ? `${MEDAL[3 - k]}메달까지 ${fmtT(mt[k] - cur)} 남음` : "메달 시간이 지났습니다", VW / 2, 54, k >= 0 ? MEDALC[3 - k] : "#ffffff", 7.5, "center");
                const tip = race.slip > 0 ? "뒤에 붙음 · 연료 충전" : race.lowNow > 0 ? "저공 비행 · 연료 충전" : race.brs.includes(race.ri) ? "다리 밑으로 지나가세요" : race.low && race.ri >= race.low[0] && race.ri <= race.low[1] ? "저공 구간 · 낮게 나세요" : "";
                if (tip && msgT <= 0 && !my) banner(tip, 68, race.slip > 0 || race.lowNow > 0 ? "#62e39a" : "#fff", 8);
                if (my) { const s = String(Math.ceil(race.cd)); ctx.fillStyle = "rgba(11,22,38,.62)"; ctx.beginPath(); ctx.arc(VW / 2, 122, 32, 0, 6.283); ctx.fill(); ctx.strokeStyle = "#ffc938"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(VW / 2, 122, 32, -1.571, -1.571 + 6.283 * (race.cd - Math.floor(race.cd))); ctx.stroke(); T2(s, VW / 2, 97, "#fff", 40, "center", true); }
            }
            function missionHud() {
                const g = goals[gi], glass = cam === 1 && HQ;
                pill(8, 8, 74, 30); T2("점수", 14, 12, "#b9c6d6", 7); T2(score.toLocaleString(), 76, 11, "#fff", 9, "right", true); T2("격추", 14, 25, "#b9c6d6", 7); T2(String(kills), 76, 24, "#fff", 9, "right", true);
                if (mode === "tunnel") { pill(VW / 2 - 62, 8, 124, 30); T2("땅속 터널", VW / 2, 12, "#fff", 10, "center", true); meterBar(VW / 2 - 55, 29, 110, 4, tn.s / TN.L, "#ffc938"); return; }
                if (g && mode === "air") {
                    const s = GOALTXT[g.type], d = g.type === "kill" ? `${kills - g.k0} / ${g.n}대` : g.type === "base" ? `포탑 ${turrets.filter((q) => q.base === g.pad && q.hp > 0).length}개 남음` : g.pos ? `${Math.round(V.len(V.sub(g.pos, pl.p)))}m` : "", w = Math.max(124, wide(s, 11, true) + 24);
                    pill(VW / 2 - w / 2, 8, w, 42); T2(s, VW / 2, 11, "#fff", 11, "center", true); T2(d, VW / 2, 26, "#ffc938", 8.5, "center", true); const n = goals.length; for (let i = 0; i < n; i++) { ctx.fillStyle = i < gi ? "#62e39a" : i === gi ? "#ffc938" : "rgba(255,255,255,.28)"; ctx.fillRect(VW / 2 - n * 7 + i * 14 + 1, 42, 12, 3); }
                }
                if (boss) { const y = glass ? 54 : 56; pill(VW / 2 - 84, y, 168, 14); T2("보스", VW / 2 - 78, y + 3, "#ff8080", 7.5, "left", true); meterBar(VW / 2 - 56, y + 5, 134, 4.5, boss.hp / boss.max, "#ff5a5a"); }
            }
            function weaponBar() {   // 아래 가운데: 무기 칸 (좁은 화면에서는 고른 무기만)
                if (game === "race" || (cam === 1 && HQ) || mode === "done" || mode === "over") return;
                const all = VW >= 500 && cam !== 1, N2 = ["레이저", "블래스터", "로켓", "유도탄", "섬멸탄"], L = all ? [0, 1, 2, 3, 4] : [wi], w = 41, tot = L.length * (w + 2) + 40, y = cam === 1 ? 118 : VH - 35 - PB; let x = VW / 2 - tot / 2 + (all ? 6 : 0);
                for (const i of L) { const on = i === wi, no = ammo[i] <= 0; ctx.globalAlpha = no ? 0.45 : 1; if (on) { ctx.fillStyle = "#ffc938"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, 27, 4) : ctx.rect(x, y, w, 27); ctx.fill(); } else pill(x, y, w, 27); const c1 = on ? "#0b1626" : "#fff"; T2(N2[i], x + w / 2, y + 3.5, c1, 7.6, "center", true); T2(window.SKY_TOUCH ? "" : String(i + 1), x + 4, y + 15.5, on ? "#4a3a08" : "#b9c6d6", 7); T2(ammo[i] === Infinity ? "∞" : String(ammo[i]), x + w - 5, y + 14, c1, 9, "right", true); ctx.globalAlpha = 1; x += w + 2; }
                pill(x, y, 38, 27); T2("미사일", x + 19, y + 3.5, "#fff", 7.6, "center", true); rails.forEach((v, i) => meterBar(x + 5 + i * 7.4, y + 16, 5.4, 6, 1 - v / 3.5, v === 0 ? "#ffc938" : "#8a7a50"));
            }
            function flightPanel() {   // 왼쪽 아래: 속도 · 고도 · 연료 · 실드
                const rc1 = game === "race", h = rc1 ? 47 : 59, w = 104, x = 8, y = VH - h - 8 - PB, air = mode === "air", burn = keys.Shift && boost > 0.02, alt = air ? Math.round(pl.p[1] - ground(pl.p[0], pl.p[2])) : 0; if (mode === "done" || mode === "over") return; pill(x, y, w, h);
                T2("속도", x + 7, y + 4, "#b9c6d6", 6.6); T2(String(Math.round(pl.speed)), x + 7, y + 11, burn ? "#ffc938" : "#fff", 17, "left", true); T2("고도", x + 62, y + 4, "#b9c6d6", 6.6); T2(air ? String(alt) : "–", x + 62, y + 14, air && cam !== 2 && lowAlt(alt) ? "#ff8080" : "#fff", 13, "left", true);
                T2("연료", x + 7, y + 34, "#b9c6d6", 6.6); meterBar(x + 26, y + 36, 71, 4.5, boost, boost < 0.2 ? "#ff8080" : "#ffc938"); if (!rc1) { T2("실드", x + 7, y + 46, "#b9c6d6", 6.6); meterBar(x + 26, y + 48, 71, 4.5, shield / 100, shield < 30 ? (Math.floor(t * 5) % 2 ? "#ff5a5a" : "#7a2430") : "#62e39a"); }
            }
            function hud(VP, F) {
                speedLines();
                const H2 = cam === 1 ? 150 + CY() : VH, onScr = (q) => q.w > 0 && q.x > 0 && q.x < VW && q.y > 0 && q.y < H2;
                const edge = (q, col, label) => {
                    let dx = q.x - VW / 2, dy = q.y - H2 / 2; if (q.w < 0) { dx = -dx; dy = -dy; } const a = Math.atan2(dy, dx), ex = VW / 2 + Math.cos(a) * (VW / 2 - 14), ey = H2 / 2 + Math.sin(a) * (H2 / 2 - 14);
                    ctx.save(); ctx.translate(ex, ey); ctx.rotate(a); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -5); ctx.lineTo(-4, 5); ctx.fill(); ctx.restore(); if (label) txt(label, ex, ey + 6, col, 8, "center");
                };
                if (mode === "air" || mode === "done") {
                    for (const e of enemies) { const q = proj(VP, e.p), dd = V.len(V.sub(e.p, pl.p)); if (onScr(q)) { ctx.strokeStyle = P.red; ctx.strokeRect(Math.round(q.x) - 5.5, Math.round(q.y) - 5.5, 11, 11); } else if (dd < 1500) edge(q, P.red, Math.round(dd) + ""); }
                    for (const tu of turrets) { if (tu.hp <= 0 || V.len(V.sub(tu.p, pl.p)) > 1400) continue; const q = proj(VP, tu.c); if (onScr(q)) { ctx.strokeStyle = P.orange; ctx.beginPath(); ctx.moveTo(q.x, q.y - 6); ctx.lineTo(q.x + 6, q.y); ctx.lineTo(q.x, q.y + 6); ctx.lineTo(q.x - 6, q.y); ctx.closePath(); ctx.stroke(); } }
                    for (const it of items) { const q = proj(VP, it.p); if (onScr(q) && V.len(V.sub(it.p, pl.p)) < 800) { ctx.strokeStyle = P.mint; ctx.strokeRect(Math.round(q.x) - 3.5, Math.round(q.y) - 3.5, 7, 7); } }
                    // 지금 목표 (하늘색)
                    const g = goals[gi];
                    if (g && g.pos && mode === "air") {
                        const gp = g.type === "boss" && boss ? boss.p : g.pos, q = proj(VP, gp), dd = Math.round(V.len(V.sub(gp, pl.p)));
                        if (onScr(q)) { const k = Math.max(6, Math.min(22, 1800 / Math.max(1, q.w))); ctx.strokeStyle = P.cyan; [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(q.x + a * k, q.y + b * (k - 4)); ctx.lineTo(q.x + a * k, q.y + b * k); ctx.lineTo(q.x + a * (k - 4), q.y + b * k); ctx.stroke(); }); if (cam === 1 && HQ) { ctx.fillStyle = "#04140cb0"; ctx.fillRect(q.x - 14, q.y - k - 12, 28, 10); txt(dd + "m", q.x, q.y - k - 12, P.cyan, 8, "center"); } else txt(dd + "m", q.x, q.y + k + 2, P.cyan, 8, "center"); }
                        else edge(q, P.cyan, dd + "m");
                    }
                    if (game === "race") raceHud(VP, onScr, edge);
                    if (!lookBack) { if (cam === 2) topMarks(VP, F); else aimMarks(VP, F); }
                }
                if (mode === "tunnel") for (const ob of TN.obs) if (ob.type === "mine" && ob.hp > 0 && ob.p && ob.s > tn.s && ob.s - tn.s < 300) { const q = proj(VP, ob.p); if (onScr(q)) { ctx.strokeStyle = P.red; ctx.strokeRect(Math.round(q.x) - 4.5, Math.round(q.y) - 4.5, 9, 9); } }
                if (cam === 1 && mode === "air") headUp(VP);
                if (cam === 1) cockpit();
                else {
                    flightPanel();
                }
                if (game !== "race") missionHud(); weaponBar();
                hitMark();
                if (cam !== 1) { if (mode !== "tunnel") roundMap(); } else if (mode !== "tunnel" && !HQ) radar(cam === 1 ? 350 + OX : VW - 36, cam === 1 ? 182 + CY() : VH - 52, cam === 1 ? 24 : 28);
                if (mode === "air" && game !== "race" && cam !== 2 && !(HQ && cam === 1) && pl.p[1] - ground(pl.p[0], pl.p[2]) < 22 && Math.floor(t * 4) % 2) banner("고도가 낮습니다", 74, "#ff8080");
                if (mode === "air" && outT > 0) banner("작전 구역 밖 · 되돌아갑니다", 94, "#ffc938", 9);
                if (msgT > 0 && mode !== "over" && !(mode === "done" && doneT > 1)) banner(msg, boss ? 74 : 66, "#ffffff", 10);
                if (hurtT > 0) { ctx.fillStyle = `rgba(255,80,110,${hurtT})`; ctx.fillRect(0, 0, VW, VH); }
                if (flashT > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(1, flashT * 1.6)})`; ctx.fillRect(0, 0, VW, VH); }
            }

            let F0 = null;
            let slow = 0;
            function loop(now) {
                raf = requestAnimationFrame(loop);
                const raw = (now - (last || now)) / 1000, dt = Math.min(0.05, raw); last = now;
                if (menu) { t += dt; inv = 0; netWait(); F0 = frameOf(); } else if (!paused) F0 = update(dt); else if (!F0) F0 = frameOf();
                if (HQ && raw > 0 && raw < 1.5 && document.visibilityState === "visible") {   // 느린 PC: 해상도를 저절로 낮춘다 (1 → 0.8 → 0.64 → 0.5)
                    slow = raw > 0.026 ? slow + (raw > 0.07 ? 5 : 1) : Math.max(0, slow - 2); if (slow > 90 && rs > 0.5) { rs = Math.max(0.5, rs * 0.8); slow = 0; setGfx(true); }
                }
                soundStep(dt); present(F0); ui.step(dt);
            }
            const nextCourse = () => { let ci = 0; for (let k = 0; k < COURSES.length; k++) if (courseOpen(k)) { ci = k; if (!medalOf(k, raceData[k] && raceData[k].best)) break; } return ci; };   // 열린 코스 중 아직 메달이 없는 첫 코스
            // ================================================================ 화면 UI (19차): 메뉴 · 고르기 · 결과 · 멈춤은 누르기 쉬운 단추로, 비행 중에는 꼭 필요한 것만
            const ui = (() => {
                const WEB = () => window.SKY_WEB || null, TOUCH = !!window.SKY_TOUCH, esc = (s) => String(s).replace(/[&<>"]/g, (q) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[q]));
                const host = c.parentElement || api.el, root = document.createElement("div"); root.className = "sv" + (TOUCH ? " sv-t" : ""); if (getComputedStyle(host).position === "static") host.style.position = "relative";
                const css = document.createElement("style"); css.textContent = `
.sv{--y:#ffc938;--ink:#0b1626;--pn:rgba(11,22,38,.88);--ln:rgba(255,255,255,.16);--dm:#b9c6d6;--ok:#62e39a;--bad:#ff8080;position:absolute;inset:0;z-index:5;overflow:hidden;pointer-events:none;color:#fff;font-family:${FONT};line-height:1.35;word-break:keep-all;user-select:none;-webkit-user-select:none;text-align:left}
.sv *{box-sizing:border-box}.sv button{font:inherit;color:inherit;cursor:pointer;margin:0;text-align:left}.sv h1,.sv h2,.sv p{margin:0}
.sv .pg{position:absolute;inset:0;pointer-events:auto;display:flex;flex-direction:column;padding:1.6em 2.4em;gap:1em;background:rgba(8,16,28,.8);touch-action:pan-y}
.sv .bt{background:rgba(255,255,255,.09);border:1px solid var(--ln);border-radius:.45em;padding:.6em 1em;font-weight:700;min-height:2.7em}
.sv .bt small{display:block;font-weight:400;font-size:.8em;color:var(--dm)}
.sv .bt.on{outline:.2em solid #fff;outline-offset:.12em}.sv .bt.go{background:var(--y);border-color:var(--y);color:var(--ink)}.sv .bt.go small{color:#4a3a08}
.sv .bt:disabled{opacity:.42;cursor:default}.sv .bt.pk{background:#fff;color:var(--ink);border-color:#fff}
.sv .hd{display:flex;align-items:center;gap:1em;flex:none}.sv .hd h2{font-size:1.7em;font-weight:800}.sv .hd p{color:var(--dm);margin-left:auto;text-align:right}
.sv .home{background:linear-gradient(90deg,rgba(8,16,28,.92),rgba(8,16,28,.8) 16em,rgba(8,16,28,.45) 28em,rgba(8,16,28,.14) 38em,rgba(8,16,28,0) 48em);justify-content:center}
.sv .home h1{font-size:3.5em;font-weight:800;line-height:1.05;letter-spacing:-.03em;margin-bottom:.25em}
.sv .home .col{display:flex;flex-direction:column;gap:.55em;width:22em;max-width:100%}.sv .home .go{font-size:1.18em}.sv .rw{display:flex;gap:.55em}.sv .rw>*{flex:1}.sv .home .sm .bt{text-align:center;padding:.6em .3em}
.sv .pls{display:grid;grid-template-columns:repeat(10,1fr);gap:.5em;flex:none}.sv .pl{padding:0;overflow:hidden;font-size:.92em}.sv .pl svg{display:block;width:100%;height:3.4em}.sv .pl b{display:block;padding:.35em .5em 0}.sv .pl small{padding:0 .5em .4em;font-size:.82em}
.sv .cds{display:grid;gap:.8em;flex:1;min-height:0}.sv .c3{grid-template-columns:repeat(3,1fr)}.sv .c5{grid-template-columns:repeat(5,1fr);grid-auto-rows:1fr}
.sv .cd{display:flex;flex-direction:column;gap:.35em;padding:.9em 1em;overflow:hidden;min-height:0;background:var(--pn)}.sv .cd .t{font-size:1.25em;font-weight:800}.sv .cd ol{margin:.2em 0 0;padding:0;list-style:none;font-weight:400;color:#e4ebf3}.sv .cd li::before{content:"";display:inline-block;width:.5em;height:.5em;border-radius:50%;background:var(--y);margin-right:.6em;vertical-align:.1em}
.sv .cd svg{flex:1;min-height:0;width:100%}.sv .cd .sk{width:calc(100% + 2em);margin:-.9em -1em .3em}.sv .cd .ft{margin-top:auto;color:var(--dm);font-weight:400}.sv .ft b{color:var(--y)}
.sv .inf{flex:none;background:var(--pn);border-radius:.45em;padding:.6em 1em;display:flex;gap:.3em 1.6em;flex-wrap:wrap;min-height:2.6em}
.sv .br{display:grid;grid-template-columns:3.6em 1fr;align-items:center;gap:.2em .6em;font-weight:400;width:100%}.sv .br i{display:block;height:.55em;border-radius:.3em;background:rgba(255,255,255,.16);overflow:hidden}.sv .br i i{background:var(--y)}.sv .pk .br i{background:rgba(11,22,38,.18)}.sv .pk .br i i{background:#1d6fd0}.sv .pk .ft,.sv .pk small{color:#3d4d61}
.sv .mid{align-items:center;justify-content:center}.sv .bx{background:var(--pn);border-radius:.7em;padding:1.4em 1.6em;width:22em;max-width:100%;max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:.6em}.sv .bx h2{font-size:1.6em;font-weight:800}.sv .bx.w{width:44em}
.sv .st{display:flex;align-items:center;gap:1em;flex-wrap:wrap}.sv .st>b{width:6em}.sv .sg{display:flex;gap:.35em;flex-wrap:wrap}.sv .sg .bt{min-width:4.4em;text-align:center;padding:.5em .7em}
.sv input{font:inherit;font-weight:700;color:#fff;background:rgba(255,255,255,.1);border:1px solid var(--ln);border-radius:.45em;padding:.5em .8em;width:13em;min-height:2.7em;user-select:text;-webkit-user-select:text}.sv input:focus{outline:.15em solid var(--y)}
.sv .ks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.45em 2em}.sv .ks div{display:flex;align-items:center;gap:.8em}.sv kbd{font:inherit;font-weight:700;font-size:.9em;background:#fff;color:var(--ink);border-radius:.3em;padding:.12em .55em;white-space:nowrap}.sv .ks span:first-child{min-width:7em;display:flex;gap:.3em}
.sv .rs{display:flex;gap:1.6em;align-items:stretch}.sv .rs>*{flex:1;min-width:0}.sv .bg{font-size:3.2em;font-weight:800;line-height:1.1}.sv .tb{display:grid;grid-template-columns:2.6em 1fr auto;gap:.18em .6em;font-variant-numeric:tabular-nums;align-content:start}.sv .me{color:var(--y);font-weight:800}.sv .dm{color:var(--dm)}.sv .ok{color:var(--ok)}.sv .er{color:var(--bad);font-weight:700;min-height:1.4em}
.sv .cod{font-size:3em;font-weight:800;letter-spacing:.22em;font-variant-numeric:tabular-nums;color:var(--y);line-height:1.15}.sv .kp{display:grid;grid-template-columns:repeat(6,1fr);gap:.4em}.sv .kp .bt{text-align:center;font-size:1.15em;padding:.4em 0}
.sv .tr{position:absolute;right:.8em;top:.8em;display:flex;gap:.5em;pointer-events:auto}.sv .tr .bt{background:rgba(11,22,38,.66);padding:.35em .8em;min-height:2.2em}.sv-t .tr .bt{min-height:3.2em;min-width:4em;text-align:center}
.sv .hn{position:absolute;left:50%;bottom:13.5%;transform:translateX(-50%);display:flex;gap:.5em 1.3em;flex-wrap:wrap;justify-content:center;background:rgba(11,22,38,.72);border-radius:.6em;padding:.6em 1.1em;width:max-content;max-width:70%}.sv .hn span{white-space:nowrap}.sv.nr .hn{bottom:24%!important}
.sv .sp{position:absolute;left:50%;bottom:1.4em;transform:translateX(-50%);display:flex;gap:.6em;align-items:center;pointer-events:auto;background:rgba(11,22,38,.8);border-radius:.6em;padding:.6em .9em}
.sv.pt .pg{padding:1em;gap:.8em;overflow-y:auto}.sv.pt .hd p{display:none}.sv.pt .mid{justify-content:safe center}
.sv.pt .home{justify-content:flex-end;padding-bottom:2em;background:linear-gradient(0deg,rgba(8,16,28,.94),rgba(8,16,28,.82) 24em,rgba(8,16,28,0) 40em)}.sv.pt .home .col{width:100%}
.sv.pt .pls{grid-template-columns:repeat(5,1fr)}.sv.pt .cds{flex:none}.sv.pt .c3{grid-template-columns:1fr}.sv.pt .c5{grid-template-columns:repeat(2,1fr)}.sv.pt .cd{flex:none}.sv.pt .cd svg{flex:none;height:7em}.sv.pt .cd .sk{height:6em}
.sv.pt .bx,.sv.pt .bx.w{width:100%;flex:none;max-height:none}.sv.pt .rs{flex-direction:column;gap:.8em}.sv.pt .rs>*{flex:none}.sv.pt .ks{grid-template-columns:1fr}.sv.pt .tr{top:11em}.sv.pt .sp{flex-wrap:wrap;justify-content:center;width:92%}
@media (max-height:480px){.sv .pg{padding:.9em 1.6em;gap:.6em}.sv .home h1{font-size:2.3em}.sv .home h1 br{display:none}.sv .home .bt{min-height:2.5em;padding:.38em .9em}.sv .home .col{gap:.4em}.sv .pl svg{height:1.9em}.sv .bx{padding:.8em 1.1em;gap:.4em}.sv .cd{padding:.55em .7em;gap:.15em}.sv .bt{min-height:2.5em}.sv .cod{font-size:2.2em}}
.sv.ph .bt{min-height:2.9em}.sv.ph .bt small{font-size:.86em}.sv.ph .pl small{font-size:.86em}
.sv.ph.pt .pg>.hd{position:sticky;top:-1em;z-index:3;margin:-1em -1em 0;padding:.7em 1em;background:#0b1626}
.sv.ph.pt .c3 .cd{display:grid;grid-template-columns:7em minmax(0,1fr);column-gap:.9em;row-gap:.2em;align-content:start;padding:.7em .8em}.sv.ph.pt .c3 .cd>svg{grid-column:1;grid-row:1/span 4;width:100%;height:100%;min-height:6.5em;margin:0;border-radius:.3em}.sv.ph.pt .c3 .cd>:not(svg){grid-column:2}
.sv.ph.pt .tr{top:.6em;right:.5em;gap:.35em}.sv.ph.pt .tr .bt{min-width:3.6em}`;
                root.appendChild(css); const box = document.createElement("div"); root.appendChild(box); host.appendChild(root);
                const size = () => { const h = host.clientHeight || 600, w = host.clientWidth || 900; const ph = !!window.SKY_TOUCH && Math.min(w, h) < 600; root.style.fontSize = (ph ? Math.max(13, Math.min(15, Math.min(w, h) / 27)) : Math.max(12, Math.min(24, h / 43, w / 66))) + "px"; root.classList.toggle("ph", ph); root.classList.toggle("nr", w / h < 1.62); root.classList.toggle("pt", w / h < 1); }; size(); const ro = new ResizeObserver(size); ro.observe(host);
                let page = PAGE.at > Date.now() - 2500 ? PAGE.n : "home", sub = "", netMenu = false, sig = "", cur = "", sel = 0, moved = false, acts = [], onSel = null, planet = MISSIONS[Math.min(unlock, MISSIONS.length - 1)].p, hint = 14, cps = {}, codeMsg = "";
                const B = (html, fn, cls = "", dis = false) => { acts.push(fn); return `<button type="button" tabindex="-1" data-a="${acts.length - 1}" class="bt ${cls}"${dis ? " disabled" : ""}>${html}</button>`; };
                const nav = (p) => { page = p; sub = ""; sig = ""; sel = 0; PAGE.n = p; }, back = () => { if (sub) { sub = ""; sig = ""; sel = 0; } else nav("home"); }, open = (s) => { sub = s; sig = ""; sel = 0; };
                const head = (t, r = "") => `<div class="hd">${B("← 뒤로", back)}<h2>${t}</h2><p>${r}</p></div>`;
                const sname = (p) => THEMES[p].name.split(" ")[0], rgb = (a) => `rgb(${a.map((q) => Math.round(Math.max(0, Math.min(1, q)) * 255)).join()})`;
                const scene = (p, seed = 0) => {   // 행성 풍경: 하늘 · 해 · 산등성이 세 겹
                    const T = THEMES[p], id = `g${p}_${seed}`, mix = (a, b, k) => V.lerp(a, b, k); let q = 97 + p * 31 + seed * 17; const rn = () => (q = (q * 16807) % 2147483647) / 2147483647; rn();
                    const far = mix(hex(T.rock[0]), T.hor, 0.55), ridge = (y, h, n, col) => { let d = "M0 100"; for (let i = 0; i <= n; i++) d += `L${(i * 200 / n).toFixed(0)} ${(y - rn() * h).toFixed(0)}`; return `<path d="${d}L200 100Z" fill="${col}"/>`; }, sx = 30 + rn() * 140;
                    return `<svg class="sk" viewBox="0 0 200 100" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${rgb(T.top)}"/><stop offset=".45" stop-color="${rgb(T.mid)}"/><stop offset=".75" stop-color="${rgb(T.hor)}"/></linearGradient></defs><rect width="200" height="100" fill="url(#${id})"/><circle cx="${sx.toFixed(0)}" cy="${(30 + rn() * 18).toFixed(0)}" r="7" fill="${rgb(T.sunc)}"/>${ridge(72, 26 * T.mt, 11, rgb(far))}${ridge(82, 18 * T.mt, 9, rgb(mix(hex(T.land[1]), T.hor, 0.25)))}${ridge(94, 10, 7, T.land[T.land.length > 2 ? 2 : 0])}</svg>`;
                };
                const map = (ci) => cps[ci] || (cps[ci] = (() => { const L = coursePts(ci), xs = L.map((q) => q[0]), zs = L.map((q) => q[1]), a = Math.min(...xs), b = Math.min(...zs), w = Math.max(...xs) - a, h = Math.max(...zs) - b, m = Math.max(w, h) * 0.06; return `<svg viewBox="${a - m} ${b - m} ${w + 2 * m} ${h + 2 * m}" preserveAspectRatio="xMidYMid meet"><polygon points="${L.map((q) => q.map(Math.round).join()).join(" ")}" fill="none" stroke="${THEMES[COURSES[ci].p].strip[0]}" stroke-width="${m * 0.75}" stroke-linejoin="round"/></svg>`; })());
                const bestOf = (ci) => (raceData[ci] && raceData[ci].best) || 0, mname = (i) => `${i + 1}. ${MISSIONS[i].name}`;
                const startMission = (i) => { netLeave(); menu = false; paused = false; sub = ""; hint = 14; SND.fx("ok", { v: 0.35, j: 0, w: 0.2 }); if (game === "mission" && mi === i && mode === "air" && gi === 0) inv = 2.5; else loadMission(i, true); menu = false; msg = `${TH.name} — ${MISSIONS[i].name}`; msgT = 3; };
                const startRace = (i) => { netLeave(); menu = false; paused = false; sub = ""; hint = 14; SND.fx("ok", { v: 0.35, j: 0, w: 0.2 }); loadRace(i); };
                const goHome = (p = "home") => { netMenu = false; netLeave(); menu = true; menuSel = game === "race" ? 1 : 0; paused = false; keys = {}; nav(p); if (mode !== "air") { if (game === "race") loadRace(rc); else loadMission(Math.min(mi, MISSIONS.length - 1), true); menu = true; } };
                const nick = () => document.getElementById("nick"), nickRow = (t) => (nick() ? `<div class="st"><b>닉네임</b><input data-nick maxlength="12" placeholder="적어 주세요" value="${esc(nick().value)}"><span class="dm">${t}</span></div>` : "");
                const seg = (name, items, at, fn, dis) => `<div class="st"><b>${name}</b><div class="sg">${items.map((x, i) => B(x, () => { fn(i); sig = ""; }, i === at ? "pk" : "", dis)).join("")}</div></div>`;
                const reload = () => { const p0 = paused, m0 = menu; if (game === "race") loadRace(rc); else loadMission(Math.min(mi, MISSIONS.length - 1), m0); paused = p0; menu = m0; };
                const K = (...k) => k.map((q) => `<kbd>${q}</kbd>`).join("");
                const PG = {
                    home() {
                        const i = Math.min(unlock, MISSIONS.length - 1), md = COURSES.filter((_, k) => medalOf(k, bestOf(k)) > 0).length;
                        return `<div class="pg home"><h1>스카이<br> 벨로시티</h1><div class="col">${B(`${unlock ? "미션 이어하기" : "첫 미션 시작"}<small>${sname(MISSIONS[i].p)} 행성 · ${mname(i)}</small>`, () => startMission(i), "go")}`
                            + `<div class="rw">${B(`미션 고르기<small>${Math.min(unlock + 1, 30)} / 30 열림</small>`, () => { planet = MISSIONS[i].p; nav("mission"); })}${B(`경주<small>메달 ${md} / ${COURSES.length}</small>`, () => nav("race"))}</div>`
                            + (NET ? B("친구와 대전<small>방을 만들거나 골라 4명까지 함께 경주</small>", () => { menuSel = 2; lob = { scr: "home", code: "", err: "", busy: false }; }) : "")
                            + `<div class="rw sm">${B("기체", () => nav("ship"))}${B("설정", () => nav("set"))}${B("조작법", () => nav("help"))}${WEB() && WEB().can ? B(WEB().isFull() ? "창으로" : "전체화면", () => WEB().full()) : ""}</div></div></div>`;
                    },
                    mission() {
                        const G = { cp: "체크포인트 지나기", base: "적 기지 부수기", kill: "드론 격추", tunnel: "땅속 터널 통과", boss: "보스 격파", exit: "탈출 지점 도착" };
                        return `<div class="pg">${head("미션 고르기", "행성을 고르고 미션을 누르면 바로 시작합니다")}<div class="pls">${THEMES.map((T, p) => { const a = MISSIONS.map((m, i) => i).filter((i) => MISSIONS[i].p === p), n = a.filter(canPlay).length, d = a.filter((i) => i < unlock).length; return B(`${scene(p)}<b>${sname(p)}</b><small>${n ? `${d}/3 완료` : "잠김"}</small>`, () => { planet = p; sig = ""; }, "pl" + (p === planet ? " pk" : ""), !n); }).join("")}</div>`
                            + `<div class="cds c3">${MISSIONS.map((m, i) => [m, i]).filter(([m]) => m.p === planet).map(([m, i]) => { const ok = canPlay(i), L = []; for (const g of m.goals) { const [k, n] = g.split(/[:@]/), x = k === "kill" ? `${G.kill} ${n}대` : G[k], q = L[L.length - 1]; if (q && q.x === x) q.n++; else L.push({ x, n: 1 }); } return B(`${scene(m.p, i)}<span class="t">${mname(i)}</span><ol>${L.map((q) => `<li>${q.x}${q.n > 1 ? ` ${q.n}곳` : ""}</li>`).join("")}</ol><span class="ft">${!ok ? "앞 미션을 끝내면 열립니다" : i < unlock ? "완료 · 다시 할 수 있음" : "<b>지금 도전할 차례</b>"}</span>`, () => startMission(i), "cd", !ok); }).join("")}</div></div>`;
                    },
                    race() {
                        const inf = (ci) => { const m = medalT(ci), b = bestOf(ci); return `<b>${COURSES[ci].name}</b><span style="color:#ffd45e">금 ${fmtT(m[0])}</span><span style="color:#dfe6f0">은 ${fmtT(m[1])}</span><span style="color:#e6a36e">동 ${fmtT(m[2])}</span><span>${b ? `내 최고 ${fmtT(b)}` : "아직 기록 없음"}</span><span class="dm">3바퀴 · 상대 6대</span>`; };
                        onSel = (i) => { const d = box.querySelector(".inf"), ci = i - 1; if (d && ci >= 0 && ci < COURSES.length) d.innerHTML = inf(ci); };
                        return `<div class="pg">${head("경주", "코스를 누르면 바로 출발합니다 · 동메달부터 다음 코스가 열립니다")}<div class="cds c5">${COURSES.map((co, i) => { const ok = courseOpen(i), md = medalOf(i, bestOf(i)); return B(`${map(i)}<span class="t" style="font-size:1.05em">${co.name}</span><span class="ft" style="color:${md ? MEDALC[md] : ""}">${ok ? (md ? `${MEDAL[md]}메달 · ${fmtT(bestOf(i))}` : `${sname(co.p)} 행성`) : "잠김"}</span>`, () => startRace(i), "cd", !ok); }).join("")}</div><div class="inf">${inf(nextCourse())}</div></div>`;
                    },
                    ship() {
                        const top = (k) => Math.max(...SHIPS.map((s) => s[k])), low = (k) => Math.min(...SHIPS.map((s) => s[k])), pc = (s, k) => Math.round(45 + 55 * (s[k] - low(k)) / (top(k) - low(k))), D = ["무난하게 다루기 쉬움", "빠르지만 크게 돎", "느리지만 잘 돎"], C = ["#f4f1f8", "#8fc4ff", "#8ff0b4"];
                        return `<div class="pg">${head("기체 고르기", "미션 · 경주 · 대전에 모두 쓰입니다")}<div class="cds c3">${SHIPS.map((s, i) => { const w = 40 * s.wing; return B(`<svg viewBox="-52 -46 104 92"><path d="M0-42 5-20 7-6 ${w} 18 ${w} 25 8 20 8 29 18 38 18 42 0 38-18 42-18 38-8 29-8 20-${w} 25-${w} 18-7-6-5-20Z" fill="${C[i]}" stroke="#0b1626" stroke-width="1.5"/><path d="M0-27 3-15 0-7-3-15Z" fill="#1d6fd0"/></svg><span class="t">${s.name.split(" ")[0]}</span><small>${D[i]}</small><span class="br">${[["속도", "cruise"], ["가속", "boost"], ["선회", "yaw"], ["상승", "pitch"]].map(([n, k]) => `<span>${n}</span><i><i style="width:${pc(s, k)}%"></i></i>`).join("")}</span><span class="ft">${i === ship ? "사용 중" : "누르면 바꿉니다"}</span>`, () => { ship = i; saveOpts(); SND.fx("ok", { v: 0.3, j: 0 }); sig = ""; }, "cd" + (i === ship ? " pk" : "")); }).join("")}</div></div>`;
                    },
                    set() {
                        const fl = !menu;
                        return `<div class="pg mid"><div class="bx w"><div class="hd">${B("← 뒤로", back)}<h2>설정</h2></div>${seg("배경음", SND.VNAME, vMus, (i) => { vMus = i; SND.set(vMus, vFx); saveOpts(); })}${seg("효과음", SND.VNAME, vFx, (i) => { vFx = i; SND.set(vMus, vFx); saveOpts(); setTimeout(() => SND.fx("ok", { v: 0.35, j: 0 }), 90); })}`
                            + seg("그래픽", ["고화질", "픽셀"], HQ ? 0 : 1, (i) => { if (!HR || HQ === !i) return; gfx = !i; setGfx(gfx); saveOpts(); reload(); }, !HR || !!netRace) + seg("나무", ["많이", "적게"], TREE_K < 1 ? 1 : 0, (i) => { const k = i ? 0.35 : 1; if (k === TREE_K) return; TREE_K = k; saveOpts(); reload(); }, !!netRace)
                            + nickRow("온라인 순위와 대전에 보입니다") + `<p class="dm">${netRace ? "대전 중에는 그래픽을 바꿀 수 없습니다." : fl ? "그래픽 · 나무를 바꾸면 지금 판을 처음부터 다시 시작합니다." : "화면이 끊기면 그래픽은 픽셀, 나무는 적게로 바꿔 보세요."}</p></div></div>`;
                    },
                    help() {
                        const R = (k, t) => `<div><span>${k}</span><span>${t}</span></div>`;
                        return `<div class="pg mid"><div class="bx w"><div class="hd">${B("← 뒤로", back)}<h2>조작법</h2></div>` + (TOUCH
                            ? `<div class="ks">${R("<b>◀ ▶</b>", "좌우로 돌기")}${R("<b>오름 · 내림</b>", "높이 조절")}${R("<b>가속</b>", "누르는 동안 빠르게 (연료 소모)")}${R("<b>롤</b>", "옆으로 굴러 총알 피하기")}${R("<b>발사 · 미사일</b>", "미션에서 공격")}${R("<b>무기</b>", "무기 바꾸기")}${R("<b>기울임</b>", "휴대폰을 돌려 조종")}${R("<b>뒤</b>", "누르는 동안 뒤 보기")}</div>`
                            : `<div class="ks">${R(K("←", "→"), "좌우로 돌기")}${R(K("↓"), "올라가기")}${R(K("↑"), "내려가기")}${R(K("Shift"), "가속 (연료 소모)")}${R(K("Space"), "쏘기")}${R(K("F"), "미사일")}${R(K("1") + "~" + K("5"), "무기 고르기")}${R(K("R"), "옆으로 구르기")}${R(K("C"), "시점 바꾸기")}${R(K("X"), "뒤 보기")}${R(K("P"), "멈춤 메뉴")}${R(K("K", "J"), "배경음 · 효과음 크기")}</div><p class="dm">마우스로도 조종합니다: 화면 가운데에서 움직인 쪽으로 돌고, 왼쪽 단추로 쏘고, 오른쪽 단추로 미사일을 쏩니다.</p>`)
                            + `<p><b>경주</b> 노란 링을 차례로 지나 3바퀴를 돕니다. 낮게 날거나 상대 바로 뒤에 붙으면 연료가 찹니다.</p><p><b>미션</b> 화면 위에 나오는 목표를 차례로 끝냅니다. 하늘색 표시를 따라가세요.</p></div></div>`;
                    },
                    pause() {
                        const res = () => { paused = false; netMenu = false; sig = ""; };
                        return `<div class="pg mid" style="background:rgba(8,16,28,.6)"><div class="bx"><h2>${netRace ? "메뉴" : "잠시 멈춤"}</h2><p class="dm">${game === "race" ? COURSES[rc].name : mname(mi)}${netRace ? " · 대전은 멈추지 않습니다" : ""}</p>${B("계속하기", res, "go")}${netRace ? "" : B("처음부터 다시", () => { res(); if (game === "race") startRace(rc); else startMissionFresh(mi); })}${B("설정", () => open("set"))}${B("조작법", () => open("help"))}${B(netRace ? "방 나가기" : "처음 화면으로", () => { res(); goHome(); })}</div></div>`;
                    },
                    result() {
                        if (mode === "over") return `<div class="pg mid" style="background:rgba(8,16,28,.75)"><div class="bx"><h2 class="ok">모든 행성 해방!</h2><p>마지막 미션까지 끝냈습니다.</p><div class="tb" style="grid-template-columns:1fr auto"><span class="dm">점수</span><b>${score.toLocaleString()}</b><span class="dm">격추</span><b>${kills}대</b></div>${B("처음 화면으로", () => goHome(), "go")}${B("마지막 미션 다시", () => startMissionFresh(mi))}${B("미션 고르기", () => { planet = MISSIONS[mi].p; goHome("mission"); })}</div></div>`;
                        if (game !== "race") { const nx = mi + 1; return `<div class="pg mid" style="background:rgba(8,16,28,.5)"><div class="bx"><h2 class="ok">미션 완료!</h2><p>${mname(mi)}</p><div class="tb" style="grid-template-columns:1fr auto"><span class="dm">점수</span><b>${score.toLocaleString()}</b><span class="dm">격추</span><b>${kills}대</b><span class="dm">남은 실드</span><b>${Math.max(0, Math.round(shield))}%</b></div>${B(`다음 미션<small>${sname(MISSIONS[nx].p)} 행성 · ${mname(nx)}</small>`, () => { hint = 0; loadMission(nx, false); }, "go")}${B("이 미션 다시", () => startMissionFresh(mi))}${B("미션 고르기", () => { planet = MISSIONS[nx].p; goHome("mission"); })}</div></div>`; }
                        const m = race.medal, mt = medalT(rc), nx = rc + 1 < COURSES.length && courseOpen(rc + 1), left = netRace ? specList().length : 0;
                        return `<div class="pg mid" style="background:rgba(8,16,28,.5)"><div class="bx w"><div class="rs"><div><p class="dm">${COURSES[rc].name}</p><div class="bg">${race.place}위</div><p style="font-size:1.4em;font-weight:800">${fmtT(race.fin)}${race.nb ? ` <span class="ok">새 기록!</span>` : ""}</p><p style="color:${MEDALC[m]};font-weight:800">${m ? `${MEDAL[m]}메달` : "메달 없음"}</p><p class="dm">${m < 3 ? `${MEDAL[m + 1]}메달은 ${fmtT(mt[2 - m])} 안에 들어오면 됩니다` : "가장 높은 메달입니다"}</p><p class="dm">${race.laps.map((x, i) => `${i + 1}바퀴 ${fmtT(x)}`).join("<br>")}</p></div>`
                            + `<div class="tb">${standings().map((q, i) => `<span class="${q.me ? "me" : "dm"}">${i + 1}위</span><span class="${q.me ? "me" : ""}">${esc(q.name)}</span><span class="dm">${q.fin ? fmtT(q.fin) : "달리는 중"}</span>`).join("")}</div>${race.rank && race.rank.length && !netRace ? `<div class="tb"><b style="grid-column:1/4">온라인 순위</b>${race.rank.slice(0, 6).map((q, i) => `<span class="dm">${i + 1}</span><span>${esc(q.name)}</span><span class="dm">${fmtT(q.time)}</span>`).join("")}</div>` : ""}</div>`
                            + (race.opened ? `<p class="ok"><b>새 코스가 열렸습니다: ${COURSES[rc + 1].name}</b></p>` : "")
                            + `<div class="rw">${netRace ? B("대기실로", netBack, "go") + (left ? B(`남은 사람 보기 (${left})`, specNext) : "") + B("방 나가기", () => goHome()) : (nx ? B("다음 코스", () => startRace(rc + 1), "go") : "") + B("다시 달리기", () => startRace(rc), nx ? "" : "go") + B("코스 고르기", () => goHome("race"))}</div></div></div>`;
                    },
                    spec: () => `<div class="sp"><b>관전 중: ${esc(netRace.spec.q.name)}</b>${B("다음 기체", specNext, "go")}${B("대기실로", netBack)}</div>`,
                    fly() {
                        const h = hint > 0 && !TOUCH && cam !== 1 && !netRace ? `<div class="hn"${game === "race" ? ' style="bottom:3%"' : ""}><span>${K("←", "→")} 돌기</span><span>${K("↓")} 올라가기</span><span>${K("↑")} 내려가기</span><span>${K("Shift")} 가속</span>${game === "race" ? "" : `<span>${K("Space")} 쏘기</span><span>${K("F")} 미사일</span>`}</div>` : "";
                        return h + `<div class="tr">${B(TOUCH ? "시점" : `시점 ${K("C")}`, () => { cam = (cam + 1) % 3; camPos = null; SND.fx("nav", { v: 0.3 }); })}${B(TOUCH ? "메뉴" : `메뉴 ${K("P")}`, menuOpen)}</div>`;
                    },
                    l_home: () => `<div class="pg mid"><div class="bx w"><div class="hd">${B("← 뒤로", () => netKey("b"))}<h2>친구와 대전</h2></div>${nickRow("상대에게 보이는 이름")}<div class="rw">${B("방 만들기<small>목록에 바로 보입니다</small>", () => netKey("1"), "go")}${B("번호로 들어가기<small>받은 번호 4자리를 넣습니다</small>", () => netKey("2"))}</div><p style="margin-top:.8em" class="dm">${!lob.rooms ? "열린 방 찾는 중…" : lob.rooms.length ? "열린 방 · 누르면 들어갑니다" : "열린 방이 없습니다. 방을 만들어 보세요."}</p><div style="display:flex;flex-direction:column;gap:.4em">${(lob.rooms || []).map((r) => B(`${esc(r.names[0])} 님의 방 · ${r.count}/4<small>${r.count >= 4 ? "가득 참" : `${esc(COURSES[r.course % COURSES.length].name)}${r.racing ? " · 경주 중 (다음 판부터 참가)" : " · 대기 중"}`}</small>`, () => { if (!lob.busy) netEnter(NET.join(r.code, ship)); }, "", r.count >= 4)).join("")}</div><p class="${lob.err ? "er" : "dm"}">${lob.busy ? "연결 중…" : esc(lob.err || "남는 자리는 컴퓨터가 채워 모두 7대가 달립니다.")}</p></div></div>`,
                    l_code: () => `<div class="pg mid"><div class="bx"><div class="hd">${B("← 뒤로", () => netKey("b"))}<h2>방 번호</h2></div><div class="cod">${(lob.code + "····").slice(0, 4)}</div><div class="kp">${[1, 2, 3, 4, 5, "지움", 6, 7, 8, 9, 0].map((n) => B(String(n), () => netKey(n === "지움" ? "Backspace" : String(n)))).join("")}</div>${B("들어가기", () => netKey("Enter"), "go", lob.code.length < 4 || lob.busy)}<p class="er">${lob.busy ? "연결 중…" : esc(lob.err)}</p></div></div>`,
                    l_room() {
                        const v = room.view(), ci = v.course % COURSES.length, me = v.players.length;
                        return `<div class="pg mid"><div class="bx w"><div class="rs"><div><p class="dm">방 번호</p><div class="cod">${room.code}</div>${WEB() && WEB().share ? B(codeMsg || "초대 링크 보내기", async () => { codeMsg = (await WEB().share(room.code)) || ""; setTimeout(() => { codeMsg = ""; }, 1800); }) : ""}<p style="margin-top:.8em" class="dm">참가자</p>${[0, 1, 2, 3].map((i) => { const q = v.players[i]; return `<p class="${q ? (q.me ? "me" : "") : "dm"}">${q ? `${esc(q.name)}${q.me ? " (나)" : ""}${i === 0 ? " · 방장" : ""} · ${q.w}승${q.f && q.f.n === v.rn && v.rn ? ` · ${fmtT(q.f.t / 1000)}` : ""}` : "빈자리"}</p>`; }).join("")}</div>`
                            + `<div style="display:flex;flex-direction:column;gap:.5em"><p class="dm">코스</p><b style="font-size:1.3em">${ci + 1}. ${COURSES[ci].name}</b><div style="height:9em;display:flex">${map(ci).replace("<svg ", '<svg style="width:100%;height:100%" ')}</div>${v.host ? `<div class="rw">${B("← 이전", () => netKey("ArrowLeft"))}${B("다음 →", () => netKey("ArrowRight"))}</div>` : ""}</div></div>`
                            + `<p class="${lob.err ? "er" : "dm"}">${esc(lob.err || (v.host ? (me < 2 ? "친구가 들어오면 출발할 수 있습니다." : "모두 모였으면 출발하세요.") : "방장이 출발시키기를 기다리는 중입니다."))}</p><div class="rw">${v.host ? B("출발", () => netKey("Enter"), "go", me < 2) : ""}${B(`기체: ${SHIPS[ship].name.split(" ")[0]}`, () => { ship = (ship + 1) % SHIPS.length; saveOpts(); sig = ""; })}${B("방 나가기", () => netKey("b"))}</div></div></div>`;
                    },
                };
                const startMissionFresh = (i) => { hint = 0; loadMission(i, false); paused = false; };
                function menuOpen() { if (mode === "done" || mode === "over") return; if (netRace) netMenu = true; else paused = true; keys = {}; sig = ""; sel = 0; SND.fx("nav", { v: 0.3 }); }
                function scr() {
                    if (menu) return lob ? "l_" + lob.scr : page; if (mode === "over") return doneT > 1 ? "result" : ""; if (sub) return sub; if (paused || netMenu) return "pause";
                    if (mode === "done") return netRace && netRace.spec ? "spec" : doneT > 1 ? "result" : ""; return "fly";
                }
                const mark = () => { const L = box.querySelectorAll("[data-a]"); L.forEach((b, i) => b.classList.toggle("on", i === sel && cur !== "fly" && cur !== "spec" && !TOUCH)); if (onSel) onSel(sel); };
                function step(dt = 0) {
                    if (cur === "fly" && !(game === "race" && race.cd > 0)) hint -= dt; if (netMenu && (!netRace || mode === "done")) netMenu = false; if (!paused && !netMenu && !menu && sub) sub = "";
                    const s = scr(); let g = s;
                    if (s === "fly") g += (hint > 0) + "|" + (cam === 1) + game; else if (s === "home") g += WEB() ? WEB().isFull() : ""; else if (s === "result") g += game === "race" ? standings().map((q) => q.name + (q.fin || "")).join() + (race.rank ? race.rank.length + JSON.stringify(race.rank[0] || "") : "") : ""; else if (s === "spec") g += netRace.spec.q.name;
                    else if (s.startsWith("l_")) { g += JSON.stringify(lob) + codeMsg; if (s === "l_room") { if (!room) return; const v = room.view(); g += v.course + "|" + v.host + v.rn + v.players.map((q) => [q.name, q.w, q.me, q.f && q.f.n, q.f && q.f.t]).join(); } }
                    if (g === sig) return; const f = document.activeElement; if (s === cur && f && f.matches && f.matches("[data-nick]") && box.contains(f)) { if (s !== "l_room") return; }
                    const same = s === cur, sc = same && box.querySelector(".bx") ? box.querySelector(".bx").scrollTop : 0, sp = same && box.querySelector(".pg") ? box.querySelector(".pg").scrollTop : 0;   /* 다시 그려도 보던 위치 유지 (세로 화면은 .pg 가 스크롤된다) */ sig = g; cur = s; acts = []; onSel = null; box.innerHTML = PG[s] ? PG[s]() : "";
                    const L = [...box.querySelectorAll("[data-a]")]; if (!same) moved = false; if (!same || (s === "l_room" && !moved)) { sel = Math.max(0, L.findIndex((b) => b.classList.contains("go"))); if (s === "mission") sel = Math.max(0, L.findIndex((b) => b.classList.contains("cd") && !b.disabled && b.querySelector(".ft b"))) || L.findIndex((b) => b.classList.contains("cd") && !b.disabled); if (s === "race") sel = nextCourse() + 1; if (s === "ship") sel = ship + 1; } sel = Math.min(sel, Math.max(0, L.length - 1)); if (!same && L[sel] && L[sel].disabled && s !== "l_room") sel = Math.max(0, L.findIndex((b, i) => i > 0 && !b.disabled)); mark(); if (!same && s === "mission" && root.classList.contains("pt") && L[sel]) L[sel].scrollIntoView({ block: "nearest" }); if (sc) box.querySelector(".bx").scrollTop = sc; if (sp) box.querySelector(".pg").scrollTop = sp;
                }
                const run = (i) => { const b = box.querySelector(`[data-a="${i}"]`); if (!b || b.disabled) return; const s0 = sig; moved = true; sel = i; SND.fx("nav", { v: 0.3 }); const f = acts[i]; f(); if (sig === s0) mark(); };
                function move(k) {   // 방향키: 그쪽에서 가장 가까운 단추로
                    const L = [...box.querySelectorAll("[data-a]")], a = L[sel]; if (!a) return; const r = a.getBoundingClientRect(), hz = k === "ArrowLeft" || k === "ArrowRight", d = k === "ArrowLeft" || k === "ArrowUp" ? -1 : 1; let bi = -1, bv = 1e9;
                    L.forEach((b, i) => { if (i === sel || b.disabled) return; const q = b.getBoundingClientRect(), dx = q.left + q.width / 2 - r.left - r.width / 2, dy = q.top + q.height / 2 - r.top - r.height / 2, m = (hz ? dx : dy) * d, lap = hz ? Math.max(0, Math.max(q.top, r.top) - Math.min(q.bottom, r.bottom)) : Math.max(0, Math.max(q.left, r.left) - Math.min(q.right, r.right)); if (m < 4) return; const v = m + (lap > 0 ? 1000 : 0) + lap * 4 + Math.abs(hz ? dy : dx) * 0.2; if (v < bv) { bv = v; bi = i; } });
                    if (bi >= 0) { moved = true; sel = bi; mark(); L[bi].scrollIntoView({ block: "nearest" }); SND.fx("nav", { v: 0.2 }); }
                }
                function key(k, rep) {   // true = 메뉴가 처리함
                    const s = scr(); if (s === "fly") return false; if (s === "") return true;
                    if (s === "spec") { if (k === " " && !rep) specNext(); else if (k === "Enter") netBack(); else if (k === "b" || k === "p") goHome(); sig = ""; return true; }
                    if (k.startsWith("Arrow")) { move(k); return true; } if (rep) return true;
                    if (s === "l_code" && /^([0-9]|Backspace)$/.test(k)) { netKey(k); return true; } if (s === "l_code" && k === "Enter" && lob.code.length === 4) { netKey(k); return true; } if (s === "l_home" && (k === "1" || k === "2")) { netKey(k); return true; }
                    if (s === "home" && /^[123]$/.test(k)) { if (k === "1") startMission(Math.min(unlock, MISSIONS.length - 1)); else if (k === "2") startRace(nextCourse()); else if (NET) { menuSel = 2; lob = { scr: "home", code: "", err: "", busy: false }; } return true; }
                    if (s === "result" && netRace && k === " " && specList().length) { specNext(); return true; } if (k === "Enter" || k === " ") run(sel); else if (k === "p" && s === "pause") { paused = netMenu = false; } else if (k === "b" || k === "Backspace") { if (s.startsWith("l_")) netKey("b"); else if (s === "pause") { paused = netMenu = false; } else if (s !== "home" && s !== "result") back(); }
                    return true;
                }
                root.addEventListener("mousedown", (e) => { e.stopPropagation(); if (!e.target.closest("input")) { e.preventDefault(); const f = document.activeElement; if (f && f.matches && f.matches("[data-nick]")) f.blur(); const w = host.closest(".gm-window"); if (w) w.focus(); } });
                root.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b) run(Number(b.dataset.a)); });
                root.addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; const b = e.target.closest("[data-a]"); if (b && !b.disabled && Number(b.dataset.a) !== sel) { sel = Number(b.dataset.a); mark(); } });
                root.addEventListener("contextmenu", (e) => e.preventDefault());
                root.addEventListener("keydown", (e) => { if (e.target.matches("input")) { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") { e.target.blur(); const w = host.closest(".gm-window"); if (w) w.focus(); } } });
                root.addEventListener("input", (e) => { if (e.target.matches("[data-nick]") && nick()) { nick().value = e.target.value; nick().dispatchEvent(new Event("input")); } });
                return { step, key, scr, open, menuOpen, nav, stop() { ro.disconnect(); root.remove(); PAGE.at = Date.now(); if (!menu) PAGE.n = "home"; } };
            })();

            try { loadMission(unlock, true); menu = true; } catch (err) { return fail("세계 만들기 실패: " + String(err.message || err).slice(0, 40)); }
            raf = requestAnimationFrame(loop);

            function barrelRoll() {
                if (craft !== 0 || mode !== "air" || roll360 || rollCd > 0) return;
                roll360 = { t: 0, dir: (keys.ArrowLeft || keys.a) ? -1 : 1 }; rollCd = 1.4; SND.fx("roll", { v: 0.6 });
            }
            const onMove = (e) => { const rc = c.getBoundingClientRect(); if (!rc.width) return; mx = ((e.clientX - rc.left) / rc.width) * 2 - 1; my = ((e.clientY - rc.top) / rc.height) * 2 - 1; mouseT = t; };
            const onDown = (e) => { if (menu || paused) return; if (e.button === 0) keys[" "] = true; else if (e.button === 2) { if (craft === 0 && (e.shiftKey || e.ctrlKey)) barrelRoll(); else keys.f = true; } };
            const onUp = (e) => { if (e.button === 0) keys[" "] = false; };
            const onCtx = (e) => e.preventDefault();
            c.addEventListener("mousemove", onMove); c.addEventListener("mousedown", onDown); window.addEventListener("mouseup", onUp); c.addEventListener("contextmenu", onCtx);
            const GAMEKEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "Shift", "Enter"];
            const norm = (k) => (k.length === 1 ? k.toLowerCase() : k);
            const pick = (i) => { if (i === 0 || ammo[i] > 0) { wi = i; SND.fx("nav", { v: 0.3 }); } else { msg = `${WEAPONS[i].name} 탄약 없음`; msgT = 0.8; SND.fx("no", { v: 0.35, j: 0 }); } };
            const inst = {
                relayout,
                join(code) { if (!NET || !/^[0-9]{4}$/.test(code)) return; netLeave(); if (!menu) loadRace(rc); menu = true; menuSel = 2; keys = {}; lob = { scr: "home", code: "", err: "", busy: false }; netEnter(NET.join(code, ship)); },
                open: (i) => (i >= MISSIONS.length ? courseOpen(i - MISSIONS.length) : canPlay(i)),
                buttons: [{ label: "메뉴", key: "p", title: "P · 멈춤 메뉴" }],
                pick: { label: "미션/코스", items: [...MISSIONS.map((m, i) => `${i + 1}. ${THEMES[m.p].name.split(" ")[0]} · ${m.name}`), ...COURSES.map((co, i) => `경주 ${i + 1}. ${THEMES[co.p].name.split(" ")[0]} · ${co.name}`)], get: () => (game === "race" ? MISSIONS.length + rc : mi),
                    set: (i) => { netLeave(); menu = false; if (i >= MISSIONS.length) { const ci = i - MISSIONS.length; if (!courseOpen(ci)) { msg = `경주 ${ci + 1} 은 잠겨 있습니다 (앞 코스에서 동메달 이상을 따면 열림)`; msgT = 2.5; SND.fx("no", { v: 0.35, j: 0 }); return; } paused = false; loadRace(ci); return; } if (!canPlay(i)) { msg = `미션 ${i + 1} 은 아직 잠겨 있습니다 (앞 미션을 끝내면 열림)`; msgT = 2; SND.fx("no", { v: 0.35, j: 0 }); return; } paused = false; loadMission(i, true); } },
                key(e) {
                    const k = norm(e.key); if (GAMEKEYS.includes(e.key) && e.preventDefault) e.preventDefault();
                    if ((k === "k" || k === "j") && !e.ctrlKey) { if (!e.repeat) volKey(k); return; }
                    if (ui.key(k, !!e.repeat)) return;
                    if (k === "p" || k === "b") { ui.menuOpen(); return; } if (k === "h") { ui.menuOpen(); ui.open("help"); return; }
                    if (netRace) {   // 대전 중에는 다시 시작 · 멈춤이 없다
                        if (k === "Enter" && mode === "done" && doneT > 1) { netBack(); return; }
                        if (k === " " && mode === "done") { if (doneT > 0.8 && !e.repeat) specNext(); return; }
                        if (["t", "g", "v", "p", "n", "Enter"].includes(k)) return;
                    }
                    if (k === "t") { gfx = !HQ; if (gfx && !HR) { gfx = false; msg = "이 PC 에서는 고화질을 쓸 수 없습니다"; msgT = 2.5; return; } setGfx(gfx); saveOpts(); SND.fx("nav", { v: 0.3 }); if (game === "race") loadRace(rc); else loadMission(mi, false); msg = HQ ? "그래픽: 고화질" : "그래픽: 픽셀"; msgT = 2.5; return; }
                    
                    if (k === "c") { cam = (cam + 1) % 3; camPos = null; SND.fx("nav", { v: 0.3 }); return; }
                    if (k === "z") { for (let d = 1; d <= 5; d++) { const j = (wi + d) % 5; if (j === 0 || ammo[j] > 0) { wi = j; break; } } SND.fx("nav", { v: 0.3 }); return; }
                    if (k === "r") { barrelRoll(); return; }
                    if (k === "v") { ship = (ship + 1) % SHIPS.length; saveOpts(); SND.fx("nav", { v: 0.3 }); if (game === "race") { loadRace(rc); msg = `기체: ${SHIPS[ship].name} — 처음부터 다시`; } else msg = `기체: ${SHIPS[ship].name}`; msgT = 2.5; return; }
                    if (k === "g") { TREE_K = TREE_K < 1 ? 1 : 0.35; saveOpts(); if (game === "race") loadRace(rc); else loadMission(mi, false); msg = TREE_K < 1 ? "나무 적게 (느린 PC 용)" : "나무 많이"; msgT = 2.5; return; }
                    if (k === "n" && mode === "done" && doneT > 1 && game === "race" && rc + 1 < COURSES.length && courseOpen(rc + 1)) { loadRace(rc + 1); return; }
                    if (k >= "1" && k <= "5") { pick(Number(k) - 1); return; }
                    if (k === "Enter" && mode === "done" && doneT > 1) { if (game === "race") loadRace(rc); else loadMission(mi + 1, false); return; }
                    keys[k] = true;
                    if (!e.repeat && e.type !== "keydown") setTimeout(() => { keys[k] = false; }, 150);   // 버튼처럼 한 번만 눌린 키(자동 검사 등)
                },
                keyup(e) { keys[norm(e.key)] = false; },
                _dbg: () => ({ SND, soundStep, uiStep: ui.step, get ui() { return ui.scr(); }, uiNav: ui.nav, set doneT(v) { doneT = v; }, set paused(v) { paused = v; }, get paused() { return paused; },  get room() { return room; }, get lob() { return lob; }, get netRace() { return netRace; }, get pl() { return pl; }, get mode() { return mode; }, get menu() { return menu; }, get W() { return W; }, get HR() { return HR; }, set rs(v) { rs = v; setGfx(HQ); }, get rs() { return rs; }, get HQ() { return HQ; }, freeze() { cancelAnimationFrame(raf); raf = 0; }, step(d) { F0 = update(d); }, shot() { if (!F0) F0 = frameOf(); camPos = null; topYaw = null; present(F0); }, get keys() { return keys; }, get enemies() { return enemies; }, get camPos() { return camPos; }, get shield() { return shield; }, addDrone(p, f) { enemies.push({ p, f, cd: 9, hp: 3 }); }, setHit(a) { hitDir = { a, t }; }, draw() { present(F0); }, unmenu() { menu = false; }, setCam(v) { cam = v; }, set t(v) { t = v; }, loadMission, get race() { return race; }, get game() { return game; }, get rush() { return rush; }, loadRace, ground, inBld, medalT, courseOpen, get VW() { return VW; }, get ship() { return ship; }, get goals() { return goals; }, get gi() { return gi; }, get boss() { return boss; }, get tn() { return tn; }, get TN() { return TN; }, PADS, enterTunnel, goalDone, missionDone, rivalPos, standings, loadMission, get cam() { return cam; }, set cam(v) { cam = v; }, boomAt(p) { explode(p, ["#ffb86b", "#fff2a8", "#ff6b81"], 26, 70); }, fireAt() { keys[" "] = true; }, goBoss() { while (goals[gi] && goals[gi].type !== "boss") gi++; pl.p = V.add(goals[gi].pos, [0, 30, 330]); pl.yaw = 0; pl.pitch = 0; beginGoal(); boss.p = V.add(pl.p, [10, 14, -170]); } }),   // 시험용
                stop() {
                    netLeave(); cancelAnimationFrame(raf); raf = 0; SND.stop(); ui.stop();
                    c.removeEventListener("mousemove", onMove); c.removeEventListener("mousedown", onDown); window.removeEventListener("mouseup", onUp); c.removeEventListener("contextmenu", onCtx);
                    try { const ext = gl.getExtension("WEBGL_lose_context"); if (ext) ext.loseContext(); } catch { /* 무시 */ }
                },
            };
            return inst;
        },
    });
})();
