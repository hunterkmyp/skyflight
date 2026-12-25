// 실시간 대전 통신 (인터넷 판에만 있음) — Firebase Realtime Database 를 REST + EventSource(실시간 수신)로 쓴다
(function () {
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

    window.SkyBattle = {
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
})();
