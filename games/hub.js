// games/hub.js (게임 모음: 목록 화면 · 공통 틀 — 점수 · 최고 기록 · 소리 끄기 · 도움말)
//   게임은 GameHub.register({ id, name, group, desc, help, icon(ctx,s), start(api) }) 로 등록한다.
//   큰 게임(10MB 넘음)은 download: { url, sha256, version, sizeMB, entry } 를 더 준다 → 처음 열 때 받기 화면 · 받은 뒤 api.gameUrl (풀린 폴더의 entry 파일 주소)
//   start(api) 는 { stop(), key(e) } 를 돌려준다. api: { el, canvas(w,h), sfx, music, score(n), best(), setBest(n), status(t), over(text, win) }
"use strict";
(function () {
    const $ = (id) => document.getElementById(id);
    const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const games = [], GROUPS = ["퍼즐", "보드 · 카드", "액션", "방치형", "공개 게임"];
    let modal = null, cur = null, inst = null;
    // 우리 UI 와 맞춘 귀여운 픽셀 색
    const PAL = { bg: "#1d1a26", panel: "#2a2635", line: "#3d3850", ink: "#f4eefb", dim: "#9a93ad", pink: "#ff7eb6", pink2: "#ffb3d4", purple: "#b58cff", blue: "#7cb8ff", mint: "#7ee0a0", yellow: "#ffd479", orange: "#ffb86b", red: "#ff6b81", cyan: "#7fe3f0", white: "#ffffff" };
    const best = (id) => { try { return Number(localStorage.getItem("game.best." + id)) || 0; } catch { return 0; } };
    const setBest = (id, n) => { try { localStorage.setItem("game.best." + id, String(n)); } catch { /* 무시 */ } };

    function build() {
        modal = document.createElement("div"); modal.className = "gallery-modal"; modal.id = "gameModal";
        modal.innerHTML = `
<div class="ps-window gm-window" tabindex="-1">
  <div class="ps-menubar"><span class="ps-brand"><span data-px="star" data-px-size="20"></span> <span id="gmTitle">게임</span></span>
    <button type="button" id="gmBack" style="display:none">◀ 목록</button><button type="button" id="gmRestart" style="display:none" title="F2">다시 하기</button><span class="gm-acts" id="gmActs"></span>
    <span class="gm-score" id="gmScore"></span><span style="flex:1"></span><span class="mp-small" id="gmStatus"></span>
    <button type="button" id="gmHelp" style="display:none">도움말</button><button type="button" id="gmMute" title="M: 소리 켜기/끄기"></button><button type="button" id="gmClose">닫기</button></div>
  <div class="gm-body" id="gmBody"></div>
  <div class="gm-helpbox" id="gmHelpBox" style="display:none"></div>
</div>`;
        document.body.appendChild(modal); if (window.PxIcon) PxIcon.apply(modal);
        $("gmClose").onclick = hide; $("gmBack").onclick = list; $("gmRestart").onclick = () => { if (cur && (!cur.keepOnEsc || confirm(`${cur.name}을(를) 처음부터 다시 시작할까요?\n(지금 하던 것은 자동으로 저장되어 [불러오기]로 이어 할 수 있습니다)`))) open(cur.id); };
        $("gmMute").onclick = () => { Chip.mute(); drawMute(); };
        // 도움말은 화면 가운데 창으로 (예전에는 게임 아래쪽에 작게 나와 눈에 잘 안 띄었다)
        $("gmHelp").onclick = () => { if (window.Help && Help.popup) Help.popup((cur ? cur.name : "게임") + " — 하는 법", `<div class="gm-helptext">${$("gmHelpBox").innerHTML.replace(/\n/g, "<br>")}</div>`); else { const b = $("gmHelpBox"); b.style.display = b.style.display === "none" ? "" : "none"; } };
        modal.addEventListener("keydown", (e) => {
            if (e.target.matches("input, select, textarea")) return;
            // 오래 하는 게임(픽셀 시티)은 Esc·F2 로 나가지 않는다 — 게임 안에서 Esc 가 "도구 해제"라, 눌렀다가 도시가 통째로 사라지는 일이 있었다
            if (e.key === "Escape") { e.preventDefault(); if (cur && cur.keepOnEsc) { if (inst && inst.focus) inst.focus(); return; } if (cur) list(); else hide(); return; }
            if (e.key === "F2") { e.preventDefault(); if (cur && !cur.keepOnEsc) open(cur.id); return; }
            if ((e.key === "m" || e.key === "M") && !e.ctrlKey) { Chip.mute(); drawMute(); }
            if (inst && inst.key) { inst.key(e); syncActs(); }
        });
        modal.addEventListener("keyup", (e) => { if (inst && inst.keyup) inst.keyup(e); });
        drawMute();
    }
    function drawMute() { $("gmMute").textContent = Chip.isMuted() ? "소리 꺼짐" : "소리 켜짐"; }
    function stopCur() { if (inst && inst.stop) try { inst.stop(); } catch { /* 무시 */ } inst = null; Chip.stop(); }

    // ---------------------------------------------------------------- 목록
    function list() {
        stopCur(); cur = null;
        $("gmActs").innerHTML = "";
        $("gmTitle").textContent = "게임"; $("gmBack").style.display = "none"; $("gmRestart").style.display = "none"; $("gmHelp").style.display = "none"; $("gmHelpBox").style.display = "none";
        $("gmScore").textContent = ""; $("gmStatus").textContent = "모두 인터넷 없이 이 PC 안에서 돌아갑니다";
        const body = $("gmBody"); body.className = "gm-body gm-list";
        body.innerHTML = GROUPS.filter((g) => games.some((x) => x.group === g)).map((g) => `<h4>${g}</h4><div class="gm-grid">${games.filter((x) => x.group === g).map((x) => `
            <button type="button" class="gm-card" data-g="${x.id}"><canvas width="48" height="48" data-ico="${x.id}"></canvas><b>${esc(x.name)}</b><span>${esc(x.desc)}</span>${best(x.id) ? `<i>최고 ${best(x.id).toLocaleString()}</i>` : ""}</button>`).join("")}</div>`).join("");
        body.querySelectorAll("canvas[data-ico]").forEach((c) => { const g = games.find((x) => x.id === c.dataset.ico); const ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = false; if (g.icon) g.icon(ctx, 48, PAL); });
        // 누르기: 여기서 열기 · Ctrl+누르기: 새 탭 · 가운데 버튼: 뒤쪽 새 탭 (홈 기능 타일과 같은 방식)
        const newTab = (id, bg) => { const g = games.find((x) => x.id === id); if (window.totalLocal && window.totalLocal.tabs) window.totalLocal.tabs.newTab({ type: "tool", opts: { open: "openGamesBtn", game: id, title: g.name }, background: bg }); else open(id); };
        body.querySelectorAll("[data-g]").forEach((b) => {
            b.title = "누르기: 열기 · Ctrl+누르기: 새 탭 · 가운데 버튼: 뒤쪽 새 탭";
            b.addEventListener("click", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); newTab(b.dataset.g, false); } else open(b.dataset.g); });
            b.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });
            b.addEventListener("auxclick", (e) => { if (e.button === 1) { e.preventDefault(); newTab(b.dataset.g, true); } });
        });
        markDl(body);
        modal.querySelector(".gm-window").focus();
    }
    // 받아야 하는 게임: 카드에 "⬇ 받기 · 크기" / "업데이트 있음" 표시
    const DL = window.totalLocal && window.totalLocal.gamesDl;
    async function dlStatus(ids) { if (!DL || !ids.length) return {}; try { const r = await DL("status", ids); return (r && r.games) || {}; } catch { return {}; } }
    async function markDl(body) {
        const big = games.filter((g) => g.download); const st = await dlStatus(big.map((g) => g.id));
        for (const g of big) { const c = body.querySelector(`[data-g="${g.id}"]`); if (!c) continue; const s = st[g.id] || {};
            c.insertAdjacentHTML("beforeend", `<em class="gm-dl">${!s.installed ? `⬇ 받기 · ${g.download.sizeMB || "?"}MB` : s.version !== String(g.download.version || "") ? "⬆ 업데이트 있음" : "받음"}</em>`); }
    }
    // 받기 화면 (안 받았을 때) · 받은 뒤 업데이트 · 지우기 단추
    let dlBtns = [];   // 받은 게임의 [업데이트 · 최신 확인] [지우기] 단추 (위 막대 끝에 붙임)
    async function openDl(g) {
        const s = (await dlStatus([g.id]))[g.id] || {}, body = $("gmBody"), d = g.download;
        const newer = s.installed && s.version !== String(d.version || "");
        if (s.installed) {
            const u = await DL("url", { id: g.id, entry: d.entry || "index.html" });
            const mk = (label, title, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.title = title; b.onclick = fn; return b; };
            dlBtns = [newer ? mk(`⬆ 업데이트 (${d.sizeMB || "?"}MB)`, "새 판 받기", () => getDl(g, true)) : mk("최신 확인", "이 게임 파일이 최신인지", () => { $("gmStatus").textContent = `최신입니다 (판 ${s.version || "-"})`; }),
                mk("🗑 지우기", "받은 파일을 지워 디스크 공간 되찾기", async () => { if (!confirm(`${g.name} 의 받은 파일(약 ${s.sizeMB || "?"}MB)을 지울까요?\n\n⚠ 지우면 다시 하려면 다시 받아야 합니다 (인터넷 필요). 게임 안에 저장된 진행도 지워질 수 있습니다.`)) return; stopCur(); await DL("remove", g.id); list(); })];
            return u && u.success ? u.url : null;
        }
        $("gmActs").innerHTML = "";
        body.className = "gm-body gm-list"; body.innerHTML = `<div class="gm-dlbox"><b>${esc(g.name)}</b><p>${esc(g.desc)}</p>
<p>이 게임은 크기가 커서(약 <b>${d.sizeMB || "?"}MB</b>) 처음 한 번만 받습니다. 받은 뒤에는 인터넷 없이 합니다.</p>
<p class="mp-small">받는 곳: ${esc(String(d.url).replace(/^https:\/\/([^/]+).*/, "$1"))} · 받은 뒤 파일 검사값(sha256)을 확인합니다 · 다 하면 [🗑 지우기] 로 공간을 되찾을 수 있습니다</p>
<div class="po-row"><button type="button" class="ps-primary" id="gmDlGet">⬇ 받기 (인터넷 필요)</button><button type="button" id="gmDlStop" hidden>⏸ 멈추기</button></div>
<div class="ad-prog" id="gmDlProg" hidden><div class="ad-bar"><i id="gmDlBar"></i></div><span id="gmDlTxt"></span></div></div>`;
        $("gmDlGet").onclick = () => getDl(g, false); $("gmDlStop").onclick = () => DL("cancel");
        return null;
    }
    async function getDl(g, update) {
        if (update && !confirm(`${g.name} 새 판(약 ${g.download.sizeMB || "?"}MB)을 받을까요? (인터넷 필요)`)) return;
        if (update) { const body = $("gmBody"); stopCur(); body.innerHTML = `<div class="gm-dlbox"><b>${esc(g.name)} 업데이트</b><div class="ad-prog" id="gmDlProg"><div class="ad-bar"><i id="gmDlBar"></i></div><span id="gmDlTxt">받는 중…</span></div></div>`; }
        if ($("gmDlGet")) $("gmDlGet").disabled = true; if ($("gmDlStop")) $("gmDlStop").hidden = false; if ($("gmDlProg")) $("gmDlProg").hidden = false;
        const r = await DL("get", { id: g.id, ...g.download });
        if (r && r.success) { open(g.id); return; }
        $("gmStatus").textContent = (r && r.error) || "받지 못했습니다"; if ($("gmDlGet")) $("gmDlGet").disabled = false; if ($("gmDlStop")) $("gmDlStop").hidden = true;
    }
    if (window.totalLocal && window.totalLocal.onGamesDl) window.totalLocal.onGamesDl((p) => {
        const bar = $("gmDlBar"), txt = $("gmDlTxt"); if (!bar || p.done) return;
        const pct = p.total ? Math.min(100, Math.floor(p.got / p.total * 100)) : null; bar.style.width = (pct == null ? 100 : pct) + "%";
        txt.textContent = `${p.step} ${pct != null ? pct + "% · " : ""}${(p.got / 1048576).toFixed(1)}MB`;
    });

    // ---------------------------------------------------------------- 게임 열기
    async function open(id) {
        const g = games.find((x) => x.id === id); if (!g) return;
        let gameUrl = null; dlBtns = [];
        if (g.download) {   // 큰 게임: 안 받았으면 받기 화면
            if (!DL) return;
            stopCur(); cur = g; $("gmTitle").textContent = g.name; $("gmBack").style.display = ""; $("gmRestart").style.display = "none"; $("gmStatus").textContent = ""; $("gmHelp").style.display = "none";
            gameUrl = await openDl(g); if (!gameUrl) return;
        }
        stopCur(); cur = g;
        $("gmTitle").textContent = g.name; $("gmBack").style.display = ""; $("gmRestart").style.display = ""; $("gmStatus").textContent = "";
        $("gmHelp").style.display = g.help ? "" : "none"; $("gmHelpBox").innerHTML = g.help || ""; $("gmHelpBox").style.display = "none";
        const body = $("gmBody"); body.className = "gm-body gm-play"; body.innerHTML = "";
        let score = 0;
        const api = {
            el: body, PAL,
            canvas(w, h) {   // 픽셀 캔버스 (화면에 맞게 정수 배율로 키움)
                const c = document.createElement("canvas"); c.width = w; c.height = h; c.className = "gm-canvas"; body.appendChild(c);
                const ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = false;
                const fit = () => { const r = Math.min((body.clientWidth - 16) / w, (body.clientHeight - 16) / h), k = r >= 1 ? Math.floor(r) : Math.max(0.25, r); c.style.width = w * k + "px"; c.style.height = h * k + "px"; c._k = k; };   // 1배 이상은 정수 배율(픽셀 선명), 창보다 큰 캔버스는 줄여서 다 보이게
                fit(); const ro = new ResizeObserver(fit); ro.observe(body); c._ro = ro; return { c, ctx };
            },
            sfx: (n) => Chip.sfx(n), music: (song) => Chip.play(song), musicStop: () => Chip.stop(),
            score(n) { score = n; const b = best(g.id); $("gmScore").textContent = `점수 ${n.toLocaleString()}  ·  최고 ${Math.max(b, n).toLocaleString()}`; },
            best: () => best(g.id),
            record(n) { if (n > best(g.id)) { setBest(g.id, n); return true; } return false; },
            status: (t) => { $("gmStatus").textContent = t || ""; },
            over(text, win) {
                const d = document.createElement("div"); d.className = "gm-over" + (win ? " win" : "");
                d.innerHTML = `<b>${esc(text)}</b><span>F2 또는 [다시 하기] · Esc 목록</span>`; body.appendChild(d); Chip.sfx(win ? "win" : "lose");
            },
            clearOver() { body.querySelectorAll(".gm-over").forEach((x) => x.remove()); },
            // 게임 위에 문서(라이선스·출처 등)를 겹쳐 보기 — 게임은 그대로 둔 채 [닫기] 로 돌아옴
            doc(url, title) {
                body.querySelectorAll(".gm-doc").forEach((x) => x.remove());
                const d = document.createElement("div"); d.className = "gm-doc";
                d.innerHTML = `<div class="gm-doc-bar"><b>${esc(title || "문서")}</b><span style="flex:1"></span><button type="button">닫기</button></div><iframe></iframe>`;
                d.querySelector("iframe").src = url;
                d.querySelector("button").onclick = () => d.remove();
                body.appendChild(d);
            },
            // iframe 게임 페이지 안의 링크: 같은 폴더 문서는 겹쳐 보기, http(s) 는 기본 브라우저, 나머지는 막음 (게임이 꺼지지 않게)
            hookLinks(frame, base) {
                const hook = () => {
                    let d; try { d = frame.contentDocument; } catch { return; }
                    if (!d || d.__hooked) return; d.__hooked = true;
                    d.addEventListener("click", (e) => {
                        const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
                        const href = a.getAttribute("href"); if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
                        e.preventDefault();
                        if (/^https?:/i.test(href)) { window.open(href, "_blank"); return; }
                        api.doc(base + href.replace(/^\.\//, ""), a.textContent.trim());
                    }, true);
                };
                frame.addEventListener("load", hook); hook();
            },
        };
        api.gameUrl = gameUrl;   // 받은 게임: 풀린 폴더의 시작 파일 주소 (iframe 등으로 띄움)
        inst = g.start(api) || {};
        drawActs();
        modal.querySelector(".gm-window").focus();
    }

    // 게임별 버튼 · 난이도 고르기 (게임이 buttons / choice 를 돌려주면 위 막대에 붙인다 — 단축키도 그대로 동작)
    function fire(k) { if (inst && inst.key) inst.key({ key: k, preventDefault() {}, ctrlKey: false }); }
    function drawActs() {
        const box = $("gmActs"); box.innerHTML = ""; if (!inst) { dlBtns.forEach((b) => box.appendChild(b)); return; }
        (inst.buttons || []).forEach((b) => {
            const el = document.createElement("button"); el.type = "button"; el.textContent = b.label; el.title = b.title ? `단축키: ${b.title}` : "";
            if (b.on) el.classList.toggle("on", !!b.on());
            el.onclick = () => { fire(b.key); syncActs(); modal.querySelector(".gm-window").focus(); };
            box.appendChild(el);
        });
        for (const ch of [inst.choice, inst.choice2].filter(Boolean)) {
            const lab = document.createElement("label"); lab.className = "gm-choice"; lab.textContent = ch.label + " ";
            const sel = document.createElement("select"); ch.items.forEach((t, i) => { const o = document.createElement("option"); o.value = i; o.textContent = t; sel.appendChild(o); }); sel.value = String(ch.get());
            sel.onchange = () => { const i = Number(sel.value); if (ch.set) ch.set(i); else fire(ch.key(i)); syncActs(); modal.querySelector(".gm-window").focus(); };
            lab.appendChild(sel); box.appendChild(lab);
        }
        dlBtns.forEach((b) => box.appendChild(b));   // 받은 게임: 업데이트 · 지우기 (게임 단추 뒤에)
    }
    function syncActs() {   // 단축키로 바꿨을 때 버튼 상태도 맞춘다
        if (!inst) return; const box = $("gmActs"); if (!box) return;
        (inst.buttons || []).forEach((b, i) => { if (b.on && box.children[i]) box.children[i].classList.toggle("on", !!b.on()); });
        const sels = box.querySelectorAll("select"); [inst.choice, inst.choice2].filter(Boolean).forEach((ch, i) => { if (sels[i]) sels[i].value = String(ch.get()); });
    }
    function show(id) {
        if (!modal) build();
        modal.style.display = "flex"; if (window.Sfx) Sfx.play("open");
        if (id) open(id); else list();
    }
    function hide() { stopCur(); cur = null; if (modal) modal.style.display = "none"; }
    function register(g) { games.push(g); }
    function init() { const b = $("openGamesBtn"); if (b) b.addEventListener("click", () => show()); }
    window.GameHub = { register, show, hide, open, PAL, _state: () => ({ cur: cur && cur.id, games: games.map((g) => g.id), inst }) };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
