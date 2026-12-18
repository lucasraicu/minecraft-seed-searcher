"""Standalone loopback dashboard for clustering runs only.

No startup jobs. Reads run databases read-only. The only mutations are pause (writes the run's
pause request) and resume (launches the validated `resume` command for that run id with a bounded
worker count). Both need the page's token and a same-origin request; Host must be loopback.
Paths and commands are never taken from requests.
"""
import json
import os
import secrets
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import boards as B, policy as P, runs

def _ranked(conn, board, limit):
    refs = [r for (r,) in conn.execute('SELECT ref FROM membership WHERE board = ?', (board,))]
    rows = {}
    for i in range(0, len(refs), 500):
        part = refs[i:i + 500]
        q = f'SELECT ref, entry, data FROM evidence WHERE ref IN ({",".join("?" * len(part))})'
        rows.update({ref: (json.loads(e), json.loads(d)) for ref, e, d in conn.execute(q, part)})
    order = sorted(refs, key=lambda r: B.order(board, rows[r][0]))
    return [dict(rows[r][1], rank=i + 1, ref=r) for i, r in enumerate(order[:limit])]


class State:
    def __init__(self, root):
        self.root = runs.check_root(root)
        self.token = secrets.token_urlsafe(32)
        self.launched = {}
        self.lock = threading.Lock()
        self._ext = None

    def compatibility(self, path, info):
        """'compatible', or the reason this build cannot resume the run."""
        try:
            if info['kind'] == 'raw-scan':
                from . import store
                from .native import Extension
                if self._ext is None:
                    self._ext = Extension()
                s = store.load_settings(path)
                ident = store.identity(self._ext, store.table_for(s['table_run'], path.parent), s)
                return 'compatible' if P.digest(ident) == info['identity_digest'] else 'incompatible: identity differs'
            if info['kind'] == 'campaign':
                from . import campaign as C
                conn = C.connect(path / 'campaign.sqlite', readonly=True)
                try:
                    stored = json.loads(C.meta(conn)['identity'])['evaluator']
                finally:
                    conn.close()
                current = C.evaluator_for(stored.get('evaluator')).identity
                return 'compatible' if P.canonical(stored) == P.canonical(current) else 'incompatible: evaluator differs'
        except Exception as exc:
            return f'incompatible: {type(exc).__name__}: {exc}'
        return 'not resumable'

    def summary(self, path, info):
        from .cli import any_status
        out = any_status(path, info)
        out['compatibility'] = self.compatibility(path, info)
        with self.lock:
            proc = self.launched.get(path.name)
        out['launched_by_dashboard'] = proc is not None and proc.poll() is None
        if info['kind'] == 'raw-scan':
            from . import store
            conn = store.connect(path / 'raw.sqlite', readonly=True)
            try:
                commits = conn.execute('SELECT cursor_to, inputs, lag_seconds, workers, at FROM commits '
                                       'ORDER BY seq DESC LIMIT 20').fetchall()
                out['recent_commits'] = [dict(zip(('cursor', 'inputs', 'lag_seconds', 'workers', 'at'), c)) for c in commits]
            finally:
                conn.close()
            sel = path / 'raw-selection.json'
            if sel.exists():
                try:
                    exp = store.read_export(path)
                    out['export'] = {'selection_digest': exp['selection_digest'], 'complete': exp['complete'],
                                     'diversity': exp['diversity'], 'controls': exp['controls']}
                except store.StoreError as exc:
                    out['export'] = {'stale': str(exc)}
        return out

    def board(self, path, board, limit):
        from . import store
        conn = store.connect(path / 'raw.sqlite', readonly=True)
        try:
            return _ranked(conn, board, limit)
        finally:
            conn.close()

    def resume(self, path, info, workers, threads=1):
        if info['kind'] not in ('raw-scan', 'campaign'):
            raise PermissionError('Only raw scans and campaigns resume')
        with self.lock:
            proc = self.launched.get(path.name)
            if runs.lock_held(path) or (proc is not None and proc.poll() is None):
                raise PermissionError('A writer is already active for this run')
            compat = self.compatibility(path, info)
            if compat != 'compatible':
                raise PermissionError(compat)
            log = open(path / 'dashboard-resume.log', 'a')
            cmd = [sys.executable, '-I', '-m', 'seed_search.clustering', '--root', str(self.root), 'resume',
                   '--run', path.name, '--workers', str(workers)]
            if info['kind'] == 'campaign':
                cmd += ['--threads', str(threads)]
            self.launched[path.name] = subprocess.Popen(cmd, cwd=runs.ROOT, stdout=log, stderr=log,
                                                        stdin=subprocess.DEVNULL, start_new_session=True)
            log.close()
        return {'run': path.name, 'launched': cmd[3:]}


def handler_for(state, port):
    allowed_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}

    class Handler(BaseHTTPRequestHandler):
        server_version = 'clustering-dashboard'

        def log_message(self, *a):
            pass

        def _send(self, code, body, ctype='application/json'):
            data = body if isinstance(body, bytes) else json.dumps(body, default=str).encode()
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'unsafe-inline'; "
                                                        "style-src 'unsafe-inline'")
            self.end_headers()
            self.wfile.write(data)

        def _run(self, run_id):
            return runs.open_run(run_id, root=state.root)

        def _host_ok(self):
            return self.headers.get('Host') in allowed_hosts

        def do_GET(self):
            if not self._host_ok():
                return self._send(403, {'error': 'loopback host required'})
            url = urlparse(self.path)
            parts = [p for p in url.path.split('/') if p]
            q = parse_qs(url.query)
            try:
                if not parts:
                    return self._send(200, PAGE.replace('__TOKEN__', state.token).encode(), 'text/html; charset=utf-8')
                if parts == ['api', 'runs']:
                    return self._send(200, [{k: i.get(k) for k in ('id', 'kind', 'fixture', 'created')}
                                            for i in runs.list_runs(state.root)])
                if len(parts) == 3 and parts[:2] == ['api', 'run']:
                    path, info = self._run(parts[2])
                    return self._send(200, state.summary(path, info))
                if len(parts) == 5 and parts[:2] == ['api', 'run'] and parts[3] == 'board':
                    path, _ = runs.open_run(parts[2], 'raw-scan', root=state.root)
                    if parts[4] not in P.BOARDS:
                        return self._send(404, {'error': 'unknown board'})
                    limit = max(1, min(1000, int(q.get('limit', ['100'])[0])))
                    return self._send(200, state.board(path, parts[4], limit))
                if len(parts) == 4 and parts[:2] == ['api', 'run'] and parts[3] == 'history':
                    from . import store
                    path, _ = runs.open_run(parts[2], 'raw-scan', root=state.root)
                    board = q.get('board', [None])[0]
                    if board is not None and board not in P.BOARDS:
                        return self._send(404, {'error': 'unknown board'})
                    return self._send(200, store.history(path, board, ['leader', 'cutoff', 'evict'],
                                                         max(1, min(1000, int(q.get('limit', ['100'])[0])))))
                return self._send(404, {'error': 'not found'})
            except (runs.RunError, ValueError) as exc:
                return self._send(404, {'error': str(exc)})

        def do_POST(self):
            if not self._host_ok():
                return self._send(403, {'error': 'loopback host required'})
            origin = self.headers.get('Origin')
            if origin != f'http://{self.headers.get("Host")}' or self.headers.get('X-Clustering-Token') != state.token:
                return self._send(403, {'error': 'same-origin request with the page token required'})
            if self.headers.get('Sec-Fetch-Site') not in (None, 'same-origin'):
                return self._send(403, {'error': 'cross-site request refused'})
            parts = [p for p in urlparse(self.path).path.split('/') if p]
            try:
                if len(parts) == 4 and parts[:2] == ['api', 'run'] and parts[3] in ('pause', 'resume'):
                    path, info = self._run(parts[2])
                    if parts[3] == 'pause':
                        if info['kind'] not in ('raw-scan', 'campaign'):
                            return self._send(400, {'error': 'only raw scans and campaigns pause'})
                        runs.request_pause(path)
                        return self._send(200, {'run': path.name, 'pause_requested': True})
                    length = min(int(self.headers.get('Content-Length') or 0), 4096)
                    body = json.loads(self.rfile.read(length) or b'{}')
                    workers = body.get('workers')
                    threads = body.get('threads', 1)
                    if type(workers) is not int or not 1 <= workers <= 64:
                        return self._send(400, {'error': 'workers must be an integer in [1, 64]'})
                    if type(threads) is not int or not 1 <= threads <= 36 or workers * threads > (os.cpu_count() or 1):
                        return self._send(400, {'error': 'threads must be an integer in [1, 36] with workers x threads '
                                                         'within the logical CPUs'})
                    return self._send(200, state.resume(path, info, workers, threads))
                return self._send(404, {'error': 'not found'})
            except PermissionError as exc:
                return self._send(409, {'error': str(exc)})
            except (runs.RunError, ValueError) as exc:
                return self._send(400, {'error': str(exc)})

    return Handler


def make_server(port, root):
    state = State(root)
    server = ThreadingHTTPServer(('127.0.0.1', port), handler_for(state, port))
    server.state = state
    return server


def serve(port, root):
    if port == 3000:
        raise SystemExit('Port 3000 belongs to the original dashboard; choose another port')
    try:
        server = make_server(port, root)
    except OSError as exc:
        raise SystemExit(f'Port {port} is unavailable ({exc.strerror}); is a dashboard already running?') from None
    print(f'clustering dashboard on http://127.0.0.1:{port}/ (runs root {server.state.root})', file=sys.stderr)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


PAGE = r'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Structure clustering</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{--bg:#0f1115;--panel:#171a21;--line:#262b36;--text:#e6e8ee;--dim:#9aa3b2;--accent:#6aa6ff;--ok:#5ccf8f;--warn:#e8b14b;--bad:#ef6b6b}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--text)}
header{padding:14px 20px;border-bottom:1px solid var(--line);display:flex;gap:16px;align-items:baseline}
header h1{font-size:16px;margin:0}header span{color:var(--dim)}
main{display:grid;grid-template-columns:280px 1fr;min-height:calc(100vh - 50px)}
nav{border-right:1px solid var(--line);padding:10px;overflow:auto}
nav button{display:block;width:100%;text-align:left;background:none;border:1px solid transparent;color:var(--text);padding:8px;border-radius:6px;cursor:pointer}
nav button.sel,nav button:hover{background:var(--panel);border-color:var(--line)}
section{padding:16px 20px;overflow:auto}
.badge{display:inline-block;padding:1px 7px;border-radius:9px;font-size:12px;border:1px solid var(--line);color:var(--dim);margin-left:4px}
.b-complete{color:var(--ok)}.b-paused{color:var(--warn)}.b-failed,.b-incompatible{color:var(--bad)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin:10px 0}
.card{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px}
.card b{display:block;font-size:18px}.card small{color:var(--dim)}
.bar{height:6px;background:var(--line);border-radius:3px;overflow:hidden}.bar i{display:block;height:100%;background:var(--accent)}
table{border-collapse:collapse;width:100%;margin:8px 0 18px}th,td{padding:5px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--dim);font-weight:500;position:sticky;top:0;background:var(--bg)}
td.num{text-align:right;font-variant-numeric:tabular-nums}
.tabs button{background:var(--panel);border:1px solid var(--line);color:var(--text);padding:5px 10px;border-radius:6px;margin-right:4px;cursor:pointer}
.tabs button.sel{border-color:var(--accent)}
.contrib{display:flex;height:10px;width:160px;border-radius:2px;overflow:hidden;background:var(--line)}
.note{color:var(--dim);font-size:12px}.actions button{margin-right:8px;padding:6px 12px;border-radius:6px;border:1px solid var(--line);background:var(--panel);color:var(--text);cursor:pointer}
code{color:var(--dim)}button:disabled{opacity:.35;cursor:default}
</style></head><body>
<header><h1>Structure clustering</h1><span>Bedrock 26.70 · isolated runs only · raw counts are placement possibilities, not terrain-verified predictions</span></header>
<main><nav id="runs"></nav><section id="view"><p class="note">Select a run.</p></section></main>
<script>
const TOKEN="__TOKEN__";const COLORS=["#6aa6ff","#5ccf8f","#e8b14b","#c78bff","#ef6b6b"];
const CATS=["rare","starter","underground","nether","exploration"];let current=null,board="overall",timer=null;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
async function j(u,o){const r=await fetch(u,o);const t=await r.json();if(!r.ok)throw new Error(t.error||r.status);return t}
async function loadRuns(){const rs=await j("/api/runs");document.getElementById("runs").innerHTML=rs.map(r=>
 `<button class="${r.id===current?"sel":""}" onclick="pick('${esc(r.id)}')">${esc(r.id)}<span class="badge">${esc(r.kind)}</span>${r.fixture?'<span class="badge">fixture</span>':""}</button>`).join("")||'<p class="note">No runs under the runs root.</p>'}
function pick(id){current=id;board="overall";history.replaceState(null,"","#run="+encodeURIComponent(id));loadRuns();show()}
function card(t,v,s){return `<div class="card"><small>${esc(t)}</small><b>${esc(v)}</b>${s?`<small>${s}</small>`:""}</div>`}
async function act(kind,campaign){try{let body="{}";if(kind==="resume"){const w=parseInt(prompt("Concurrent workers (1-64)","1"));
 const t=campaign?parseInt(prompt("Native threads per worker (OpenMP builds; workers x threads within the logical CPUs)","17")):1;
 if(!(w>0&&t>0))return;body=JSON.stringify({workers:w,threads:t})}
 await j(`/api/run/${current}/${kind}`,{method:"POST",headers:{"X-Clustering-Token":TOKEN,"Content-Type":"application/json"},body});show()}catch(e){alert(e.message)}}
function contrib(e){if(!e.contributions)return"";return `<div class="contrib" title="${CATS.map(c=>c+": "+e.contributions[c].weighted.toFixed(2)).join(" · ")}">`+
 CATS.map((c,i)=>`<i style="width:${e.contributions[c].weighted*1.6}px;background:${COLORS[i]}"></i>`).join("")+"</div>"}
async function show(){if(!current)return;clearTimeout(timer);const v=document.getElementById("view");let s;
 try{s=await j(`/api/run/${current}`)}catch(e){v.innerHTML=`<p class="b-failed">${esc(e.message)}</p>`;return}
 const st=s.compatibility&&s.compatibility.startsWith("incompatible")?"incompatible":s.status;
 let h=`<h2>${esc(s.run)} <span class="badge b-${esc(st)}">${esc(s.status_note||s.status)}</span>${s.fixture?'<span class="badge">fixture · not production-eligible</span>':""}</h2>
 <p class="note">${esc(s.reason||"")} · ${esc(s.compatibility||"")}${s.writer_active?" · writer active":""}${s.pause_requested?" · pause requested":""}</p>
 <div class="actions"><button onclick="act('pause')" ${s.writer_active?"":"disabled"}>Pause</button><button onclick="act('resume',${s.kind==="campaign"})" ${!s.writer_active&&s.status!=="complete"&&s.compatibility==="compatible"?"":"disabled"}>Resume</button></div>`;
 if(s.kind==="raw-scan"){const c=s.counters;h+=`<div class="cards">${card("Coverage",(100*s.coverage).toFixed(2)+"%",`<div class="bar"><i style="width:${100*s.coverage}%"></i></div>[${s.range[0]}, ${s.range[1]}) cursor ${s.cursor}`)}
 ${card("Layouts",c.inputs.toLocaleString(),"durable (committed)")}${card("Insertions",c.insertions.toLocaleString())}${card("Mode",s.mode,s.profile)}${card("Native flags",esc((s.execution.effective_flags.join("+"))||"scalar"),"requested "+esc(s.execution.requested_flags.join(",")||"none"))}
 ${card("Max commit lag",s.max_commit_lag_seconds.toFixed(2)+" s")}${card("Commits",s.commits)}</div>`;
 if(s.recent_commits.length>1){const a=s.recent_commits[s.recent_commits.length-1],b=s.recent_commits[0];const dt=(new Date(b.at)-new Date(a.at))/1000;
  h+=`<p class="note">Recent throughput ≈ ${dt>0?((b.cursor-a.cursor)/dt).toFixed(0):"–"} layouts/s over the last ${s.recent_commits.length} commits (${b.workers} workers).</p>`}
 h+=`<div class="tabs">${["overall",...CATS].map(b=>`<button class="${b===board?"sel":""}" onclick="board='${b}';show()">${b} (${s.board_sizes[b]}/${s.capacity[b]})</button>`).join("")}</div>`;
 const rows=await j(`/api/run/${current}/board/${board}?limit=100`);
 h+=`<table><tr><th>#</th><th>low32</th><th>center</th>${board==="overall"?"<th>score</th><th>passed</th><th>votes</th><th>weighted contributions</th>":"<th>key</th><th>counts</th>"}<th>distance</th><th>slots (P,H,I,J)</th><th>city group</th></tr>`+
 rows.map(e=>`<tr><td class="num">${e.rank}</td><td><code>${e.low32}</code></td><td>${e.x}, ${e.z}</td>`+(board==="overall"?
 `<td class="num">${e.score.toFixed(3)}</td><td class="num">${e.passed}/5</td><td class="num">${e.votes}</td><td>${contrib(e)}</td>`:
 `<td class="num">${e.counts.votes} votes</td><td>${Object.entries(e.counts.counts).map(([k,n])=>k+" "+n).join(", ")}</td>`)+
 `<td class="num">${e.distance}</td><td>${e.alloc.join(",")} <span class="note">of ${e.opportunities.shared_slots} shared</span></td><td><code>${e.city_pattern_size?e.city_pattern:"–"}</code></td></tr>`).join("")+"</table>";
 const hist=await j(`/api/run/${current}/history?board=${board}&limit=40`);
 h+=`<h3>History · ${board}</h3><table><tr><th>seq</th><th>event</th><th>index</th><th>low32</th><th>old → new ref</th><th>deciding field</th></tr>`+
 hist.map(e=>`<tr><td class="num">${e.seq}</td><td>${e.kind}</td><td class="num">${e.index}</td><td><code>${e.low32}</code></td><td>${e.old_ref??"–"} → ${e.new_ref??"–"}</td><td>${esc(e.deciding)}</td></tr>`).join("")+"</table>";
 if(s.export&&s.export.controls){h+=`<h3>Control sample (${s.export.controls.length} lowest hashes, best center without the gate)</h3><table><tr><th>hash</th><th>low32</th><th>center</th><th>score</th><th>passed</th></tr>`+
  s.export.controls.slice(0,100).map(e=>`<tr><td><code>${e.hash}</code></td><td><code>${e.low32}</code></td><td>${e.x}, ${e.z}</td><td class="num">${e.score.toFixed(3)}</td><td class="num">${e.passed}/5</td></tr>`).join("")+"</table>";
  const d=s.export.diversity;h+=`<h3>Diversity</h3><table><tr><th>board</th><th>distinct low32</th><th>city groups</th><th>largest</th><th>repeated</th></tr>`+
  Object.entries(d.boards).map(([b,x])=>`<tr><td>${b}</td><td class="num">${x.distinct_low32}</td><td class="num">${x.city_groups}</td><td class="num">${x.largest_group}</td><td class="num">${x.repeated_groups}</td></tr>`).join("")+"</table>"}
 else if(s.export&&s.export.stale){h+=`<p class="b-paused">Export: ${esc(s.export.stale)}</p>`}}
 else if(s.kind==="campaign"){h+=`<div class="cards">${card("Round",s.round+" of "+s.rounds.length)}${card("Full seeds",s.evaluated_full_seeds.toLocaleString(),"of "+s.planned_full_seeds.total.toLocaleString()+" planned")}
 ${card("Qualifying",s.qualifying_results.toLocaleString(),s.evaluator==="synthetic"?"synthetic test-only evaluator":"predicted by the full 26.70 predictor")}${card("Polish",s.polish,s.polished+" finalists")}
 ${card("Evaluator",s.evaluator,s.last_execution?`last run ${s.last_execution.workers} × ${s.last_execution.threads} threads (${esc(s.last_execution.pool)})`:"not run yet")}</div>`;
 for(const r of s.rounds){h+=`<h3>Round ${r.round} · ordinals [${r.range[0].toLocaleString()}, ${r.range[1].toLocaleString()})${r.next_cohort_size?" · top "+r.next_cohort_size+" advance":""}</h3>
 <table><tr><th>unit</th><th>low32</th><th>labels</th><th>coverage</th><th>qualifying (all rounds)</th><th>decision</th></tr>`+r.units.map(u=>{const d=r.decision&&r.decision.ranked.find(x=>x.pos===u.pos);
 return `<tr><td class="num">${u.pos}</td><td><code>${u.low32??"permutation"}</code></td><td>${u.labels.map(l=>esc(l.board?l.board+"#"+l.rank:l.arm||"")).join(" ")}</td>
 <td><div class="bar"><i style="width:${100*u.covered/u.of}%"></i></div>${u.covered.toLocaleString()} / ${u.of.toLocaleString()}</td><td class="num">${u.qualifying_all_rounds}</td>
 <td>${d?`rank ${d.rank} · ${d.promoted?"promoted":"eliminated"} · best ${d.metrics.best_score}${d.boundary_field?" · decided by "+d.boundary_field:""}`:"–"}</td></tr>`}).join("")+"</table>"}
 h+=`<h3>Combined leaderboard (conventional comparator, pre-polish)</h3><table><tr><th>#</th><th>seed</th><th>score</th><th>center</th></tr>`+
 s.leaderboard_top20.map((r,i)=>`<tr><td class="num">${i+1}</td><td><code>${esc(r.seed)}</code></td><td class="num">${r.anchors[0].baseline_score_observed}</td><td>${r.anchors[0].evaluation_center}</td></tr>`).join("")+"</table>"}
 v.innerHTML=h;if(s.writer_active)timer=setTimeout(show,3000)}
{const m=location.hash.match(/^#run=([a-z0-9._-]+)$/);if(m){current=m[1];show()}}loadRuns();
</script></body></html>
'''
