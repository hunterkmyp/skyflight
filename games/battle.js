// 실시간 대전 통신 (인터넷 판에만 있음) — Firebase Realtime Database 를 REST + EventSource(실시간 수신)로 쓴다
(function () {
    const DB = window.SKY_DB || "https://skyflight-a84da-default-rtdb.asia-southeast1.firebasedatabase.app";
    const SV = { ".sv": "timestamp" }, ALIVE = 12000, DELAY = 5000, MAX = 6;   // MAX: 한 방 인원 (database.rules.json 의 자리 번호와 같아야 한다)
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

    async function enter(code, ship) {   // 빈 자리(0~5) 잡기 — 남이 쓰는 자리는 규칙이 막아 준다
        for (let slot = 0; slot < MAX; slot++) {
            const sent = Date.now();
            try { const j = await req("PUT", `${code}/p/${slot}`, { u: uid, n: nick(), s: ship, b: SV }); clock(sent, j && j.b); return slot; }
            catch (e) { if (!denied(e)) throw why(e); }
        }
        throw new Error(`방이 가득 찼습니다 (최대 ${MAX}명)`);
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
                for (let i = 0; i < MAX; i++) { const q = P[i]; if (q && q.u && (i === slot || T - (q.b || 0) < ALIVE)) players.push({ slot: i, name: String(q.n || "?").slice(0, 12), ship: q.s | 0, me: i === slot, r: Array.isArray(q.r) ? q.r : null, f: q.f || null, w: q.w | 0 }); }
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
        async create(course, ship) {
            for (let k = 0; k < 6; k++) {
                const code = String(1000 + Math.floor(Math.random() * 9000)), m = { c: course, at: SV, go: 0, rn: 0 };
                try { await req("PUT", `${code}/m`, m); } catch (e) { if (denied(e) && k < 5) continue; throw why(e); }
                const slot = await enter(code, ship); return open(code, slot, { m: { c: course, go: 0, rn: 0 } });
            }
        },
        async join(code, ship) {
            let m; try { m = await req("GET", `${code}/m`); } catch (e) { throw why(e); }
            if (!m) throw new Error("그런 방이 없습니다: " + code);
            const slot = await enter(code, ship); return open(code, slot, { m });
        },
    };
})();
