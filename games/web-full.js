// 인터넷 판 전용: 가로 전체화면 + 휴대폰 터치 버튼 (본 프로그램에는 없음)
(function () {
    const touch = matchMedia("(pointer: coarse)").matches || /[?&]touch=1/.test(location.search);
    const root = document.documentElement;
    window.SKY_TOUCH = touch;   // 게임이 키보드 설명을 숨긴다
    const css = document.createElement("style");
    css.textContent = `
      html, body { margin: 0; overflow: hidden; overscroll-behavior: none; }
      body.wf .ps-menubar { display: none; }
      body.wf .gm-window { width: 100vw; height: 100vh; height: 100dvh; border: 0; }
      body.wf .gm-body { overflow: hidden; }
      body.wf .gm-canvas { width: min(100vw, calc(100dvh * var(--asp, 1.6))) !important; height: auto !important; aspect-ratio: var(--asp, 1.6); }
      body.wt { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; }
      #wfBtn { position: fixed; left: 25%; top: 3px; z-index: 70; background: #2a2635cc; color: #f4eefb; border: 1px solid #6a6488; border-radius: 6px; padding: 5px 10px; font-size: 13px; }
      .wt-b { position: fixed; z-index: 60; display: flex; align-items: center; justify-content: center; background: #1d1a2673; color: #fff; border: 1.5px solid #ffffff66; border-radius: 50%; font: bold 14px sans-serif; touch-action: none; }
      .wt-b.on { background: #7fe3f0aa; color: #000; }
      #wtTurn { position: fixed; inset: 0; z-index: 90; display: none; align-items: center; justify-content: center; background: #14121bf2; color: #f4eefb; font-size: 20px; text-align: center; }
      @media (orientation: portrait) { body.wt #wtTurn { display: flex; } }`;
    document.head.appendChild(css);
    const inst = () => window.GameHub && GameHub._state().inst;
    const dbg = () => { const i = inst(); return i && i._dbg ? i._dbg() : null; };
    const focus = () => { const w = document.querySelector(".gm-window"); if (w) w.focus(); };
    const down = (k) => { const i = inst(); if (i && i.key) i.key({ key: k, type: "keydown", repeat: false, preventDefault() {} }); };
    const up = (k) => { const i = inst(); if (i && i.keyup) i.keyup({ key: k }); };

    const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
    async function goFull() {
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        try { if (req) await req.call(root, { navigationUI: "hide" }); } catch (e) {}
        try { await screen.orientation.lock("landscape"); } catch (e) {}
        focus();
    }
    function exitFull() { const ex = document.exitFullscreen || document.webkitExitFullscreen; try { if (ex) ex.call(document); } catch (e) {} }

    addEventListener("DOMContentLoaded", () => {
        const fb = document.createElement("button"); fb.id = "wfBtn"; fb.type = "button";
        fb.addEventListener("click", () => { if (isFull()) exitFull(); else goFull(); focus(); });
        document.body.appendChild(fb);
        const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen);
        const sync = () => {
            const full = isFull(); document.body.classList.toggle("wf", full || touch); fb.textContent = full ? "✕ 전체화면 끝" : "⛶ 전체화면"; fb.style.display = canFull ? "" : "none";
            const c = document.querySelector(".gm-canvas"); if (c) document.body.style.setProperty("--asp", (c.width / c.height).toFixed(4));
            focus();
        };
        // 게임은 시작할 때의 화면 비율로 너비를 정한다 → 처음 화면일 때만 새 비율로 다시 연다 (진행 중인 판 · 대전방은 건드리지 않음)
        let tm = 0;
        const refit = () => { clearTimeout(tm); tm = setTimeout(() => {
            const d = dbg(), c = document.querySelector(".gm-canvas"), body = document.getElementById("gmBody"); if (!d || !c || !body || !d.menu || d.lob || body.clientHeight <= 200) return;
            const want = Math.max(384, Math.min(560, Math.round(307 * body.clientWidth / body.clientHeight / 2) * 2));
            if (Math.abs(want - d.VW) > 8) { GameHub.show("skyflight"); sync(); }
        }, 350); };
        addEventListener("resize", refit); document.addEventListener("fullscreenchange", refit);
        document.addEventListener("fullscreenchange", sync); document.addEventListener("webkitfullscreenchange", sync); sync(); setTimeout(sync, 500); refit();
        if (!touch) return;

        // ---------------- 터치 버튼
        document.body.classList.add("wt");
        const turn = document.createElement("div"); turn.id = "wtTurn"; turn.innerHTML = "📱↻<br>휴대폰을 가로로 돌려 주세요"; turn.addEventListener("click", goFull); document.body.appendChild(turn);
        const nick = document.getElementById("nickBox");
        const sets = {};
        // [글자, 키, 세로위치(css), 가로위치(css), 크기, 가로:세로]
        function add(set, label, key, pos, size) {
            const b = document.createElement("div"); b.className = "wt-b"; b.textContent = label;
            b.style.cssText = pos + `;width:${size};height:${size};display:none`;
            let held = false, code = "";
            const press = (e) => { e.preventDefault(); e.stopPropagation(); if (held) return; held = true; code = typeof key === "function" ? key() : key; b.classList.add("on"); try { b.setPointerCapture(e.pointerId); } catch (x) {} down(code); };
            const release = (e) => { e.preventDefault(); if (!held) return; held = false; b.classList.remove("on"); up(code); };
            b.addEventListener("pointerdown", press); b.addEventListener("pointerup", release); b.addEventListener("pointercancel", release); b.addEventListener("lostpointercapture", release);
            b.addEventListener("contextmenu", (e) => e.preventDefault());
            document.body.appendChild(b); (sets[set] || (sets[set] = [])).push(b); b._release = () => { if (held) { held = false; b.classList.remove("on"); up(code); } };
        }
        const S = "15vmin", s = "11vmin";
        // 왼손: 방향
        add("fly", "◀", "ArrowLeft", "left:2vmin;bottom:33vmin", S); add("fly", "▶", "ArrowRight", "left:33vmin;bottom:33vmin", S);
        const top2 = () => { const d = dbg(); return d && d.cam === 2; };   // 위에서 보기에서는 위 = 빠르게
        add("fly", "오름", () => (top2() ? "ArrowUp" : "ArrowDown"), "left:17.5vmin;bottom:46vmin", S); add("fly", "내림", () => (top2() ? "ArrowDown" : "ArrowUp"), "left:17.5vmin;bottom:20vmin", S);
        // 오른손
        add("fly", "가속", "Shift", "right:3vmin;bottom:34vmin", "18vmin"); add("fly", "롤", "r", "right:24vmin;bottom:35vmin", s);
        add("fly", "뒤", "x", "right:24vmin;bottom:49vmin", s);
        add("gun", "발사", " ", "right:5vmin;bottom:55vmin", S); add("gun", "미사일", "f", "right:37vmin;bottom:35vmin", s); add("gun", "무기", "z", "right:37vmin;bottom:49vmin", s);
        add("top", "처음", "b", "left:2vmin;top:36vmin", s); add("top", "시점", "c", "right:2vmin;top:36vmin", s);
        add("done", "확인", "Enter", "left:calc(50% - 18vmin);bottom:3vmin", "16vmin"); add("next", "다음 코스", "n", "left:calc(50% + 4vmin);bottom:3vmin", "16vmin");
        // 처음 화면 · 대전 대기실
        add("lhome", "방 만들기", "1", "left:calc(50% - 26vmin);bottom:8vmin", "21vmin"); add("lhome", "들어가기", "2", "left:calc(50% + 5vmin);bottom:8vmin", "21vmin"); add("lhome", "뒤로", "b", "left:3vmin;bottom:3vmin", s);
        for (let n = 0; n <= 9; n++) add("lcode", String(n), String(n), `left:calc(50% + ${(n % 5) * 14 - 34}vmin);bottom:${n < 5 ? 18 : 4}vmin`, "12vmin");
        add("lcode", "지움", "Backspace", "left:calc(50% + 37vmin);bottom:18vmin", "12vmin"); add("lcode", "확인", "Enter", "left:calc(50% + 37vmin);bottom:4vmin", "12vmin"); add("lcode", "뒤로", "b", "left:3vmin;bottom:3vmin", s);
        add("lroom", "◀", "ArrowLeft", "left:calc(50% - 38vmin);bottom:5vmin", S); add("lroom", "▶", "ArrowRight", "left:calc(50% + 23vmin);bottom:5vmin", S);
        add("lroom", "출발", "Enter", "left:calc(50% - 10vmin);bottom:3vmin", "20vmin"); add("lroom", "나가기", "b", "left:3vmin;bottom:3vmin", s); add("lroom", "기체", "v", "right:3vmin;bottom:3vmin", s);
        fb.addEventListener("pointerdown", (e) => e.stopPropagation());
        // 화면을 처음 누르면 전체화면 (휴대폰은 사용자가 눌러야 전체화면이 된다)
        let asked = false; addEventListener("pointerup", () => { if (!asked && !isFull()) { asked = true; goFull(); } }, true);
        let last = "";
        setInterval(() => {
            const d = dbg(); if (!d) return;
            const on = {};
            if (d.menu) { if (d.lob) on[d.lob.scr === "home" ? "lhome" : d.lob.scr === "code" ? "lcode" : "lroom"] = true; }
            else { on.fly = on.top = true; if (d.game !== "race") on.gun = true; if (d.mode === "done") { on.done = true; if (d.game === "race" && !d.netRace) on.next = true; } }
            const sig = Object.keys(on).join(",");
            if (sig === last) return; last = sig;
            for (const k in sets) for (const b of sets[k]) { if (!on[k]) b._release(); b.style.display = on[k] ? "flex" : "none"; }
            if (nick) { nick.style.display = d.menu ? "" : "none"; nick.style.bottom = d.lob ? "auto" : "4px"; nick.style.top = d.lob ? "2px" : "auto"; }
        }, 150);
        addEventListener("blur", () => { for (const k in sets) for (const b of sets[k]) b._release(); });
    });
})();
