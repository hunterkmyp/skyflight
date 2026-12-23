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
      .wp { position: fixed; inset: 0; z-index: 80; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; background: #14121bee; color: #f4eefb; font: 15px sans-serif; }
      .wp-list { width: min(92vw, 640px); max-height: 74vh; overflow-y: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; touch-action: pan-y; -webkit-overflow-scrolling: touch; }
      .wp button, .wp-btn { background: #2a2635; color: #f4eefb; border: 1px solid #6a6488; border-radius: 8px; padding: 9px 12px; font-size: 14px; }
      .wp button:disabled { opacity: .35; }
      .wp input { background: #2a2635; color: #f4eefb; border: 1px solid #6a6488; border-radius: 6px; padding: 8px; font-size: 16px; text-align: center; }
      #wfShare { position: fixed; right: 2vmin; top: 3px; z-index: 70; display: none; }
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
        // 초대 링크: 방에 있을 때 버튼, 링크로 들어오면 닉네임을 묻고 바로 입장
        const share = document.createElement("button"); share.id = "wfShare"; share.type = "button"; share.className = "wp-btn"; share.textContent = "🔗 초대 링크";
        share.addEventListener("click", async () => {
            const d = dbg(); if (!d || !d.room) return;
            const url = location.origin + location.pathname + "?room=" + d.room.code;
            try { if (touch && navigator.share) { await navigator.share({ title: "스카이 벨로시티 대전", url }); focus(); return; } await navigator.clipboard.writeText(url); share.textContent = "복사했습니다"; }
            catch (e) { if (e && e.name === "AbortError") return; prompt("이 주소를 보내 주세요", url); }
            setTimeout(() => { share.textContent = "🔗 초대 링크"; }, 1500); focus();
        });
        document.body.appendChild(share);
        setInterval(() => { const d = dbg(); share.style.display = d && d.menu && d.lob && d.lob.scr === "room" && d.room ? "block" : "none"; }, 200);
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
        const canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen);
        const sync = () => {
            const full = isFull(); document.body.classList.toggle("wf", full || touch); fb.textContent = full ? "✕ 전체화면 끝" : "⛶ 전체화면"; fb.style.display = canFull ? "" : "none";
            const c = document.querySelector(".gm-canvas"); if (c) document.body.style.setProperty("--asp", (c.width / c.height).toFixed(4));
            focus();
        };
        // 게임은 시작할 때의 화면 비율로 너비를 정한다 → 처음 화면일 때만 새 비율로 다시 연다 (진행 중인 판 · 대전방은 건드리지 않음)
        let tm = 0;
        const refit = () => { clearTimeout(tm); tm = setTimeout(() => {
            const d = dbg(), c = document.querySelector(".gm-canvas"), body = document.getElementById("gmBody"); if (!d || !c || !body || !d.menu || d.lob || document.getElementById("wfPick") || body.clientHeight <= 200) return;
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
        // 휴대폰: 코스 · 미션 고르기
        function picker() {
            const i = inst(); if (!i || !i.choice || document.getElementById("wfPick")) return;
            const box = document.createElement("div"); box.className = "wp"; box.id = "wfPick";
            const bar = document.createElement("div"), list = document.createElement("div"); list.className = "wp-list";
            const items = i.choice.items, first = items.findIndex((x) => x.startsWith("경주 "));
            const fill = (race) => { list.innerHTML = ""; items.forEach((label, n) => { if ((n >= first) !== race) return; const b = document.createElement("button"); b.type = "button"; const open = i.open(n); b.textContent = (open ? "" : "🔒 ") + label; b.disabled = !open; b.addEventListener("click", () => { box.remove(); i.choice.set(n); focus(); }); list.appendChild(b); }); list.scrollTop = 0; };
            for (const [label, fn] of [["미션", () => fill(false)], ["경주 코스", () => fill(true)], ["닫기", () => { box.remove(); focus(); }]]) { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", fn); bar.appendChild(b); bar.appendChild(document.createTextNode(" ")); }
            box.appendChild(bar); box.appendChild(list); document.body.appendChild(box); fill(true);
        }
        // 기울여 조종: 휴대폰을 운전대처럼 돌리면 좌우로 돈다
        let tilt = false, zero = null, side = "";
        const setSide = (k) => { if (k === side) return; if (side) up(side); side = k; if (k) down(k); };
        addEventListener("deviceorientation", (e) => {
            if (!tilt || e.beta == null || e.gamma == null) return;
            const d = dbg(); if (!d || d.menu || d.mode === "done") { setSide(""); zero = null; return; }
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
        add("fly", "◀", "ArrowLeft", "left:2vmin;bottom:33vmin", S); add("fly", "▶", "ArrowRight", "left:33vmin;bottom:33vmin", S);
        const top2 = () => { const d = dbg(); return d && d.cam === 2; };   // 위에서 보기에서는 위 = 빠르게
        add("fly", "오름", () => (top2() ? "ArrowUp" : "ArrowDown"), "left:17.5vmin;bottom:46vmin", S); add("fly", "내림", () => (top2() ? "ArrowDown" : "ArrowUp"), "left:17.5vmin;bottom:20vmin", S);
        // 오른손
        add("fly", "가속", "Shift", "right:3vmin;bottom:34vmin", "18vmin"); add("fly", "롤", "r", "right:24vmin;bottom:35vmin", s);
        add("fly", "뒤", "x", "right:24vmin;bottom:49vmin", s);
        add("gun", "발사", " ", "right:5vmin;bottom:55vmin", S); add("gun", "미사일", "f", "right:37vmin;bottom:35vmin", s); add("gun", "무기", "z", "right:37vmin;bottom:49vmin", s);
        const act = (set, label, pos, size, fn) => { const b = document.createElement("div"); b.className = "wt-b"; b.textContent = label; b.style.cssText = pos + `;width:${size};height:${size};display:none`; b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); }); b.addEventListener("click", () => fn(b)); document.body.appendChild(b); (sets[set] || (sets[set] = [])).push(b); b._release = () => {}; };
        act("title", "고르기", "left:2vmin;bottom:3vmin", "15vmin", picker);
        act("fly", "기울임", "left:2vmin;top:22vmin", s, toggleTilt);
        add("spec", "관전", " ", "left:calc(50% - 40vmin);bottom:3vmin", "16vmin");
        add("top", "처음", "b", "left:2vmin;top:36vmin", s); add("top", "시점", "c", "right:2vmin;top:17vmin", s);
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
            if (d.menu) { if (d.lob) on[d.lob.scr === "home" ? "lhome" : d.lob.scr === "code" ? "lcode" : "lroom"] = true; else on.title = true; }
            else { on.fly = on.top = true; if (d.game !== "race") on.gun = true; if (d.mode === "done") { on.done = true; if (d.game === "race" && !d.netRace) on.next = true; if (d.netRace) on.spec = true; } }
            const sig = Object.keys(on).join(",");
            if (sig === last) return; last = sig;
            for (const k in sets) for (const b of sets[k]) { if (!on[k]) b._release(); b.style.display = on[k] ? "flex" : "none"; }
            if (nick) { nick.style.display = d.menu ? "" : "none"; nick.style.bottom = d.lob ? "auto" : "4px"; nick.style.top = d.lob ? "2px" : "auto"; }
        }, 150);
        addEventListener("blur", () => { for (const k in sets) for (const b of sets[k]) b._release(); });
    });
})();
