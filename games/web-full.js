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
      .wt-b { position: fixed; z-index: 60; display: flex; align-items: center; justify-content: center; background: rgba(11,22,38,.5); color: #fff; border: 1.5px solid rgba(255,255,255,.45); border-radius: 50%; font: bold 14px sans-serif; white-space: nowrap; touch-action: none; }
      .wt-b.on { background: #ffc938; color: #0b1626; }
      .wp { position: fixed; inset: 0; z-index: 80; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; background: rgba(8,16,28,.94); color: #fff; font: 16px sans-serif; }
      .wp button { background: rgba(255,255,255,.1); color: #fff; border: 1px solid rgba(255,255,255,.2); border-radius: 7px; padding: 11px 18px; font-size: 15px; font-weight: bold; } .wp button:first-of-type { background: #ffc938; color: #0b1626; }
      .wp button:disabled { opacity: .35; }
      .wp input { background: rgba(255,255,255,.1); color: #fff; border: 1px solid rgba(255,255,255,.25); border-radius: 6px; padding: 8px; font-size: 16px; text-align: center; }
      #wtTurn { position: fixed; inset: 0; z-index: 90; display: none; align-items: center; justify-content: center; background: rgba(8,16,28,.96); color: #fff; font-size: 20px; text-align: center; }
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
        const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen);
        window.SKY_WEB = {   // 게임 안 메뉴가 쓰는 전체화면 · 초대 링크
            can: canFull, isFull, full() { if (isFull()) exitFull(); else goFull(); },
            async share(code) {
                const url = location.origin + location.pathname + "?room=" + code;
                try { if (touch && navigator.share) { await navigator.share({ title: "스카이 벨로시티 대전", url }); return ""; } await navigator.clipboard.writeText(url); return "주소를 복사했습니다"; }
                catch (e) { if (e && e.name === "AbortError") return ""; prompt("이 주소를 보내 주세요", url); return ""; }
            },
        };
        const inv = new URLSearchParams(location.search).get("room");
        if (/^[0-9]{4}$/.test(inv || "")) {
            const box = document.createElement("div"); box.className = "wp"; box.id = "wfInvite";
            box.innerHTML = `<div>대전 초대 — 방 번호 <b>${inv}</b></div><input maxlength="12" placeholder="닉네임"><button type="button">들어가기</button><button type="button">그냥 혼자 하기</button>`;
            const [ok, no] = box.querySelectorAll("button"), name = box.querySelector("input"), nk = document.getElementById("nick");
            let saved = ""; try { saved = localStorage.getItem("sky.nick") || ""; } catch (e) {} name.value = (nk && nk.value) || saved;
            const done = () => { box.remove(); history.replaceState(null, "", location.pathname); focus(); };
            const join = () => { const i = inst(); if (i && i.join) i.join(inv); };
            const go = () => { if (nk) { nk.value = name.value; nk.dispatchEvent(new Event("input")); } done(); if (touch) goFull().then(() => setTimeout(join, 700)); else join(); };
            ok.addEventListener("click", go); no.addEventListener("click", done);
            name.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") go(); });
            document.body.appendChild(box);
        }
        const sync = () => {
            document.body.classList.add("wf");
            const c = document.querySelector(".gm-canvas"); if (c) document.body.style.setProperty("--asp", (c.width / c.height).toFixed(4));
            const a = document.activeElement; if (!a || !a.matches("input")) focus();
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
        // 기울여 조종: 휴대폰을 운전대처럼 돌리면 좌우로 돈다
        let tilt = false, zero = null, side = "";
        const setSide = (k) => { if (k === side) return; if (side) up(side); side = k; if (k) down(k); };
        addEventListener("deviceorientation", (e) => {
            if (!tilt || e.beta == null || e.gamma == null) return;
            const d = dbg(); if (!d || d.ui !== "fly") { setSide(""); zero = null; return; }
            const b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180, gx = Math.cos(b) * Math.sin(g), gy = -Math.sin(b);
            let a = screen.orientation && screen.orientation.angle != null ? screen.orientation.angle : window.orientation || 0; a = (a + 360) % 360;
            const R = a === 90 ? -gy : a === 270 ? gy : a === 180 ? -gx : gx, U = a === 90 ? gx : a === 270 ? -gx : a === 180 ? -gy : gy;
            if (Math.hypot(R, U) < 0.25) { setSide(""); return; }   // 거의 눕혀 들면 방향을 알 수 없다
            const deg = Math.atan2(R, -U) * 180 / Math.PI; if (zero === null) zero = deg;
            const x = ((deg - zero + 540) % 360) - 180;
            setSide(x > (side === "ArrowRight" ? 6 : 10) ? "ArrowRight" : x < (side === "ArrowLeft" ? -6 : -10) ? "ArrowLeft" : "");
        });
        async function toggleTilt(btn) {
            if (!tilt && window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) { try { if ((await DeviceOrientationEvent.requestPermission()) !== "granted") return; } catch (e) { return; } }
            tilt = !tilt; zero = null; setSide(""); btn.classList.toggle("on", tilt);
        }
        // 왼손: 방향
        add("fly", "◀", "ArrowLeft", "left:2vmin;bottom:38vmin", S); add("fly", "▶", "ArrowRight", "left:33vmin;bottom:38vmin", S);
        const top2 = () => { const d = dbg(); return d && d.cam === 2; };   // 위에서 보기에서는 위 = 빠르게
        add("fly", "오름", () => (top2() ? "ArrowUp" : "ArrowDown"), "left:17.5vmin;bottom:51vmin", S); add("fly", "내림", () => (top2() ? "ArrowDown" : "ArrowUp"), "left:17.5vmin;bottom:25vmin", S);
        // 오른손
        add("fly", "가속", "Shift", "right:3vmin;bottom:34vmin", "18vmin"); add("fly", "롤", "r", "right:24vmin;bottom:35vmin", s);
        add("fly", "뒤", "x", "right:24vmin;bottom:49vmin", s);
        add("gun", "발사", " ", "right:5vmin;bottom:55vmin", S); add("gun", "미사일", "f", "right:37vmin;bottom:35vmin", s); add("gun", "무기", "z", "right:37vmin;bottom:49vmin", s);
        const act = (set, label, pos, size, fn) => { const b = document.createElement("div"); b.className = "wt-b"; b.textContent = label; b.style.cssText = pos + `;width:${size};height:${size};display:none`; b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); }); b.addEventListener("click", () => fn(b)); document.body.appendChild(b); (sets[set] || (sets[set] = [])).push(b); b._release = () => {}; };
                act("fly", "기울임", "left:2vmin;top:22vmin", s, toggleTilt);
        // 화면을 처음 누르면 전체화면 (휴대폰은 사용자가 눌러야 전체화면이 된다)
        let asked = false; addEventListener("pointerup", () => { if (!asked && !isFull()) { asked = true; goFull(); } }, true);
        let last = "";
        setInterval(() => {
            const d = dbg(); if (!d) return;
            const on = {};
            if (d.ui === "fly") { on.fly = true; if (d.game !== "race") on.gun = true; }
            const sig = Object.keys(on).join(",");
            if (sig === last) return; last = sig;
            for (const k in sets) for (const b of sets[k]) { if (!on[k]) b._release(); b.style.display = on[k] ? "flex" : "none"; }
        }, 150);
        addEventListener("blur", () => { for (const k in sets) for (const b of sets[k]) b._release(); });
    });
})();
