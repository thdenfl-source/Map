#!/usr/bin/env python3
"""eAIP 차트(PDF) 자동 수집 — GitHub Actions(.github/workflows/chart.yml)가 돌린다.

무엇을 받는가
  항공정보통합관리(aim.koca.go.kr) eAIP 의 비행장 페이지(AD 2 · 공개 비행장 19곳)
  AD 2.24 '비행장 관련 차트' 표에 걸린 PDF(비행장도 · 주기장도 · SID · STAR · 계기접근 ·
  시계접근 · 장애물 …)와, 목차에 ENR 6(항로 차트) 페이지가 있으면 거기 걸린 PDF 를 받는다.
  AIM 에서 받는 AIRAC ZIP 과 같은 이름으로 둔다 — 'AD/RKSS/(2-1) AD CHART.pdf'.
  앱(shinesong · Flightsimulator 의 CHART 화면 '🔄 차트 갱신')이 charts.json 을 먼저 읽고
  바뀐 PDF 만 raw.githubusercontent.com(CORS 허용)에서 받아 기기에 넣는다.

어느 판을 받는가
  aip_scrape.py 와 같다 — 판 목록(history)에서 오늘(UTC) 이전에 발효한 가장 새 AIRAC.
  표의 각 PDF 주소에는 그 차트가 마지막으로 바뀐 판 날짜가 들어 있다
  (…/Package/2026-04-02/pdf/AD/RKSS/(2-40) VISUAL APCH CHART.pdf). 이 주소를 차트의 '판(ver)'으로 쓴다.

사이트 부담
  · 앞 자료(--prev)가 같은 AIRAC 이고 하루 안에 만든 것이면 판 목록 한 번만 보고 끝낸다(종료 코드 3).
  · 그 밖에는 목차 1 · 비행장 19 · ENR 6 몇 장을 보고, 주소(판)가 바뀐 PDF 만 받는다.
    안 바뀐 PDF 는 앞 가지(--prev-dir)의 파일을 그대로 옮긴다. 요청 사이 2초를 쉰다.
  · 받지 못한 PDF 는 앞 판 파일이 있으면 그것을 남긴다(빈칸으로 만들지 않는다).

출력
  --out 폴더에 charts.json 과 PDF 들. charts.json:
  { "format": 1, "published": "2026-11-25", "generated": "…Z", "source": "aim.koca.go.kr",
    "airac": { "eff": "2026-11-25", "next": "2026-12-23" },
    "charts": [ { "icao": "RKSS", "num": "2-1", "name": "AD CHART",
                  "file": "AD/RKSS/(2-1) AD CHART.pdf",
                  "src": "/eaipPub/Package/2026-09-30-AIRAC/pdf/AD/RKSS/(2-1) AD CHART.pdf",
                  "ver": "2026-09-30-AIRAC", "size": 123456, "sha1": "…" }, … ],
    "status": { "pages": "ok 19/19", "charts": 270, "fetched": 12, "kept": 258, "failed": 0, … } }
  종료 코드: 0 올려도 됨 · 2 쓸 만하지 않음(올리지 않는다) · 3 바뀐 것 없음
"""
import datetime as dt
import hashlib
import html as htmlmod
import json
import os
import re
import shutil
import sys
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import aip_scrape as A  # noqa: E402  — 같은 받기(Client) · 판 고르기를 쓴다

ROOT = A.ROOT
FRESH_HOURS = 20       # 같은 AIRAC 이면 이만큼 안에는 다시 보지 않는다(하루 한 번 깬다)
MAX_BYTES = 95 * 1024 * 1024   # GitHub 한 파일 한계(100MB) 아래
SAFE_NAME = re.compile(r'[\\:*?"<>|\x00-\x1f]')

PDF_HREF = re.compile(r'href\s*=\s*"([^"]+?\.pdf)"', re.I)


# ── 표에서 PDF 주소 고르기 ─────────────────────────────────────────────
def _path_of(href):
    """'http://aim.koca.go.kr/eaipPub/…pdf' · '/eaipPub/…pdf' → '/eaipPub/…pdf'(사이트 안 경로). 다른 꼴은 None."""
    h = htmlmod.unescape(href).strip()
    h = urllib.parse.unquote(h)
    m = re.search(r"(/eaipPub/Package/[^?#]+\.pdf)$", h, re.I)
    return m.group(1) if m else None


def _num_name(fname):
    """'(2-1) AD CHART.pdf' → ('2-1', 'AD CHART'). 괄호 번호가 없으면 None."""
    base = re.sub(r"\.pdf$", "", fname, flags=re.I).strip()
    m = re.match(r"^\(\s*([^)]+?)\s*\)\s*(.*)$", base)
    if not m:
        return None
    return m.group(1), (m.group(2).strip() or base)


def ad_charts(html, icao):
    """비행장 페이지에서 그 비행장 차트 PDF 들 — 번호마다 하나(먼저 나온 것)."""
    out, seen = [], set()
    for href in PDF_HREF.findall(html or ""):
        p = _path_of(href)
        if not p:
            continue
        m = re.search(r"/Package/([^/]+)/pdf/AD/([A-Z]{4})/([^/]+)$", p)
        if not m or m.group(2) != icao:
            continue
        nn = _num_name(m.group(3))
        if not nn or nn[0] in seen:
            continue
        seen.add(nn[0])
        fname = SAFE_NAME.sub("_", m.group(3))
        out.append({"icao": icao, "num": nn[0], "name": nn[1],
                    "file": f"AD/{icao}/{fname}", "src": p, "ver": m.group(1)})
    return out


def menu_enr6(menu_html):
    """목차에서 ENR 6(항로 차트) 페이지 이름들 — 'KR-ENR-6-en-GB.html' · 'KR-ENR-6.1-en-GB.html' …"""
    return sorted(set(re.findall(r"(KR-ENR-6(?:\.\d+)*-en-GB\.html)", menu_html or "")))


def enr_charts(html):
    """ENR 6 페이지에서 항로 차트 PDF 들 — 'ENR/(ENR 6-1) …pdf' 로 둔다."""
    out, seen = [], set()
    for href in PDF_HREF.findall(html or ""):
        p = _path_of(href)
        if not p:
            continue
        m = re.search(r"/Package/([^/]+)/pdf/ENR[^/]*/(?:[^/]+/)*([^/]+)$", p)
        if not m:
            continue
        fname = SAFE_NAME.sub("_", m.group(2))
        nn = _num_name(fname)
        num, name = nn if nn else (re.sub(r"\.pdf$", "", fname, flags=re.I)[:24], re.sub(r"\.pdf$", "", fname, flags=re.I))
        if num in seen:
            continue
        seen.add(num)
        out.append({"icao": "ENRT", "num": num, "name": name,
                    "file": f"ENR/{fname}", "src": p, "ver": m.group(1)})
    return out


# ── 받기 ──────────────────────────────────────────────────────────────
def get_bytes(cli, path):
    """Client 와 같은 host 순서 · 쉼으로 바이너리를 받는다."""
    if cli.n and cli.pause:
        time.sleep(cli.pause)
    cli.n += 1
    q = urllib.parse.quote(path, safe="/()-._,~")
    err = None
    for b in ([cli.base] if cli.base else list(A.HOSTS)):
        try:
            body = cli.open(b + q)
            cli.base = b
            return body
        except Exception as e:  # noqa: BLE001
            err = e
    raise err


def _sha1(b):
    return hashlib.sha1(b).hexdigest()


def list_charts(cli, base):
    """목차 → 비행장 페이지들 → 차트 목록. (charts, status)"""
    menu = cli.get(f"{base}/KR-menu-en-GB.html")
    ads = A.menu_aerodromes(menu)
    charts, fail = [], []
    for icao in ads:
        try:
            charts += ad_charts(cli.get(f"{base}/KR-AD-2.{icao}-en-GB.html"), icao)
        except Exception as e:  # noqa: BLE001
            fail.append(f"{icao}:{type(e).__name__}")
    st = {"pages": f"ok {len(ads) - len(fail)}/{len(ads)}" + (f" ({', '.join(fail)})" if fail else "")}
    enr = []
    for pg in menu_enr6(menu):
        try:
            enr += enr_charts(cli.get(f"{base}/{pg}"))
        except Exception as e:  # noqa: BLE001
            st.setdefault("enr", []).append(f"{pg}:{type(e).__name__}")
    seen = {c["file"] for c in charts}
    charts += [c for c in enr if c["file"] not in seen]
    st["enr6"] = len(enr)
    return charts, st, len(ads), len(ads) - len(fail)


def scrape(cli, today, out_dir, prev=None, prev_dir=None, now=None, force=False, progress=None):
    """차트 목록을 만들고 PDF 를 out_dir 에 모은다. 바뀐 것이 없으면 (None, eff).
    progress(dict) — 진행 상황(앱 '🔄 차트 갱신' 이 'chart-status' 가지로 본다):
      state 'listing' → 'fetching'(total · done · need · fetched · failed · bytes · eta_s)"""
    say = progress or (lambda d: None)
    say({"state": "listing"})
    hist = cli.get(f"{ROOT}/history-en-GB.html")
    eff, nxt = A.pick_airac(hist, today)
    if not eff:
        raise RuntimeError("판 목록에서 발효한 AIRAC 을 찾지 못했다")
    now = now or dt.datetime.now(dt.timezone.utc)
    if prev and not force and prev.get("published") == eff:
        try:
            g = dt.datetime.strptime(prev.get("generated", ""), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
            if (now - g).total_seconds() < FRESH_HOURS * 3600:
                return None, eff
        except ValueError:
            pass
    base = f"{ROOT}/{eff}-AIRAC/html/eAIP"
    say({"state": "listing", "published": eff})
    charts, status, n_ads, n_ok = list_charts(cli, base)

    old = {}
    for c in (prev or {}).get("charts", []):
        old[(c.get("icao"), c.get("num"))] = c

    def _same(c):
        o = old.get((c["icao"], c["num"]))
        return bool(o and o.get("src") == c["src"] and prev_dir and os.path.isfile(os.path.join(prev_dir, o["file"])))
    need = sum(1 for c in charts if not _same(c))         # 새로 받아야 하는 것(남은 시간을 셈한다)
    os.makedirs(out_dir, exist_ok=True)
    done, fetched, kept, failed, fails, nbytes = [], 0, 0, 0, [], 0
    t0 = time.monotonic()

    def tell(i):
        tried = fetched + failed
        per = (time.monotonic() - t0) / tried if tried else (cli.pause + 1.0)
        say({"state": "fetching", "published": eff, "total": len(charts), "done": i, "need": need,
             "fetched": fetched, "failed": failed, "bytes": nbytes, "eta_s": int(max(0, need - tried) * per)})

    tell(0)
    for i, c in enumerate(charts):
        if i and i % 5 == 0:
            tell(i)
        o = old.get((c["icao"], c["num"]))
        dst = os.path.join(out_dir, c["file"])
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        src_prev = os.path.join(prev_dir, o["file"]) if (o and prev_dir) else None
        if o and o.get("src") == c["src"] and src_prev and os.path.isfile(src_prev):
            shutil.copyfile(src_prev, dst)                 # 안 바뀜 — 앞 파일을 그대로(같은 내용 · 같은 git blob)
            done.append({**c, "size": o.get("size"), "sha1": o.get("sha1")})
            kept += 1
            continue
        try:
            b = get_bytes(cli, c["src"])
            if not b.startswith(b"%PDF"):
                raise ValueError("PDF 아님")
            if len(b) > MAX_BYTES:
                raise ValueError("너무 큼")
            with open(dst, "wb") as f:
                f.write(b)
            done.append({**c, "size": len(b), "sha1": _sha1(b)})
            fetched += 1
            nbytes += len(b)
        except Exception as e:  # noqa: BLE001
            failed += 1
            fails.append(f"{c['icao']} ({c['num']}):{type(e).__name__}")
            if src_prev and os.path.isfile(src_prev):          # 앞 판 파일이라도 남긴다
                if o["file"] != c["file"]:
                    dst = os.path.join(out_dir, o["file"])
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(src_prev, dst)
                done.append({**o, "stale": True})
    status.update({"charts": len(done), "fetched": fetched, "kept": kept, "failed": failed,
                   "aerodromes": n_ads, "aerodromes_ok": n_ok, "requests": cli.n})
    if fails:
        status["fail"] = fails[:20]
    out = {"format": 1, "published": eff, "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
           "source": "aim.koca.go.kr", "airac": {"eff": eff, "next": nxt},
           "charts": done, "status": status}
    with open(os.path.join(out_dir, "charts.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    return out, eff


def write_progress(path, d):
    """진행 상황을 한 번에 갈아 끼운다(반쯤 쓴 파일을 올리지 않게)."""
    d = {**d, "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def good_enough(d):
    """올려도 되는가 — 비행장 절반 이상에서 차트를 찾고, 차트 40개 이상 · 받기 실패 1/5 미만일 때만."""
    try:
        s = d["status"]
        icaos = {c["icao"] for c in d["charts"] if c["icao"] != "ENRT"}
        return (s["aerodromes"] >= 5 and len(icaos) * 2 >= s["aerodromes"]
                and len(d["charts"]) >= 40 and s["failed"] * 5 < max(1, len(d["charts"])))
    except Exception:  # noqa: BLE001
        return False


def main(argv):
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev", help="앞 charts.json")
    ap.add_argument("--prev-dir", help="앞 'chart-data' 가지를 풀어 둔 폴더")
    ap.add_argument("--out", required=True, help="새 charts.json · PDF 를 둘 폴더")
    ap.add_argument("--force", action="store_true", help="같은 판이어도 다시 본다")
    ap.add_argument("--progress", help="진행 상황을 적을 JSON 파일(chart_run.sh 가 'chart-status' 가지로 올린다)")
    a = ap.parse_args(argv[1:])
    prev = None
    if a.prev:
        try:
            with open(a.prev, encoding="utf-8") as f:
                prev = json.load(f)
        except Exception:  # noqa: BLE001
            prev = None
    today = dt.datetime.now(dt.timezone.utc).date()
    out, eff = scrape(A.Client(), today, a.out, prev, a.prev_dir, force=a.force,
                      progress=(lambda d: write_progress(a.progress, d)) if a.progress else None)
    if out is None:
        print(f"AIRAC {eff} — 앞 자료가 같은 판이고 새것이다. 보지 않는다.", file=sys.stderr)
        return 3
    print(json.dumps(out["status"], ensure_ascii=False), file=sys.stderr)
    return 0 if good_enough(out) else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
