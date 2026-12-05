// games/skyflight.js (스카이 벨로시티: 고전 게임 '터미널 벨로시티' 같은 미션형 로우폴리 3D 비행 슈팅)
//   모드 2개: 미션(행성 10곳 × 미션 3개) · 경주(행성마다 코스 1개 · 3바퀴 · 최고 기록 고스트). 미션마다 목표 목록(체크포인트 · 적 기지 파괴 · 드론 처치 · 땅속 터널 · 보스)을 차례로 끝내고 탈출 지점으로 간다.
//   시간 제한 없음 · 실드(막대) · 목숨 없음(파손되면 점수 -200 후 바로 재출격) · 무기 5종(1~5) · 부순 적의 잔해에서 아이템이 나온다.
//   외부 라이브러리 없이 직접 만든 작은 WebGL 렌더러로 그린다. 384×216 으로 그린 뒤 정수 배율로 키워 픽셀 느낌을 낸다.
//   ← → 돌기 · ↓ 기수 올리기 · ↑ 기수 내리기 · Shift 애프터버너 · Space 쏘기 · 1~5 / X 무기 · C 시점(뒤에서/조종석/위에서 2D) · P 멈춤
"use strict";
(function () {
    let VW = 384; const VH = 307; let TREE_K = 1;   // VW 는 창 비율에 맞춰 start 에서 정한다 (384~560) · TREE_K 나무 양   // 논리 화면 (5:4 · 실제 1280×1024)
    const N = 320, CELL = 58, HALF = (N * CELL) / 2, LIMIT = HALF - 250, S = 2.4;   // 세계 18560×18560 · S: 가운데 지형 배치 배율
    const TUNE = { bpm: 140, tracks: [
        { wave: "square", vol: 0.12, gate: 0.6, notes: "A4:.5 A4:.5 C5:.5 A4:.5 D5:.5 A4:.5 E5:1 D5:.5 C5:.5 A4:1 G4:.5 A4:.5 C5:.5 A4:.5 D5:.5 E5:.5 G5:1 E5:.5 D5:.5 E5:2" },
        { wave: "triangle", vol: 0.3, gate: 0.5, notes: "A2:.5 A2:.5 A3:.5 A2:.5 A2:.5 A3:.5 A2:.5 A3:.5 F2:.5 F2:.5 F3:.5 F2:.5 G2:.5 G2:.5 G3:.5 G2:.5 A2:.5 A2:.5 A3:.5 A2:.5 A2:.5 A3:.5 A2:.5 A3:.5 F2:.5 F2:.5 F3:.5 F2:.5 E2:.5 E2:.5 E3:.5 E2:.5" },
        { wave: "noise", vol: 0.06, gate: 0.2, notes: "6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 6000:.5 6000:.5 6000:.5 2500:.5 2500:.5 2500:.5" },
    ] };
    const TUNNEL_TUNE = { bpm: 160, tracks: [
        { wave: "square", vol: 0.1, gate: 0.5, notes: "E4:.25 E5:.25 E4:.25 D5:.25 E4:.25 C5:.25 E4:.25 B4:.25 E4:.25 E5:.25 E4:.25 D5:.25 E4:.25 G5:.25 E4:.25 F#5:.25" },
        { wave: "triangle", vol: 0.32, gate: 0.4, notes: "E2:.5 E2:.5 E3:.5 E2:.5 C2:.5 C2:.5 D2:.5 D2:.5" },
    ] };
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
    // ---------------------------------------------------------------- 세계 만들기 (지형 · 도시 · 기지 · 터널 문 · 탈출 지점 · 나무 · 구름)
    function buildWorld(gl, seed, plan) {
        const rnd = Px.rnd(seed);
        const H = new Float32Array((N + 1) * (N + 1));
        for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = heightOf(i * CELL - HALF, j * CELL - HALF);
        const P = (i, j) => [i * CELL - HALF, Math.max(0, H[j * (N + 1) + i]), j * CELL - HALF];
        const C = { sand: hex(TH.sand), asph: TH.asph.map(hex), rock: TH.rock.map(hex), snow: hex(TH.snow), land: TH.land.map(hex), sh: hex(TH.sh), mid: hex(TH.mid2), deep: hex(TH.deep) };
        const terr = new MB(), canopy = (TH.treeN === undefined || TH.treeN >= 0.5) && TH.treeK !== "spike", TCT = TH.tree.map(hex), tmaxT = TH.treeMax || 240;
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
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
            if (b.kind === "village" || b.kind === "lift") continue;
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
        for (let k = 0; k < NT; k++) {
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
        for (let k = 0; k < tuftN; k++) {   // 풀 덤불: 낮게 날 때 땅이 빠르게 지나가는 느낌
            const x = (rnd() * 2 - 1) * HALF * 0.95, z = (rnd() * 2 - 1) * HALF * 0.95, h = heightOf(x, z);
            if (h < 3 || h > 200 || cityOf(x, z) > 0.2 || PADS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + 40)) continue;
            const c = V.mul(LC[Math.floor(rnd() * LC.length)], 0.62 + rnd() * 0.15), a = rnd() * 3.14, w = 1.6 + rnd() * 2, dx = Math.cos(a) * w, dz = Math.sin(a) * w;
            tree.tri([x - dx, h - 0.3, z - dz], [x + dx, h - 0.3, z + dz], [x + dx * 0.2, h + 1.8 + rnd() * 2.2, z + dz * 0.2], c);
        }
        // 구름
        const cloud = new MB(), cw = hex(TH.cloud[0]), cp = hex(TH.cloud[1]);
        for (let k = 0; k < 700; k++) {
            const x = (rnd() * 2 - 1) * HALF, z = (rnd() * 2 - 1) * HALF, y = 230 + rnd() * 140;
            for (let m = 0; m < 4 + rnd() * 4; m++) { const ox = (rnd() - 0.5) * 90, oz = (rnd() - 0.5) * 60, w = 25 + rnd() * 35, hh = 8 + rnd() * 12; cloud.box(x + ox - w, y + rnd() * 6, z + oz - w * 0.7, x + ox + w, y + hh, z + oz + w * 0.7, m & 1 ? cp : cw, 0, cw); }
        }
        return { H, blds, grid, alp, terr: terr.up(gl), city: city.up(gl), tree: tree.up(gl), cloud: cloud.up(gl), base: base.up(gl) };
    }
    function freeWorld(gl, W) { if (!W) return; for (const k of ["terr", "city", "tree", "cloud", "base"]) if (W[k]) gl.deleteBuffer(W[k].b); }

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
        help: "처음 화면에서 <b>모드</b>(미션 / 경주)를 고릅니다 (<b>B</b>: 처음 화면으로 · <b>H</b>: 화면 오른쪽 단축키 설명 켜기/끄기). <b>기체 3종</b> (<b>V</b>): 팔콘(균형) · 스트라이커(빠르지만 둔함) · 스왈로(느리지만 잘 돎) · <b>R</b> 배럴 롤 · <b>G</b> 나무 적게(느린 PC)<br>" +
            "<b>← →</b> 돌기 · <b>↓</b> 올라가기(기수 올리기) · <b>↑</b> 내려가기 · <b>Shift</b> 가속 · <b>Space</b> 쏘기 · <b>F</b> 날개 미사일(4발 · 재충전) · <b>1~5 / Z</b> 무기 · <b>C</b> 시점 (뒤에서 / 조종석 HUD / 위에서 2D) · <b>P</b> 멈춤<br>" +
            "<b>마우스</b>: 화면 가운데에서 떨어진 만큼 돌기·오르내리기 · 왼쪽 버튼 쏘기 · 오른쪽 버튼 미사일 (Shift+오른쪽: 배럴 롤)<br>" +
            "<b>모드</b> (위 막대): <b>미션</b> 행성 10곳 × 미션 3개 (노을 · 설원 · 밀림 · 사막 · 바다 · 단풍 · 늪 · 수정 · 밤 · 화산) / <b>경주</b> 행성마다 코스 1개 — 링을 차례로 지나 3바퀴, 활주로에서 이륙해 출발합니다. 링마다, 그리고 땅·물 가까이 낮게 날면 애프터버너가 찹니다. 다리 밑 통과 · 저공 구간이 있습니다. 부딪히면 속도만 줄어듭니다. 기록에 따라 금·은·동 메달, 동메달 이상이면 다음 코스가 열립니다. 최고 기록은 반투명 고스트로 함께 납니다.<br>" +
            "미션: 위쪽 <b>목표</b>를 차례로 끝내고 초록 피라미드 <b>탈출 지점</b>으로 (Enter: 다음 미션). 시간 제한 없음.<br>" +
            "<b>터널 문</b>으로 들어가면 땅속 관을 앞으로만 날며 장애물을 피합니다. 부순 적에서 아이템(실드 · 연료 · 탄약). 실드 0 → 점수 -200, 그 자리에서 바로 다시 출격 (목숨 없음). 위에서(2D)는 고도 자동 · ↑ ↓ 가 빠르게/느리게.",
        icon,
        start(api) {
            const asp = api.el && api.el.clientHeight > 200 ? api.el.clientWidth / api.el.clientHeight : 1.25;
            VW = Math.max(384, Math.min(560, Math.round(VH * asp / 2) * 2));   // 넓은 모니터에서는 좌우를 비우지 않고 더 넓게 본다
            const OX = (VW - 384) / 2, CW = Math.round(VW * 1024 / VH);
            const { c, ctx } = api.canvas(CW, 1024), P = api.PAL; ctx.setTransform(1024 / VH, 0, 0, 1024 / VH, 0, 0); ctx.imageSmoothingEnabled = false;   // 글씨는 3배 캔버스에 선명하게 · 3D 는 그대로 픽셀
            const gc = document.createElement("canvas"); gc.width = Math.round(VW * Math.sqrt(3)); gc.height = Math.round(VH * Math.sqrt(3));   // 3D 해상도: 화소 3배
            const gl = gc.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: false });
            const FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
            const txt = (t, x, y, col, size = 11, al = "left", b) => { size = Math.max(6, size); ctx.font = `${b ? "bold " : ""}${size}px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = "top"; ctx.fillStyle = col; ctx.fillText(t, x, y); };
            const fail = (t) => { ctx.fillStyle = P.bg; ctx.fillRect(0, 0, VW, VH); txt(t, VW / 2, VH / 2 - 6, P.ink, 11, "center"); return { stop() {}, key() {} }; };
            if (!gl) return fail("이 PC 에서는 3D(WebGL)를 쓸 수 없습니다");
            let G, sp; const M = {};
            try {
                G = prog(gl, VS, FS); sp = prog(gl, SVS, SFS);
                M.plane = planeMesh(gl); M.drone = droneMesh(gl); M.ring = ringMesh(gl, "#ffd479"); M.cube = cubeMesh(gl); M.flame = flameMesh(gl);
                M.turret = turretMesh(gl); M.barrel = barrelMesh(gl); M.bar = barMesh(gl); M.half = halfMesh(gl); M.mine = mineMesh(gl); M.boss = bossMesh(gl); M.ringW = ringMesh(gl, "#ffffff");
            } catch (err) { return fail("3D 준비 실패: " + String(err.message || err).slice(0, 40)); }
            const skyBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            const trailBuf = gl.createBuffer(), PROJ = persp(1.1, VW / VH, 1, 5200);
            const UNLOCK_KEY = "game.skyflight.unlock";
            let unlock = 0, legacy = 0; try { unlock = Math.min(MISSIONS.length - 1, Number(localStorage.getItem(UNLOCK_KEY)) || 0); } catch { /* 무시 */ }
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
            const OPT_KEY = "game.skyflight.opts"; let ship = 0, keyHelp = true;
            try { const o = JSON.parse(localStorage.getItem(OPT_KEY) || "{}") || {}; ship = [0, 1, 2].includes(o.ship) ? o.ship : 0; TREE_K = o.trees === "low" ? 0.35 : 1; keyHelp = o.keys !== false; } catch { /* 무시 */ }
            const saveOpts = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify({ ship, trees: TREE_K < 1 ? "low" : "high", keys: keyHelp })); } catch { /* 무시 */ } };
            const ON = window.SkyOnline || null;   // 인터넷 판에서만 있는 온라인 순위 (본 프로그램에는 없음)
            let menu = false, menuSel = 0;   // 처음 화면: 모드 고르기 (0 미션 · 1 경주)
            let game = "mission", rc = 0, race = null, rush = 0, raceData = {};
            try { raceData = JSON.parse(localStorage.getItem(RACE_KEY) || "{}") || {}; } catch { raceData = {}; }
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
                beginGoal(); api.clearOver(); api.music(TUNE); api.score(score);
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
                game = "race"; rc = ci; const co = COURSES[ci]; TH = THEMES[co.p];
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
                obox(deco, rw.x, rw.z, dS, 13, 150, rw.y + 0.05, rw.y + 0.35, asph);
                for (let k = -6; k <= 6; k++) obox(deco, rw.x + dS[0] * k * 22, rw.z + dS[2] * k * 22, dS, 0.6, 5, rw.y + 0.36, rw.y + 0.42, [0.95, 0.95, 0.95]);
                for (const e of [-1, 1]) { for (let k = -4; k <= 4; k++) if (k) obox(deco, rw.x + dS[0] * e * 142 + dS[2] * k * 2.6, rw.z + dS[2] * e * 142 - dS[0] * k * 2.6, dS, 0.9, 6, rw.y + 0.36, rw.y + 0.42, [0.95, 0.95, 0.95]); }
                for (let k = -7; k <= 7; k++) for (const e of [-1, 1]) obox(deco, rw.x + dS[0] * k * 20 + dS[2] * e * 14.5, rw.z + dS[2] * k * 20 - dS[0] * e * 14.5, dS, 0.5, 0.5, rw.y + 0.3, rw.y + 1.1, k % 2 ? [1, 0.85, 0.4] : [0.5, 0.9, 1], 3);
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
                pl = { p: sp, yaw: Math.atan2(dS[0], -dS[2]), pitch: 0, roll: 0, speed: 0, vy: 0, side: 0, landed: false }; race.prevP = pl.p.slice();
                camPos = null; roll360 = null; rails = [0, 0, 0, 0]; fxRings = []; score = 0; kills = 0; ammo = WEAPONS.map((w) => w.ammo0); wi = 0;
                shield = 100; inv = 0; hurtT = 0; flashT = 0.6; boost = 1; outT = 0; spawnT = 99; shotT = 0;
                msg = `${TH.name} · 경주 "${co.name}" · ${LAPS}바퀴`; msgT = 3;
                api.clearOver(); api.music(TUNE); api.score(0);
            }
            const fmtT = (x) => { if (!(x > 0)) return "--:--.--"; const m = Math.floor(x / 60), s2 = x - m * 60; return `${m}:${s2 < 10 ? "0" : ""}${s2.toFixed(2)}`; };
            function raceStep(dt) {   // 링 통과 · 바퀴 · 고스트 기록
                const R = race.rings[race.ri], a = V.dot(V.sub(race.prevP, R.p), R.n), b = V.dot(V.sub(pl.p, R.p), R.n);
                if ((a < 0 && b >= 0 && V.len(V.sub(pl.p, R.p)) < 34) || V.len(V.sub(pl.p, R.p)) < 22) {
                    race.passed++; boost = Math.min(1, boost + 0.22); explode(R.p, ["#ffd479", "#fff2a8", "#7fe3f0"], 10, 40); api.sfx("coin");
                    if (race.ri === 0 && race.passed > 1) {
                        const lt = t - race.lapT0; race.laps.push(lt); race.lapT0 = t;
                        if (race.laps.length >= LAPS) { raceFinish(); return; }
                        msg = `${race.laps.length}바퀴 ${fmtT(lt)}` + (race.laps.length === LAPS - 1 ? " · 마지막 바퀴!" : ""); msgT = 2; api.sfx("win");
                    }
                    race.ri = (race.ri + 1) % race.rings.length;
                }
                race.prevP = pl.p.slice();
                if (pl.p[1] - ground(pl.p[0], pl.p[2]) < 16 && race.toT <= 0) { boost = Math.min(1, boost + dt * 0.1); race.lowT += dt; race.lowNow = 0.3; } else if (race.lowNow > 0) race.lowNow -= dt;   // 저공 비행: 애프터버너가 찬다
                race.recT -= dt; if (race.recT <= 0) { race.recT += 0.1; race.rec.push(Math.round(pl.p[0]), Math.round(pl.p[1] * 10) / 10, Math.round(pl.p[2]), Math.round(pl.yaw * 100), Math.round(pl.pitch * 100), Math.round(pl.roll * 100)); }
            }
            function raceFinish() {
                const tot = t - race.t0; race.fin = tot; mode = "done"; doneT = 0; api.musicStop(); api.sfx("win");
                const bl = Math.min(...race.laps), old = raceData[rc] || {};
                race.nb = !old.best || tot < old.best; race.medal = medalOf(rc, tot);
                const wasOpen = rc + 1 < COURSES.length && courseOpen(rc + 1);
                const nd = { best: race.nb ? tot : old.best, lap: old.lap ? Math.min(old.lap, bl) : bl, g: race.nb ? race.rec : old.g };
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
            function beginGoal() {
                const g = goals[gi]; if (!g) return;
                if (g.type === "kill") g.k0 = kills;
                if (g.type === "boss") { const hp = 60 + MISSIONS[mi].p * 7; boss = { p: V.add(g.pos, [0, 60, -500]), f: [0, 0, 1], hp, max: hp, ang: 0, cd: 2, cd2: 5, site: g.pos }; msg = "보스 출현!"; msgT = 2; api.sfx("error"); }
            }
            function goalDone() {
                const g = goals[gi]; g.done = true; gi++; score += 300; api.sfx("win");
                const n = goals[gi]; msg = n ? `목표 완료! 다음: ${GOALTXT[n.type]}` : "목표 완료!"; msgT = 2; beginGoal();
            }
            function missionDone() {
                mode = "done"; doneT = 0; score += 500 + Math.round(shield) * 5; api.score(score); api.musicStop(); api.sfx("win");
                if (mi + 1 > unlock && mi + 1 < MISSIONS.length) { unlock = mi + 1; try { localStorage.setItem(UNLOCK_KEY, String(unlock)); } catch { /* 무시 */ } }
                if (mi === MISSIONS.length - 1) { mode = "over"; const nb = api.record(score); api.over(nb ? `모든 행성 해방! 새 기록 ${score.toLocaleString()}점` : `모든 행성 해방! ${score.toLocaleString()}점`, true); }
            }

            // ---------------- 피해 · 목숨
            function explode(p, cols, n = 18, s0 = 60) { for (let k = 0; k < n; k++) parts.push({ p: p.slice(), v: [(Math.random() - 0.5) * s0 * 2, Math.random() * s0, (Math.random() - 0.5) * s0 * 2], life: 0.5 + Math.random() * 0.6, max: 1.1, c: hex(cols[k % cols.length]), s: 1.5 + Math.random() * 2.5 }); }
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
                if (game === "race") { pl.speed *= 0.4; inv = 0.7; hurtT = 0.3; api.sfx("hit"); if (why) { msg = why + " (속도 줄어듦)"; msgT = 1.2; } return; }
                shield -= n; hurtT = 0.35; api.sfx("hit"); if (why) { msg = why; msgT = 1.2; }
                if (shield <= 0) loseLife();
            }
            function loseLife() {
                // 목숨 없음: 실드가 0 이 되면 점수 200 을 잃고 그 자리에서 실드 가득 · 3초 무적으로 다시 출격
                explode(pl.p, ["#ffb86b", "#ff6b81", "#fff2a8", "#ffffff"], 30, 80); api.sfx("boom"); score = Math.max(0, score - 200); api.score(score);
                shield = 100; inv = 3; msg = "기체 파손! 수리 후 다시 출격 (점수 -200)"; msgT = 2.2;
                if (mode === "tunnel") { tn.s = 0; tn.ox = tn.oy = tn.vx = tn.vy = 0; } else { pl.p[1] = Math.max(pl.p[1], solidTop(pl.p[0], pl.p[2]) + 90); pl.pitch = 0.2; }
            }
            function drop(p, chance) {
                if (Math.random() > chance) return;
                const r = Math.random(), kind = r < 0.32 ? "shield" : r < 0.5 ? "fuel" : r < 0.7 ? "ammo2" : r < 0.85 ? "ammo3" : r < 0.97 ? "ammo4" : "ammo5";
                items.push({ p: p.slice(), kind, t: 0 });
            }
            function take(kind) {
                const [, label] = ITEM[kind]; api.sfx("coin"); msg = label; msgT = 1;
                if (kind === "shield") shield = Math.min(100, shield + 35); else if (kind === "fuel") boost = 1;
                else { const k = Number(kind.slice(4)) - 1; ammo[k] += [0, 25, 6, 3, 1][k]; }
            }

            // ---------------- 맞힐 수 있는 것들 (드론 · 포탑 · 보스 · 기뢰)
            function targets() {
                const L = [];
                for (const e of enemies) if (e.hp > 0) L.push({ o: e, p: e.p, r: 8, kind: "drone" });
                for (const tu of turrets) if (tu.hp > 0) L.push({ o: tu, p: tu.c, r: 10, kind: "turret" });
                if (boss && boss.hp > 0) L.push({ o: boss, p: boss.p, r: 26, kind: "boss" });
                if (mode === "tunnel") for (const ob of TN.obs) if (ob.type === "mine" && ob.hp > 0 && ob.p) L.push({ o: ob, p: ob.p, r: 6, kind: "mine" });
                return L;
            }
            function hit(tg, dmg) {
                const o = tg.o; if (o.hp <= 0) return; o.hp -= dmg;
                if (o.hp > 0) { explode(tg.p, ["#ffb86b", "#fff2a8"], 4, 25); return; }
                if (tg.kind === "drone") { score += 150; kills++; explode(o.p, ["#b58cff", "#ff6b81", "#ffd479", "#fff2a8"], 22, 70); api.sfx("boom"); drop(o.p, 0.4); }
                else if (tg.kind === "turret") {
                    score += 200; explode(o.c, ["#ff6b81", "#ffb86b", "#5b3f80", "#fff2a8"], 26, 80); api.sfx("boom"); drop([o.c[0], o.c[1] + 10, o.c[2]], 0.5);
                    const bb = o.base;
                    if (bb.alive && !turrets.some((q) => q.base === bb && q.hp > 0)) {
                        bb.alive = false; score += 1000; msg = "적 기지 파괴! +1000"; msgT = 2; api.sfx("win");
                        for (let k = 0; k < 5; k++) explode([bb.x + (Math.random() - 0.5) * 200, bb.y + 10, bb.z + (Math.random() - 0.5) * 200], ["#ff6b81", "#ffb86b", "#fff2a8"], 20, 90);
                        const g = goals[gi]; if (g && g.type === "base" && g.pad === bb && mode === "air") goalDone();
                    }
                }
                else if (tg.kind === "boss") { score += 3000; for (let k = 0; k < 8; k++) explode(V.add(o.p, [(Math.random() - 0.5) * 40, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 40]), ["#ff6b81", "#ffb86b", "#fff2a8", "#b58cff"], 24, 110); api.sfx("boom"); drop(o.p, 1); drop(V.add(o.p, [20, 0, 0]), 1); boss = null; const g = goals[gi]; if (g && g.type === "boss") goalDone(); }
                else if (tg.kind === "mine") { score += 50; explode(o.p, ["#ff6b81", "#b58cff"], 12, 40); api.sfx("hit"); }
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
                mode = "tunnel"; tn = { s: 0, ox: 0, oy: 0, vx: 0, vy: 0 }; flashT = 0.5; api.music(TUNNEL_TUNE); api.sfx("jump");
                for (const ob of TN.obs) { if (ob.type === "mine") ob.hp = 1; if (ob.type === "item") ob.got = false; ob.hitT = 0; }
                enemies = []; bullets = []; msg = "터널 진입! 장애물을 피하세요"; msgT = 2;
            }
            function exitTunnel() {
                const g = goals[gi], o = g.out, d = g.outDir;
                pl.p = [o.x + d[0] * 30, o.y + 22, o.z + d[2] * 30]; pl.yaw = Math.atan2(d[0], -d[2]); pl.pitch = 0.1; pl.roll = 0; camPos = null;
                mode = "air"; flashT = 0.5; api.music(TUNE); bullets = []; goalDone();
            }

            // ---------------- 쏘기
            function fire(F) {
                const w = WEAPONS[wi]; if (ammo[wi] <= 0) { wi = 0; return; }
                if (ammo[wi] !== Infinity) ammo[wi]--;
                const base = V.add(pl.p, V.mul(F.f, 6)), sp0 = pl.speed;
                if (wi === 0) { api.sfx("shoot"); for (const s of [-1, 1]) bullets.push({ p: V.add(base, V.mul(F.r, s * 3)), v: V.mul(F.f, sp0 + 520), life: 1.3, mine: true, dmg: 1, col: w.col, size: 1.6 }); }
                else if (wi === 1) { api.sfx("shoot"); for (const s of [-1, 0, 1]) bullets.push({ p: base.slice(), v: V.mul(V.norm(V.add(F.f, V.mul(F.r, s * 0.06))), sp0 + 480), life: 1.2, mine: true, dmg: 1.5, col: w.col, size: 2 }); }
                else if (wi === 2) { api.sfx("drop"); bullets.push({ p: base.slice(), v: V.mul(F.f, sp0 + 330), life: 2.2, mine: true, dmg: 4, splash: 32, col: w.col, size: 2.6 }); }
                else if (wi === 3) {
                    api.sfx("jump"); let best = null, bd = 1e9;
                    for (const tg of targets()) { const d = V.sub(tg.p, pl.p), l = V.len(d); if (l < 1100 && V.dot(V.norm(d), F.f) > 0.55 && l < bd) { bd = l; best = tg.o; } }
                    bullets.push({ p: base.slice(), v: V.mul(F.f, sp0 + 200), life: 4, mine: true, dmg: 5, splash: 18, homing: best, col: w.col, size: 2.4 });
                }
                else if (wi === 4) {   // 섬멸탄: 둘레 900 안의 적을 한꺼번에
                    api.sfx("boom"); flashT = 0.8; msg = "섬멸탄!"; msgT = 1.2;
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
                if (mode === "done") { doneT += dt; pl.p = V.add(pl.p, [0, dt * 30, 0]); }
                if (game === "race" && race.cd > 0 && mode === "air") {   // 3 · 2 · 1 · 출발
                    const c0 = Math.ceil(race.cd); race.cd -= dt; const c1 = Math.ceil(race.cd);
                    if (c1 !== c0) api.sfx(c1 > 0 ? "click" : "win");
                    if (race.cd <= 0) { race.t0 = t; race.lapT0 = t; race.toT = 2.2; msg = "출발! — 이륙"; msgT = 1.4; }
                    rush *= 0.9; return frameOf();
                }
                let F;
                if (mode === "tunnel") {
                    pl.speed += ((B ? (craft ? 125 : 155) : (craft ? 75 : 95)) - pl.speed)   /* 터널 속도 (예전 150/260 → 95/155) */ * Math.min(1, dt * 2); tn.s += pl.speed * dt;
                    tn.vx += (((R ? 1 : 0) - (L ? 1 : 0)) * 55 - tn.vx) * Math.min(1, dt * 6); tn.vy += (((D ? 1 : 0) - (U ? 1 : 0)) * 55 - tn.vy) * Math.min(1, dt * 6);
                    tn.ox += tn.vx * dt; tn.oy += tn.vy * dt;
                    const rr = Math.hypot(tn.ox, tn.oy), lim = TR - 4;
                    if (rr > lim) { tn.ox *= lim / rr; tn.oy *= lim / rr; if (inv <= 0) { shield -= 14 * dt; hurtT = 0.1; if (msgT <= 0) { msg = "벽에 긁힙니다!"; msgT = 0.6; } if (shield <= 0) loseLife(); } }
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
                            if (e.cd <= 0 && dist < 520 && V.dot(e.f, V.norm(to)) > 0.75) { e.cd = 2.2 + Math.random(); const aim = V.norm(V.sub(V.add(pl.p, V.mul(F.f, pl.speed * 0.9)), e.p)); if (fl) aim[1] = 0; bullets.push({ p: e.p.slice(), v: V.mul(V.norm(aim), 240), life: 3.5, mine: false, dmg: 8, col: "#ff6b81", size: 2.6 }); }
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
                            if (dist < 900 && tu.cd <= 0) { tu.cd = 1.8 + Math.random() * 1.2; const aim = V.norm(V.sub(V.add(pl.p, V.mul(F.f, pl.speed * (dist / 300) * 0.8)), mz)); if (fl) aim[1] = 0; bullets.push({ p: V.add(mz, V.mul(aim, 9)), v: V.mul(V.norm(aim), 300), life: 4, mine: false, dmg: 12, col: "#ffb86b", size: 3.4 }); if (dist < 600) api.sfx("drop"); }
                        }
                        // 보스
                        if (boss) {
                            boss.ang += dt * 0.32; const tg = V.add(boss.site, [Math.cos(boss.ang) * 360, Math.sin(t * 0.7) * 40, Math.sin(boss.ang) * 360]);
                            const mv = V.sub(tg, boss.p), ml = V.len(mv); if (ml > 1) boss.p = V.add(boss.p, V.mul(mv, Math.min(1, 95 * dt / ml)));
                            if (fl) boss.p[1] += (pl.p[1] - boss.p[1]) * Math.min(1, dt * 2);
                            const to = V.sub(pl.p, boss.p), dist = V.len(to); boss.f = V.norm(V.lerp(boss.f, V.norm(to), Math.min(1, dt * 1.5)));
                            boss.cd -= dt; boss.cd2 -= dt;
                            if (dist < 1100 && boss.cd <= 0) { boss.cd = 1.1; for (const s of [-1, 0, 1]) { const b0 = basis(V.norm(to)); const aim = V.norm(V.add(V.norm(to), V.mul(b0.r, s * 0.08))); if (fl) aim[1] = 0; bullets.push({ p: V.add(boss.p, V.mul(boss.f, 14)), v: V.mul(V.norm(aim), 260), life: 4.5, mine: false, dmg: 10, col: "#ff6b81", size: 3.2 }); } api.sfx("shoot"); }
                            if (dist < 1100 && boss.cd2 <= 0) { boss.cd2 = 4.5; bullets.push({ p: V.add(boss.p, [0, 8, 0]), v: V.mul(V.norm(to), 170), life: 6, mine: false, dmg: 18, seek: true, col: "#ffe27a", size: 3.6 }); }
                            if (dist3(boss.p, pl.p) < 28) damage(25, "보스와 부딪혔습니다!");
                        }
                    }
                }
                // 날개 레일 미사일 (F · 오른쪽 클릭): 4발, 한 발마다 3.5초 뒤 다시 채워진다
                for (let k = 0; k < 4; k++) if (rails[k] > 0) rails[k] = Math.max(0, rails[k] - dt);
                if (keys.f && live && game !== "race") {
                    keys.f = false; const k = rails.findIndex((x) => x === 0);
                    if (k >= 0) { rails[k] = 3.5; const side = k % 2 ? 1 : -1, sp0 = V.add(V.add(pl.p, V.mul(F.r, side * (craft ? 3.6 : 5))), V.mul(F.u, -1)); api.sfx("jump");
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
                    else if (!roll360 && dist3(pl.p, b.p) < (b.seek ? 7 : 5)) { b.life = 0; damage(b.dmg, b.seek ? "추적 미사일에 맞았습니다!" : "총알에 맞았습니다!"); }
                    if (b.life <= 0 && b.splash) { explode(b.p, ["#ffb86b", "#fff2a8"], 10, 50); if (b.ground) impactFx(b.p); else if (mode === "air" && b.life <= 0 && b.rail && b.p[1] - ground(b.p[0], b.p[2]) < 30) impactFx([b.p[0], ground(b.p[0], b.p[2]), b.p[2]]); for (const tg of TG) if (tg.o.hp > 0 && V.len(V.sub(tg.p, b.p)) < b.splash) hit(tg, b.dmg * 0.6); }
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
                gl.bindBuffer(gl.ARRAY_BUFFER, m.b); const A = G.A;
                gl.enableVertexAttribArray(A.aP); gl.vertexAttribPointer(A.aP, 3, gl.FLOAT, false, 40, 0);
                gl.enableVertexAttribArray(A.aN); gl.vertexAttribPointer(A.aN, 3, gl.FLOAT, false, 40, 12);
                gl.enableVertexAttribArray(A.aC); gl.vertexAttribPointer(A.aC, 3, gl.FLOAT, false, 40, 24);
                gl.enableVertexAttribArray(A.aF); gl.vertexAttribPointer(A.aF, 1, gl.FLOAT, false, 40, 36);
            }
            const I4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
            function draw(m, mat = I4, tint = [1, 1, 1], emis = 0, mode2 = gl.TRIANGLES) { bindMesh(m); gl.uniformMatrix4fv(G.U.uM, false, mat); gl.uniform3fv(G.U.uTint, tint); gl.uniform1f(G.U.uEmis, emis); gl.drawArrays(mode2, 0, m.n); }
            const spin = (a) => basis([Math.sin(a), 0, -Math.cos(a)]);
            const rotIn = (a, r, u) => ({ r: V.add(V.mul(r, Math.cos(a)), V.mul(u, Math.sin(a))), u: V.add(V.mul(r, -Math.sin(a)), V.mul(u, Math.cos(a))) });

            function render(F) {
                let eye, look, up;
                const inT = mode === "tunnel";
                if (inT) {
                    if (cam === 1) { eye = V.add(pl.p, V.mul(F.u, 1.4)); look = V.add(eye, V.mul(F.f, 100)); up = F.u; }
                    else { const a = TN.at(tn.s - 24), b = TN.at(tn.s + 30); eye = V.add(a.p, V.add(V.mul(a.r, tn.ox * 0.6), V.mul(a.u, tn.oy * 0.6 + 6))); look = V.add(b.p, V.add(V.mul(b.r, tn.ox * 0.3), V.mul(b.u, tn.oy * 0.3))); up = a.u; }
                } else if (cam === 0) { const want = V.add(V.add(pl.p, V.mul(F.f, -23)), V.mul(F.u0, 6.5)); camPos = camPos ? V.lerp(camPos, want, 0.18) : want; eye = camPos; look = V.add(pl.p, V.mul(F.f, 25)); up = V.norm(V.lerp(F.u0, F.u, 0.3)); }
                else if (cam === 1) { eye = V.add(V.add(pl.p, V.mul(F.u, 1.4)), V.mul(F.f, -1)); look = V.add(eye, V.mul(F.f, 100)); up = F.u; camPos = null; }
                else { eye = V.add(pl.p, [-Math.sin(pl.yaw) * 45, 175, Math.cos(pl.yaw) * 45]); look = pl.p; up = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)]; camPos = null; }
                if (hurtT > 0) eye = V.add(eye, [(Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0]);
                if (keys.Shift && boost > 0.02 && (mode === "air" || mode === "tunnel") && cam !== 2) { const k = 0.35 * rush * rush; eye = V.add(eye, [(Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k]); }
                const fov = cam === 2 ? 1.1 : 1.1 + Math.min(1.2, rush) * (inT ? 0.14 : 0.3);
                const VIEW = lookAt(eye, look, up), VP = mmul(fov === 1.1 ? PROJ : persp(fov, VW / VH, 1, 5200), VIEW);
                const fog = inT ? V.mul(hex(TH.tube[0]), 0.5) : TH.fog;
                gl.viewport(0, 0, gc.width, gc.height); gl.clearColor(fog[0], fog[1], fog[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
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
                if (inT) {
                    draw(TN.mesh);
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
                    draw(W.terr); draw(W.city); draw(W.tree); if (cam !== 2) draw(W.cloud); draw(W.base);
                    const g = goals[gi];
                    if (game === "race" && race.deco) draw(race.deco);
                    if (game === "race") for (let k = 2; k >= 0; k--) {
                        const R = race.rings[(race.ri + k) % race.rings.length], b = basis(R.n), st = (race.ri + k) % race.rings.length === 0;
                        draw(M.ring, model(b.r, b.u, b.f, R.p, (k ? 1.15 : 1.25 + Math.sin(t * 7) * 0.05)), k === 0 ? (st ? [1.3, 1.3, 1.3] : [1.2, 1.1, 0.6]) : V.mul([0.9, 1, 1.2], k === 1 ? 0.8 : 0.5), k === 0 ? 1 : 0);
                    }
                    if (g && g.type === "cp") { const b = basis(g.normal || V.norm([g.pos[0] - pl.p[0], 0, g.pos[2] - pl.p[2]])); draw(M.ring, model(b.r, b.u, b.f, g.pos, 1.1 + Math.sin(t * 6) * 0.05), [0.6, 1.2, 1.3], 1); }
                    for (const tu of turrets) { if (tu.hp <= 0) continue; draw(M.turret, model([1, 0, 0], [0, 1, 0], [0, 0, -1], tu.p, 1), tu.hp < 4 ? [1.2, 0.8, 0.8] : [1, 1, 1]); const cp = Math.cos(tu.pitch), f = [Math.sin(tu.yaw) * cp, Math.sin(tu.pitch), -Math.cos(tu.yaw) * cp], bs = basis(f); draw(M.barrel, model(bs.r, bs.u, bs.f, [tu.p[0], tu.p[1] + 7, tu.p[2]], 1)); }
                    for (const e of enemies) { const b = basis(e.f); draw(M.drone, model(b.r, b.u, b.f, e.p, 1.6), TH.drone); }
                    if (boss) { const b = basis(boss.f); draw(M.boss, model(b.r, b.u, b.f, boss.p, 1.8), hurtT > 0 ? [1, 1, 1] : TH.drone); }
                    for (const it of items) { const b = spin(t * 3); draw(M.cube, model(b.r, b.u, b.f, V.add(it.p, [0, Math.sin(t * 3) * 2, 0]), 5), hex(ITEM[it.kind][0]), 1); }
                }
                if (!inT && W.alp) {   // 설원 행성: 기차 · 차 · 곤돌라 · 스키어
                    const A2 = W.alp, Y = ALP.via.y, span = ALP.via.x1 - ALP.via.x0 + 400, red = hex("#d23c3c"), win = hex("#ffd98a");
                    for (let k = 0; k < 6; k++) { const x = ALP.via.x0 - 200 + ((t * 32 + 760 - k * 15.5 + span) % span); if (x < ALP.via.x0 - 8 || x > ALP.via.x1 + 8) continue; draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, Y + 3.4, ALP.via.z], 14, 6, 5), k ? red : hex("#a82a2a")); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, Y + 4.4, ALP.via.z], 12.6, 1.4, 5.1), win, 1); }
                    const carC = ["#ffd479", "#7fb8ff", "#ffffff", "#ff7eb6", "#7ee0a0", "#3a3548", "#ffb86b", "#b58cff"].map(hex);
                    for (let k = 0; k < 9; k++) { const sd = (t * 22 + k * A2.L / 9) % A2.L; let i = 1; while (i < A2.cum.length - 1 && A2.cum[i] < sd) i++; const a = A2.road[i - 1], b = A2.road[i], u = (sd - A2.cum[i - 1]) / ((A2.cum[i] - A2.cum[i - 1]) || 1), q = V.lerp(a, b, u), dir = V.norm([b[0] - a[0], 0, b[2] - a[2]]), bs = basis(dir); draw(M.cube, modelS(bs.r, [0, 1, 0], bs.f, [q[0] + bs.r[0] * 2, q[1] + 1.2, q[2] + bs.r[2] * 2], 2.6, 2, 4.6), carC[k]); }
                    for (let k = 0; k < 10; k++) { const u = (t * 0.02 + k / 10) % 1, up = k % 2 === 0, q = A2.cable(up ? u : 1 - u, up ? -4 : 4); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [q[0], q[1] - 3.5, q[2]], 3.2, 3.2, 3.2), hex(k % 3 ? "#d23c3c" : "#ffd479")); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [q[0], q[1] - 1.2, q[2]], 0.3, 2.4, 0.3), hex("#2a2635")); }
                    for (let k = 0; k < 12; k++) { const sd = (t * 16 + k * A2.sL / 12) % A2.sL; let i = 1; while (i < A2.scum.length - 1 && A2.scum[i] < sd) i++; const a = A2.ski[i - 1], b = A2.ski[i], u = (sd - A2.scum[i - 1]) / ((A2.scum[i] - A2.scum[i - 1]) || 1), x = a[0] + (b[0] - a[0]) * u, z = a[2] + (b[2] - a[2]) * u, y = A2.gAt(x, z); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, y + 1.2, z], 0.9, 1.8, 0.9), carC[k % 8]); draw(M.cube, modelS([1, 0, 0], [0, 1, 0], [0, 0, -1], [x, y + 2.5, z], 0.7, 0.7, 0.7), hex("#ffd0b0")); }
                }
                for (const r of fxRings) { if (r.t < 0) continue; const k = r.t / r.max, sc = 0.15 + k * (r.max > 1 ? 1.4 : 0.8); draw(M.ringW, modelS([1, 0, 0], [0, 0, 1], [0, -1, 0], r.p, sc, sc, 0.25), V.mul(r.c, 1 - k * 0.6), 1); }
                if (!inT && cam !== 1 && mode !== "over") {   // 기체 그림자 (땅 · 지붕 위) — 높이를 가늠하게
                    const sy = solidTop(pl.p[0], pl.p[2]), ps = cam === 2 ? 1.9 : 1, rfS = [Math.cos(pl.yaw), 0, Math.sin(pl.yaw)], ffS = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)];
                    if (pl.p[1] - sy < 420) { const sc = V.lerp(TH.fog, [0.12, 0.1, 0.2], 0.75); draw(M.plane, modelS(rfS, [0, 1, 0], ffS, [pl.p[0], sy + 0.5, pl.p[2]], ps, 0.02, ps), sc, 1); if (craft) draw(M.rotor, modelS(rfS, [0, 1, 0], ffS, [pl.p[0], sy + 0.6, pl.p[2]], ps, 0.02, ps), sc, 1); }
                }
                for (const b of bullets) box(b.p, b.size, hex(b.col));
                for (const q of parts) box(q.p, q.s * Math.max(0.2, q.life / q.max), q.c);
                const arr = [];
                for (const tr of trail) for (let k = 1; k < tr.length; k++) for (const v of [tr[k - 1], tr[k]]) arr.push(v[0], v[1], v[2], 0, 1, 0, 1, 1, 1, 3);
                if (arr.length && cam !== 1 && mode !== "done") { gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW); draw({ b: trailBuf, n: arr.length / 10 }, I4, [0.95, 0.95, 1], 1, gl.LINES); }
                if (cam !== 1 && mode !== "over" && !(inv > 0 && Math.floor(t * 12) % 2)) {
                    const ps = cam === 2 && !inT ? 1.9 : 1;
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
                const G2 = "#7ee0a0", ff = [Math.sin(pl.yaw), 0, -Math.cos(pl.yaw)], rf = [Math.cos(pl.yaw), 0, Math.sin(pl.yaw)];
                ctx.save(); ctx.beginPath(); ctx.rect(70, 8, VW - 140, 140); ctx.clip(); ctx.strokeStyle = G2; ctx.fillStyle = G2; ctx.lineWidth = 1;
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
            function cockpit() {
                ctx.fillStyle = "#1c2830";
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(70, 0); ctx.lineTo(18, 70); ctx.lineTo(10, 150); ctx.lineTo(0, 150); ctx.fill();
                ctx.beginPath(); ctx.moveTo(VW, 0); ctx.lineTo(VW - 70, 0); ctx.lineTo(VW - 18, 70); ctx.lineTo(VW - 10, 150); ctx.lineTo(VW, 150); ctx.fill();
                ctx.fillRect(0, 0, VW, 6); ctx.fillRect(VW / 2 - 2, 0, 4, 18);
                ctx.fillStyle = "#24353d"; ctx.fillRect(0, 150, VW, VH - 150); ctx.fillStyle = "#33464f"; ctx.fillRect(0, 150, VW, 2);
                ctx.save(); ctx.translate(OX, 0);
                gauge(92, 178, 16, (pl.speed - 60) / 240, "속도", Math.round(pl.speed) + "");
                if (mode === "air") {
                    gauge(232, 178, 16, pl.p[1] / 650, "고도", Math.round(pl.p[1] - ground(pl.p[0], pl.p[2])) + "");
                    const ax = 162, ay = 178, ar = 18; ctx.save(); ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.283); ctx.clip(); ctx.translate(ax, ay); ctx.rotate(-pl.roll); const off = pl.pitch * 30;
                    ctx.fillStyle = "#6fb6e8"; ctx.fillRect(-30, -40 + off, 60, 40); ctx.fillStyle = "#9a6a48"; ctx.fillRect(-30, off, 60, 40); ctx.fillStyle = "#fff"; ctx.fillRect(-30, off, 60, 1); ctx.restore();
                    ctx.strokeStyle = "#5d7480"; ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 6.283); ctx.stroke(); ctx.fillStyle = P.yellow; ctx.fillRect(ax - 9, ay, 6, 1); ctx.fillRect(ax + 3, ay, 6, 1);
                } else { txt("터널", 162, 168, P.cyan, 11, "center", true); bar(122, 186, 80, 6, tn.s / TN.L, P.cyan); }
                bar(10, 166, 50, 6, shield / 100, shield < 30 ? P.red : P.mint, "실드"); bar(10, 186, 50, 5, boost, P.cyan, "연료");
                txt(weaponTxt(), 290, 200, WEAPONS[wi].col, 8, "center");
                ctx.restore();
            }
            const weaponTxt = () => `${wi + 1}.${WEAPONS[wi].name} ${ammo[wi] === Infinity ? "∞" : ammo[wi]}`;
            function radar(cx, cy, R) {
                const RANGE = 2500, cs = Math.cos(pl.yaw), sn = Math.sin(pl.yaw);
                const pt = (x, z, cl) => { const dx = x - pl.p[0], dz = z - pl.p[2]; const k = R / RANGE; let px = (dx * cs + dz * sn) * k, py = (dz * cs - dx * sn) * k; const l = Math.hypot(px, py); if (l > R - 2) { if (!cl) return null; px *= (R - 2) / l; py *= (R - 2) / l; } return [cx + px, cy + py]; };
                ctx.fillStyle = "#0d1a1fcc"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283); ctx.fill(); ctx.strokeStyle = "#4f8a7a"; ctx.lineWidth = 1; ctx.stroke();
                ctx.beginPath(); ctx.arc(cx, cy, R / 2, 0, 6.283); ctx.stroke();
                const dot = (q, col, s2) => { if (q) { ctx.fillStyle = col; ctx.fillRect(Math.round(q[0] - s2 / 2), Math.round(q[1] - s2 / 2), s2, s2); } };
                for (const b of PADS) if (b.kind === "base" && b.alive) dot(pt(b.x, b.z, !b.extra), P.orange, 3);
                for (const it of items) dot(pt(it.p[0], it.p[2], false), P.mint, 2);
                for (const e of enemies) dot(pt(e.p[0], e.p[2], true), Math.floor(t * 5) % 2 ? P.red : "#ffb3c0", 3);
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
            function raceHud(VP, onScr, edge) {
                const top = cam === 1 ? 8 : 4, R = race.rings[race.ri];
                if (mode === "air") { const q = proj(VP, R.p), dd = Math.round(V.len(V.sub(R.p, pl.p))); if (!onScr(q)) edge(q, P.yellow, dd + "m"); else txt(dd + "m", q.x, q.y + 26 * Math.min(1.5, 300 / Math.max(60, q.w)), P.yellow, 8, "center"); }
                const lap = Math.min(LAPS, race.laps.length + 1), cur = race.cd > 0 ? 0 : (mode === "done" ? race.fin : t - race.t0);
                txt(`${lap}/${LAPS}바퀴 · 링 ${race.ri === 0 && race.passed ? race.rings.length : race.ri}/${race.rings.length}`, VW / 2, top, P.cyan, 10, "center", true);
                txt(fmtT(cur), VW / 2, top + 13, P.white, 13, "center", true);
                txt(`최고 ${fmtT(race.best)} · 최고 바퀴 ${fmtT(race.bestLap)}`, VW / 2, top + 30, P.dim, 8, "center");
                const mt = medalT(rc), bm = medalOf(rc, race.best);
                if (cam !== 1) { txt(`금 ${fmtT(mt[0])}`, 8, 44, MEDALC[3], 8); txt(`은 ${fmtT(mt[1])}`, 8, 54, MEDALC[2], 8); txt(`동 ${fmtT(mt[2])}`, 8, 64, MEDALC[1], 8); txt(`내 메달: ${MEDAL[bm]}`, 8, 74, MEDALC[bm], 8); }
                else txt(`금 ${fmtT(mt[0])} · 은 ${fmtT(mt[1])} · 동 ${fmtT(mt[2])} · 내 메달: ${MEDAL[bm]}`, VW / 2, 40, MEDALC[bm || 2], 8, "center");
                if (race.lowNow > 0 && mode === "air") txt("저공 비행 — 연료 충전", VW / 2, cam === 1 ? 132 : 70, P.mint, 9, "center", true);
                if (race.low && mode === "air" && race.ri >= race.low[0] && race.ri <= race.low[1]) txt("▼ 저공 구간", VW / 2, cam === 1 ? 120 : 58, P.cyan, 9, "center", true);
                if (race.brs.includes(race.ri) && mode === "air") txt("다리 밑으로!", VW / 2, cam === 1 ? 108 : 82, P.orange, 9, "center", true);
                if (race.rank && race.rank.length && (race.cd > 0 || mode === "done")) { const x0 = 8, y0 = cam === 1 ? 52 : 90; txt("온라인 순위", x0, y0, P.cyan, 8, "left", true); race.rank.slice(0, 5).forEach((q, i) => txt(`${i + 1}. ${String(q.name).slice(0, 8)} ${fmtT(q.time)}`, x0, y0 + 10 + i * 10, P.ink, 8)); }
                race.laps.forEach((x, i) => txt(`${i + 1}바퀴 ${fmtT(x)}`, VW - 8, (cam === 1 ? 40 : 16) + i * 10, P.ink, 8, "right"));
                if (race.cd > 0) txt(String(Math.ceil(race.cd)), VW / 2, VH / 2 - 40, P.yellow, 34, "center", true);
                if (mode === "done") {
                    ctx.fillStyle = "#000000aa"; ctx.fillRect(VW / 2 - 152, 60, 304, 120);
                    txt(`"${COURSES[rc].name}" 완주!`, VW / 2, 70, P.yellow, 14, "center", true);
                    txt(`기록 ${fmtT(race.fin)}` + (race.nb ? " · 새 기록!" : ` · 최고 ${fmtT(race.best)}`), VW / 2, 94, race.nb ? P.mint : P.ink, 11, "center", true);
                    txt(race.laps.map((x, i) => `${i + 1}바퀴 ${fmtT(x)}`).join("   "), VW / 2, 114, P.ink, 9, "center");
                    txt(`메달: ${MEDAL[race.medal]}` + (race.medal < 3 ? ` · 다음 ${MEDAL[race.medal + 1]} ${fmtT(medalT(rc)[2 - race.medal])}` : "") + ` · 저공 ${race.lowT.toFixed(1)}초`, VW / 2, 130, MEDALC[race.medal], 10, "center", true);
                    if (race.opened) txt(`새 코스가 열렸습니다: "${COURSES[rc + 1].name}"`, VW / 2, 163, P.mint, 9, "center", true);
                    if (doneT > 1) txt(race.opened || (rc + 1 < COURSES.length && courseOpen(rc + 1)) ? "Enter: 다시 달리기 · N: 다음 코스" : "Enter: 다시 달리기", VW / 2, 146, Math.floor(t * 3) % 2 ? P.white : P.dim, 11, "center", true);
                }
            }
            function keyPanel() {   // 화면 오른쪽 단축키 설명 (H 로 숨김)
                if (cam === 1 && OX < 50) { if (keyHelp) txt("H: 단축키 설명 (다른 시점에서 보임)", VW - 8, 140, P.dim, 8, "right"); return; }
                const x = VW - 100, y0 = cam === 1 ? 154 : 64;
                if (!keyHelp) { txt("H: 단축키", VW - 6, y0, P.dim, 8, "right"); return; }
                const L = mode === "tunnel" ? [["← → ↑ ↓", "피하기"], ["Shift", "가속"], ["Space", "쏘기"]]
                    : [["← →", "돌기"], ["↓ / ↑", "오르기 / 내리기"], ["Shift", "가속(연료)"], ["R", "배럴 롤"]];
                if (mode !== "tunnel") { if (game === "race") L.push(["Enter", "다시 달리기"], ["N", "다음 코스"]); else L.push(["Space", "쏘기"], ["F", "미사일"], ["1~5 · Z", "무기"], ["Enter", "완료 뒤 다음"]); }
                L.push(["C", "시점"], ["V", "기체"], ["G", "나무 양"], ["P", "멈춤"], ["B", "처음 화면"], ["H", "이 설명 숨기기"]);
                ctx.fillStyle = "#0b0a1499"; ctx.fillRect(x - 4, y0 - 3, 100, L.length * 10 + 17);
                txt("단축키", x, y0, P.yellow, 8, "left", true);
                L.forEach((q, i) => { txt(q[0], x, y0 + 12 + i * 10, P.cyan, 8); txt(q[1], x + 40, y0 + 12 + i * 10, P.ink, 8); });
            }
            function hud(VP, F) {
                speedLines();
                const H2 = cam === 1 ? 150 : VH, onScr = (q) => q.w > 0 && q.x > 0 && q.x < VW && q.y > 0 && q.y < H2;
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
                        if (onScr(q)) { const k = Math.max(6, Math.min(22, 1800 / Math.max(1, q.w))); ctx.strokeStyle = P.cyan; [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(q.x + a * k, q.y + b * (k - 4)); ctx.lineTo(q.x + a * k, q.y + b * k); ctx.lineTo(q.x + a * (k - 4), q.y + b * k); ctx.stroke(); }); txt(dd + "m", q.x, q.y + k + 2, P.cyan, 8, "center"); }
                        else edge(q, P.cyan, dd + "m");
                    }
                    if (game === "race") raceHud(VP, onScr, edge);
                    const aim = proj(VP, V.add(pl.p, V.mul(F.f, 220))); if (aim.w > 0) { ctx.fillStyle = P.cyan; ctx.fillRect(aim.x - 6, aim.y, 4, 1); ctx.fillRect(aim.x + 3, aim.y, 4, 1); ctx.fillRect(aim.x, aim.y - 6, 1, 4); ctx.fillRect(aim.x, aim.y + 3, 1, 4); }
                }
                if (mode === "tunnel") for (const ob of TN.obs) if (ob.type === "mine" && ob.hp > 0 && ob.p && ob.s > tn.s && ob.s - tn.s < 300) { const q = proj(VP, ob.p); if (onScr(q)) { ctx.strokeStyle = P.red; ctx.strokeRect(Math.round(q.x) - 4.5, Math.round(q.y) - 4.5, 9, 9); } }
                if (cam === 1 && mode === "air") headUp(VP);
                if (cam === 1) cockpit();
                else {
                    bar(8, 14, 70, 6, shield / 100, shield < 30 ? P.red : P.mint, "실드"); bar(8, 30, 70, 4, boost, P.cyan, "");
                    
                    if (game !== "race") txt(weaponTxt(), 8, VH - 14, WEAPONS[wi].col, 9); if (game !== "race") txt("F 미사일 " + rails.map((x) => (x === 0 ? "■" : "□")).join(""), 8, VH - 38, P.orange, 8);
                    if (mode === "air") txt(`속도 ${Math.round(pl.speed)}  고도 ${Math.round(pl.p[1] - ground(pl.p[0], pl.p[2]))}`, 8, VH - 26, P.ink, 8);
                    const names = ["뒤에서", "조종석", "위에서 (2D)"]; txt("C: " + names[cam], VW - 8, 4, P.dim, 8, "right");
                }
                // 목표 글자
                const g = goals[gi];
                if (mode === "tunnel") { txt("땅속 터널", VW / 2, cam === 1 ? 8 : 4, P.cyan, 11, "center", true); bar(VW / 2 - 50, cam === 1 ? 22 : 18, 100, 4, tn.s / TN.L, P.cyan); }
                else if (g && mode === "air") {
                    let s2 = `목표 ${gi + 1}/${goals.length} · ${GOALTXT[g.type]}`;
                    if (g.type === "kill") s2 += ` (${kills - g.k0}/${g.n})`;
                    if (g.type === "base") s2 += ` (포탑 ${turrets.filter((q) => q.base === g.pad && q.hp > 0).length}개 남음)`;
                    txt(s2, VW / 2, cam === 1 ? 8 : 4, P.cyan, 10, "center", true);
                }
                if (boss) { bar(VW / 2 - 70, cam === 1 ? 22 : 18, 140, 6, boss.hp / boss.max, P.red); txt("보스", VW / 2 - 74, cam === 1 ? 21 : 17, P.red, 8, "right"); }
                if (mode !== "tunnel") radar(cam === 1 ? 350 + OX : VW - 36, cam === 1 ? 182 : VH - 52, cam === 1 ? 24 : 28);
                if (mode === "air" && game !== "race" && cam !== 2 && pl.p[1] - ground(pl.p[0], pl.p[2]) < 22 && Math.floor(t * 4) % 2) txt("고도가 낮습니다!", VW / 2, cam === 1 ? 120 : 46, P.red, 11, "center", true);
                if (mode === "air" && outT > 0) txt("작전 구역 밖 — 되돌아갑니다", VW / 2, cam === 1 ? 132 : 58, P.orange, 10, "center");
                if (msgT > 0 && mode !== "over") txt(msg, VW / 2, cam === 1 ? 34 : 30, P.yellow, 11, "center", true);
                if (hurtT > 0) { ctx.fillStyle = `rgba(255,80,110,${hurtT})`; ctx.fillRect(0, 0, VW, VH); }
                if (flashT > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(1, flashT * 1.6)})`; ctx.fillRect(0, 0, VW, VH); }
                if (mode === "done" && game !== "race") {
                    ctx.fillStyle = "#000000aa"; ctx.fillRect(40, 50, VW - 80, 110);
                    txt(`미션 ${mi + 1} 완료!`, VW / 2, 62, P.yellow, 14, "center", true);
                    txt(`점수 ${score.toLocaleString()} · 격추 ${kills}`, VW / 2, 86, P.ink, 10, "center");
                    txt(`다음: ${THEMES[MISSIONS[mi + 1].p].name} · 미션 ${mi + 2} "${MISSIONS[mi + 1].name}"`, VW / 2, 106, P.cyan, 10, "center");
                    if (doneT > 1) txt("Enter: 다음 미션", VW / 2, 132, Math.floor(t * 3) % 2 ? P.white : P.dim, 11, "center", true);
                }
                if (mode !== "over") keyPanel();
                if (paused) { ctx.fillStyle = "#00000088"; ctx.fillRect(0, 0, VW, VH); txt("멈춤 — P 로 계속", VW / 2, VH / 2 - 6, P.ink, 13, "center", true); }
            }

            let F0 = null;
            function loop(now) {
                raf = requestAnimationFrame(loop);
                const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
                if (menu) { t += dt; F0 = frameOf(); } else if (!paused) F0 = update(dt); else if (!F0) F0 = frameOf();
                const VP = render(F0); if (menu) menuDraw(); else hud(VP, F0);
            }
            const nextCourse = () => { let ci = 0; for (let k = 0; k < COURSES.length; k++) if (courseOpen(k)) { ci = k; if (!medalOf(k, raceData[k] && raceData[k].best)) break; } return ci; };   // 열린 코스 중 아직 메달이 없는 첫 코스
            const menuGo = (i) => { menu = false; paused = false; api.sfx("win"); if (i === 1) loadRace(nextCourse()); else { if (game !== "mission") loadMission(Math.min(mi, unlock), true); msg = `${TH.name} · 미션 ${mi + 1} "${MISSIONS[mi].name}"`; msgT = 4; inv = 2.5; } };
            function menuDraw() {
                ctx.fillStyle = "#0b0a14cc"; ctx.fillRect(0, 0, VW, VH);
                txt("스카이 벨로시티", VW / 2, 34, P.yellow, 26, "center", true); txt("모드를 고르세요", VW / 2, 70, P.ink, 11, "center");
                const nm = Object.keys(raceData).filter((k) => medalOf(Number(k), raceData[k] && raceData[k].best) > 0).length;
                const cards = [["미션", "행성 10곳 · 미션 30개", "기지 파괴 · 드론 · 터널 · 보스", `진행: ${unlock + 1} / ${MISSIONS.length} 번 미션`, P.pink], ["경주", "코스 10개 · 3바퀴 기록 경쟁", "활주로 이륙 · 링 · 다리 밑 · 저공", `메달: ${nm} / ${COURSES.length} 코스`, P.cyan]];
                cards.forEach((cd, i) => { const w = 150, x = VW / 2 + (i ? 8 : -w - 8), y = 100, on = menuSel === i;
                    ctx.fillStyle = on ? "#2a2635" : "#1d1a26"; ctx.fillRect(x, y, w, 120); ctx.strokeStyle = on ? cd[4] : "#3d3850"; ctx.lineWidth = on ? 2 : 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 119);
                    txt(`${i + 1}. ${cd[0]}`, x + w / 2, y + 12, on ? cd[4] : P.ink, 18, "center", true); txt(cd[1], x + w / 2, y + 46, P.ink, 9, "center"); txt(cd[2], x + w / 2, y + 62, P.dim, 8, "center"); txt(cd[3], x + w / 2, y + 90, P.yellow, 9, "center"); });
                txt("← → 고르기 · Enter / Space 시작 · 마우스로 눌러도 됩니다", VW / 2, 236, Math.floor(t * 2) % 2 ? P.white : P.dim, 10, "center", true);
                txt(`기체(V): ${SHIPS[ship].name} · 나무(G): ${TREE_K < 1 ? "적게" : "많이"}`, VW / 2, 256, P.dim, 9, "center");
            }
            try { loadMission(unlock, true); menu = true; } catch (err) { return fail("세계 만들기 실패: " + String(err.message || err).slice(0, 40)); }
            raf = requestAnimationFrame(loop);

            function barrelRoll() {
                if (craft !== 0 || mode !== "air" || roll360 || rollCd > 0) return;
                roll360 = { t: 0, dir: (keys.ArrowLeft || keys.a) ? -1 : 1 }; rollCd = 1.4; api.sfx("rotate");
            }
            const onMove = (e) => { const rc = c.getBoundingClientRect(); if (!rc.width) return; mx = ((e.clientX - rc.left) / rc.width) * 2 - 1; my = ((e.clientY - rc.top) / rc.height) * 2 - 1; mouseT = t; if (menu) menuSel = mx < 0 ? 0 : 1; };
            const onDown = (e) => { if (menu) { if (e.button === 0) { onMove(e); menuGo(mx < 0 ? 0 : 1); } return; } if (e.button === 0) keys[" "] = true; else if (e.button === 2) { if (craft === 0 && (e.shiftKey || e.ctrlKey)) barrelRoll(); else keys.f = true; } };
            const onUp = (e) => { if (e.button === 0) keys[" "] = false; };
            const onCtx = (e) => e.preventDefault();
            c.addEventListener("mousemove", onMove); c.addEventListener("mousedown", onDown); window.addEventListener("mouseup", onUp); c.addEventListener("contextmenu", onCtx);
            const GAMEKEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "Shift", "Enter"];
            const norm = (k) => (k.length === 1 ? k.toLowerCase() : k);
            const pick = (i) => { if (i === 0 || ammo[i] > 0) { wi = i; api.sfx("click"); } else { msg = `${WEAPONS[i].name} 탄약 없음`; msgT = 0.8; api.sfx("error"); } };
            const inst = {
                buttons: [{ label: "처음 화면", key: "b", title: "B · 모드 고르기" }, { label: "시점 바꾸기", key: "c", title: "C" }, { label: "기체 바꾸기", key: "v", title: "V · 팔콘 / 스트라이커 / 스왈로" }, { label: "무기", key: "z", title: "Z · 1~5" }, { label: "나무 적게", key: "g", title: "G · 느린 PC 용", on: () => TREE_K < 1 }, { label: "단축키 설명", key: "h", title: "H · 화면 오른쪽 설명 켜기/끄기", on: () => keyHelp }, { label: "멈춤", key: "p", title: "P", on: () => paused }],
                choice: { label: "미션/코스", items: [...MISSIONS.map((m, i) => `${i + 1}. ${THEMES[m.p].name.split(" ")[0]} · ${m.name}`), ...COURSES.map((co, i) => `경주 ${i + 1}. ${THEMES[co.p].name.split(" ")[0]} · ${co.name}`)], get: () => (game === "race" ? MISSIONS.length + rc : mi),
                    set: (i) => { menu = false; if (i >= MISSIONS.length) { const ci = i - MISSIONS.length; if (!courseOpen(ci)) { msg = `경주 ${ci + 1} 은 잠겨 있습니다 (앞 코스에서 동메달 이상을 따면 열림)`; msgT = 2.5; api.sfx("error"); return; } paused = false; loadRace(ci); return; } if (!canPlay(i)) { msg = `미션 ${i + 1} 은 아직 잠겨 있습니다 (앞 미션을 끝내면 열림)`; msgT = 2; api.sfx("error"); return; } paused = false; loadMission(i, true); } },
                choice2: { label: "모드", items: ["미션", "경주"], get: () => (game === "race" ? 1 : 0), set: (i) => { menu = false; paused = false; if (i === 1) loadRace(rc); else loadMission(Math.min(mi, unlock), true); } },
                key(e) {
                    const k = norm(e.key); if (GAMEKEYS.includes(e.key) && e.preventDefault) e.preventDefault();
                    if (menu) {
                        if (k === "ArrowLeft" || k === "a" || k === "1") { menuSel = 0; api.sfx("click"); if (k === "1") menuGo(0); }
                        else if (k === "ArrowRight" || k === "d" || k === "2") { menuSel = 1; api.sfx("click"); if (k === "2") menuGo(1); }
                        else if (k === "Enter" || k === " ") menuGo(menuSel);
                        else if (k === "v") { ship = (ship + 1) % SHIPS.length; saveOpts(); api.sfx("click"); }
                        else if (k === "g") { TREE_K = TREE_K < 1 ? 1 : 0.35; saveOpts(); loadMission(mi, true); menu = true; }
                        return;
                    }
                    if (k === "h") { keyHelp = !keyHelp; saveOpts(); api.sfx("click"); return; }
                    if (k === "b") { menu = true; menuSel = game === "race" ? 1 : 0; keys = {}; api.sfx("click"); return; }
                    if (k === "c") { cam = (cam + 1) % 3; camPos = null; api.sfx("click"); return; }
                    if (k === "p") { if (mode === "air" || mode === "tunnel") paused = !paused; return; }
                    if (k === "z") { for (let d = 1; d <= 5; d++) { const j = (wi + d) % 5; if (j === 0 || ammo[j] > 0) { wi = j; break; } } api.sfx("click"); return; }
                    if (k === "r") { barrelRoll(); return; }
                    if (k === "v") { ship = (ship + 1) % SHIPS.length; saveOpts(); api.sfx("click"); if (game === "race") { loadRace(rc); msg = `기체: ${SHIPS[ship].name} — 처음부터 다시`; } else msg = `기체: ${SHIPS[ship].name}`; msgT = 2.5; return; }
                    if (k === "g") { TREE_K = TREE_K < 1 ? 1 : 0.35; saveOpts(); if (game === "race") loadRace(rc); else loadMission(mi, false); msg = TREE_K < 1 ? "나무 적게 (느린 PC 용)" : "나무 많이"; msgT = 2.5; return; }
                    if (k === "n" && mode === "done" && doneT > 1 && game === "race" && rc + 1 < COURSES.length && courseOpen(rc + 1)) { loadRace(rc + 1); return; }
                    if (k >= "1" && k <= "5") { pick(Number(k) - 1); return; }
                    if (k === "Enter" && mode === "done" && doneT > 1) { if (game === "race") loadRace(rc); else loadMission(mi + 1, false); return; }
                    keys[k] = true;
                    if (!e.repeat && e.type !== "keydown") setTimeout(() => { keys[k] = false; }, 150);   // 버튼처럼 한 번만 눌린 키(자동 검사 등)
                },
                keyup(e) { keys[norm(e.key)] = false; },
                _dbg: () => ({ get pl() { return pl; }, get mode() { return mode; }, get menu() { return menu; }, get W() { return W; }, get race() { return race; }, get game() { return game; }, get rush() { return rush; }, loadRace, ground, inBld, medalT, courseOpen, get VW() { return VW; }, get ship() { return ship; }, get goals() { return goals; }, get gi() { return gi; }, get boss() { return boss; }, get tn() { return tn; }, get TN() { return TN; }, PADS, enterTunnel, goalDone, missionDone, loadMission, set cam(v) { cam = v; } }),   // 시험용
                stop() {
                    cancelAnimationFrame(raf); raf = 0; api.musicStop();
                    c.removeEventListener("mousemove", onMove); c.removeEventListener("mousedown", onDown); window.removeEventListener("mouseup", onUp); c.removeEventListener("contextmenu", onCtx);
                    try { const ext = gl.getExtension("WEBGL_lose_context"); if (ext) ext.loseContext(); } catch { /* 무시 */ }
                },
            };
            return inst;
        },
    });
})();
