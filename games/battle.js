// 실시간 대전 통신 (인터넷 판에만 있음)
//   1순위: 서버컴 공용 대전 서버 (games/game-net.js, GAME_SERVER 주소) — Firebase 사용량을 쓰지 않음
//   2순위: 서버가 꺼져 있거나 주소가 비어 있으면 예전처럼 Firebase Realtime Database 를 REST + EventSource(실시간 수신)로 쓴다
(function () {
    // 서버컴 대전 서버 주소. Cloudflare Tunnel 등을 연 뒤 여기에 적는다 (예: "wss://game.example.com"). 비어 있으면 Firebase 만 씀
    const GAME_SERVER = window.SKY_GAME_SERVER !== undefined ? window.SKY_GAME_SERVER : "";
    const DB = window.SKY_DB || "https://skyflight-a84da-default-rtdb.asia-southeast1.firebasedatabase.app";
    const SV = { ".sv": "timestamp" }, ALIVE = 12000, DELAY = 5000;
    const uid = Math.random().toString(36).slice(2, 10);
    const nick = () => { const e = document.getElementById("nick"); const n = String((e && e.value) || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 12); return n || "조종사" + uid.slice(0, 3); };
    let offset = 0, bestRtt = 1e9;
    const now = () => Date.now() + offset;
    function req(method, path, body, quiet, keepalive) {
        const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 7000);
        return fetch(`${DB}/rooms/${path}.json${quiet ? "?print=silent" : ""}`, { method, body: body === undefined ? undefined : JSON.stringify(body), signal: ac.signal, keepalive: !!keepalive })
            .then((r) => { clearTimeout(tm); if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; } return r.status === 204 ? null : r.json(); });
    }
    const denied = (e) => e && (e.status === 401 || e.status === 403);
    const why = (e) => new Error(e && e.status === 404 ? "대전 서버가 아직 없습니다 (Realtime Database 만들기 필요)" : denied(e) ? "대전 서버 규칙이 막고 있습니다" : e && e.status ? "대전 서버 오류 " + e.status : "대전 서버에 연결할 수 없습니다 (인터넷 · Realtime Database 확인)");

    // 서버 시각 맞추기: 내 자리의 b 에 서버 시각을 쓰고 돌려받은 값을 쓴다 (왕복이 가장 짧았던 것)
    function clock(sent, server) { const got = Date.now(), rtt = got - sent; if (typeof server === "number" && rtt <= bestRtt + 30) { bestRtt = Math.min(bestRtt, rtt); offset = server - (sent + got) / 2; } }

    function setAt(tree, path, data) {
        const keys = path.split("/").filter(Boolean); if (!keys.length) return data || {};
        let o = tree; for (let i = 0; i < keys.length - 1; i++) { if (typeof o[keys[i]] !== "object" || !o[keys[i]]) o[keys[i]] = {}; o = o[keys[i]]; }
        const k = keys[keys.length - 1]; if (data === null) delete o[k]; else o[k] = data; return tree;
    }

    // 공개 방: 번호 1000~1019 만 쓴다 — 현재 규칙은 전체 목록을 못 읽고 방 하나씩만 읽을 수 있다
    const PUB = Array.from({ length: 20 }, (_, i) => String(1000 + i)), seen = {};
    let scanned = 0, scanning = null;
    // 살아 있는 방: 지난번 확인 뒤로 b(생존 신호)가 바뀐 자리만 센다 (내 기기 시계가 틀려도 된다)
    async function look(code) {
        let d; try { d = await req("GET", code); } catch (e) { throw why(e); }
        const old = seen[code], cur = {}, T = Date.now(), players = [], P = (d && d.p) || {}, m = (d && d.m) || null;
        for (let i = 0; i < 4; i++) {
            const q = P[i]; if (!q || !q.u) continue;
            const o = old && old[i], at = !old ? 0 : !o || o.u !== q.u || o.b !== q.b ? T : o.at;
            cur[i] = { u: q.u, b: q.b, at };
            if (T - at < 7000) players.push(q);
        }
        seen[code] = cur;
        const racing = !!(m && m.go > 0) && players.some((q) => q.r && q.r[9] === m.rn && !(q.f && q.f.n === m.rn) && q.b - q.r[8] < 3000);
        return { code, m, empty: !Object.keys(cur).length, course: m ? m.c | 0 : 0, names: players.map((q) => String(q.n || "?").slice(0, 12)), count: players.length, racing };
    }
    function scan() {
        if (scanning) return scanning;
        scanning = Promise.all(PUB.map(look)).then((a) => { scanned = Date.now(); scanning = null; return a; }, (e) => { scanning = null; throw e; });
        return scanning;
    }
    async function list() {
        if (Date.now() - scanned > 6000) { await scan(); await new Promise((r) => setTimeout(r, 2500)); }
        return scan();
    }

    async function enter(code, ship) {   // 빈 자리(0~3) 잡기 — 남이 쓰는 자리는 규칙이 막아 준다
        for (let slot = 0; slot < 4; slot++) {
            const sent = Date.now();
            try { const j = await req("PUT", `${code}/p/${slot}`, { u: uid, n: nick(), s: ship, b: SV }); clock(sent, j && j.b); return slot; }
            catch (e) { if (!denied(e)) throw why(e); }
        }
        throw new Error("방이 가득 찼습니다 (최대 4명)");
    }

    function open(code, slot, first) {
        let tree = first || {}, es = null, hb = 0, busy = 0, dead = false;
        const me = `${code}/p/${slot}`;
        const beat = () => { const sent = Date.now(); req("PATCH", me, { b: SV, n: nick() }).then((j) => clock(sent, j && j.b)).catch((e) => { if (denied(e)) room.lost = true; }); };
        const room = {
            code, slot, lost: false,
            now,
            view() {
                const m = tree.m || {}, P = tree.p || {}, players = [], T = now();
                for (let i = 0; i < 4; i++) { const q = P[i]; if (q && q.u && (i === slot || T - (q.b || 0) < ALIVE)) players.push({ slot: i, name: String(q.n || "?").slice(0, 12), ship: q.s | 0, me: i === slot, r: Array.isArray(q.r) ? q.r : null, f: q.f || null, w: q.w | 0 }); }
                return { course: m.c | 0, rn: m.rn | 0, start: typeof m.go === "number" && m.go > 0 ? m.go + DELAY : 0, players, host: players.length ? players[0].slot === slot : false };
            },
            setCourse(c) { if (tree.m) tree.m.c = c; req("PATCH", `${code}/m`, { c }, true).catch(() => {}); },
            start() { const rn = ((tree.m && tree.m.rn) | 0) + 1; return req("PATCH", `${code}/m`, { go: SV, rn }).catch(() => {}); },
            send(a) { if (dead || busy > 2) return; busy++; req("PATCH", me, { r: a }, true).catch(() => {}).then(() => { busy--; }); },
            finish(rn, t) { req("PATCH", me, { f: { n: rn, t } }, true).catch(() => setTimeout(() => req("PATCH", me, { f: { n: rn, t } }, true).catch(() => {}), 1500)); },
            win() { const w = (((tree.p || {})[slot] || {}).w | 0) + 1; req("PATCH", me, { w }, true).catch(() => {}); },
            leave() { if (dead) return; dead = true; clearInterval(hb); if (es) es.close(); window.removeEventListener("pagehide", room.leave); req("DELETE", me, undefined, false, true).catch(() => {}); },
        };
        es = new EventSource(`${DB}/rooms/${code}.json`);
        const on = (patch) => (ev) => { let j; try { j = JSON.parse(ev.data); } catch { return; } if (!j) return; if (patch) for (const k in j.data) tree = setAt(tree, j.path + "/" + k, j.data[k]); else tree = setAt(tree, j.path, j.data); };
        es.addEventListener("put", on(false)); es.addEventListener("patch", on(true));
        hb = setInterval(beat, 2000); beat(); setTimeout(beat, 300); setTimeout(beat, 700);
        window.addEventListener("pagehide", room.leave);
        return room;
    }

    const RTDB = {
        now,
        async list() { return (await list()).filter((r) => r.m && r.count); },
        async create(course, ship) {
            const all = await list(), free = all.filter((r) => !r.count).sort((x, y) => (y.empty ? 1 : 0) - (x.empty ? 1 : 0));
            for (const f of free) {
                const rn = f.m ? f.m.rn | 0 : 0, m = { c: course, at: f.m ? f.m.at : SV, go: 0, rn };   // 있던 방은 at 을 그대로 써야 규칙이 허락한다
                try { await req("PUT", `${f.code}/m`, m); } catch (e) { if (denied(e)) continue; throw why(e); }
                let slot; try { slot = await enter(f.code, ship); } catch { continue; }
                return open(f.code, slot, { m: { c: course, go: 0, rn } });
            }
            throw new Error("지금은 방이 모두 사용 중입니다 (최대 20개)");
        },
        async join(code, ship) {
            let m; try { m = await req("GET", `${code}/m`); } catch (e) { throw why(e); }
            if (!m) throw new Error("그런 방이 없습니다: " + code);
            const slot = await enter(code, ship); return open(code, slot, { m });
        },
    };

    // ---------------- 서버컴 대전 서버 판: RTDB 와 같은 room 모양(view · send · finish · win · leave)을 만들어 준다
    const NETMOD = window.GameNet;
    function srvRoom(net, ship) {
        let mine = null, nickSent = nick(), dead = false;
        const room = {
            code: net.room.code, slot: net.slot, lost: false, via: "server",
            now: () => net.now(),
            view() {
                const R = net.room || { meta: {}, players: [], host: -1 }, m = R.meta || {}, players = [];
                for (const q of R.players.slice(0, MAX)) {
                    const d = q.data || {}, me = q.slot === net.slot;
                    players.push({ slot: q.slot, name: String(q.nick || "?").slice(0, 12), ship: d.s | 0, me, r: me ? mine : (Array.isArray(net.states[q.slot]) ? net.states[q.slot] : null), f: d.f || null, w: d.w | 0 });
                }
                return { course: m.c | 0, rn: m.rn | 0, start: typeof m.go === "number" && m.go > 0 ? m.go + DELAY : 0, players, host: R.host === net.slot };
            },
            setCourse(c) { if (net.room) net.room.meta = Object.assign({}, net.room.meta, { c }); net.meta({ c }); },
            start() { net.start(); return Promise.resolve(); },
            send(a) { if (dead) return; mine = a; net.state(a); const n = nick(); if (n !== nickSent) { nickSent = n; net.nick(n); } },
            finish(rn, t) { net.data({ f: { n: rn, t } }); },
            win() { const p = net.room && net.room.players.find((q) => q.slot === net.slot), w = ((p && p.data && p.data.w) | 0) + 1; net.data({ w }); },
            leave() { if (dead) return; dead = true; window.removeEventListener("pagehide", room.leave); net.close(); },
        };
        net.on("down", () => { room.lost = true; });
        net.data({ s: ship | 0 });
        window.addEventListener("pagehide", room.leave);
        return room;
    }
    const srvErr = (e) => new Error(e && e.code === "full" ? `방이 가득 찼습니다 (최대 ${MAX}명)` : e && e.message ? e.message : "대전 서버 오류");
    const SRV = {
        async create(course, ship) {
            const net = await NETMOD.connect({ url: GAME_SERVER, game: "skyflight", nick: nick() });
            try { await net.create({ meta: { c: course | 0 } }); } catch (e) { net.close(); throw srvErr(e); }
            return srvRoom(net, ship);
        },
        async join(code, ship) {
            const net = await NETMOD.connect({ url: GAME_SERVER, game: "skyflight", nick: nick() });
            try { await net.join(code); } catch (e) { net.close(); throw Object.assign(srvErr(e), { code: e && e.code }); }
            return srvRoom(net, ship);
        },
    };

    // 서버가 켜져 있으면 서버, 아니면 Firebase. 확인 결과는 30초 동안 다시 씀
    let up = null, upAt = 0;
    async function serverUp() {
        if (!GAME_SERVER || !NETMOD) return false;
        if (up !== null && Date.now() - upAt < 30000) return up;
        up = await NETMOD.check(GAME_SERVER, 2000); upAt = Date.now(); return up;
    }
    let using = RTDB;
    window.SkyBattle = {
        now: () => using.now ? using.now() : now(),
        get via() { return using.srv ? "server" : "firebase"; },
        async create(course, ship) {
            if (await serverUp()) { try { const r = await SRV.create(course, ship); using = { now: r.now, srv: true }; return r; } catch (e) { up = null; /* 서버가 막 꺼졌으면 Firebase 로 */ } }
            using = RTDB; return RTDB.create(course, ship);
        },
        async join(code, ship) {
            if (await serverUp()) {
                try { const r = await SRV.join(code, ship); using = { now: r.now, srv: true }; return r; }
                catch (e) { if (e.code !== "no_room") { if (e.code === "full") throw e; up = null; } } // 서버에 없는 방이면 Firebase 방일 수 있음
            }
            using = RTDB; return RTDB.join(code, ship);
        },
    };
})();
