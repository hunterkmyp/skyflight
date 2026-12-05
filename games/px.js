// games/px.js (게임 공통 픽셀 그리기 도구: 귀여운 블록 · 둥근 상자 · 픽셀 글자 · 얼굴)
"use strict";
(function () {
    const Px = {
        // 반짝이는 블록 한 칸 (색, 테두리 진하게, 왼쪽 위 하이라이트)
        block(ctx, x, y, s, col, face) {
            ctx.fillStyle = Px.shade(col, -0.35); ctx.fillRect(x, y, s, s);
            ctx.fillStyle = col; ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
            ctx.fillStyle = Px.shade(col, 0.45); ctx.fillRect(x + 1, y + 1, s - 2, 1); ctx.fillRect(x + 1, y + 1, 1, s - 2);
            ctx.fillStyle = Px.shade(col, -0.18); ctx.fillRect(x + 2, y + s - 2, s - 3, 1); ctx.fillRect(x + s - 2, y + 2, 1, s - 3);
            if (face && s >= 8) {   // 작은 눈 두 개 (귀엽게)
                const e = Math.max(1, Math.floor(s / 8)), ey = y + Math.floor(s * 0.42), lx = x + Math.floor(s * 0.3), rx = x + Math.floor(s * 0.62);
                ctx.fillStyle = "#2a2233"; ctx.fillRect(lx, ey, e, e + 1); ctx.fillRect(rx, ey, e, e + 1);
                ctx.fillStyle = Px.shade(col, 0.6); ctx.fillRect(lx - e, ey + e + 2, e, e); ctx.fillRect(rx + e, ey + e + 2, e, e);
            }
        },
        // 모서리를 한 칸 깎은 상자
        box(ctx, x, y, w, h, fill, edge) {
            if (edge) { ctx.fillStyle = edge; ctx.fillRect(x + 1, y, w - 2, h); ctx.fillRect(x, y + 1, w, h - 2); }
            ctx.fillStyle = fill; ctx.fillRect(x + 2, y + 1, w - 4, h - 2); ctx.fillRect(x + 1, y + 2, w - 2, h - 4);
        },
        text(ctx, t, x, y, col, size = 11, align = "left", bold) {
            ctx.font = `${bold ? "bold " : ""}${size}px Galmuri11, monospace`; ctx.textAlign = align; ctx.textBaseline = "top";
            ctx.fillStyle = "#00000088"; ctx.fillText(t, x + 1, y + 1); ctx.fillStyle = col; ctx.fillText(t, x, y);
        },
        shade(hex, k) {
            const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
            const f = (c) => Math.max(0, Math.min(255, Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k))));
            return "#" + ((1 << 24) | (f(r) << 16) | (f(g) << 8) | f(b)).toString(16).slice(1);
        },
        // 점찍기 그림 (문자열 배열 + 색표) — 아이콘·캐릭터용
        sprite(ctx, rows, x, y, cols, s = 1) {
            rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = cols[r[i]]; if (c) { ctx.fillStyle = c; ctx.fillRect(x + i * s, y + j * s, s, s); } } });
        },
        rnd(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; },
    };
    window.Px = Px;
})();
