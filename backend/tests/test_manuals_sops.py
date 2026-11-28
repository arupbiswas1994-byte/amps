# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Manuals (sibling of Drawings) and SOPs (sibling of Checksheets): upload/edit/
retract, line scoping, viewer is read-only, SOP draft → approve → print, the
fork-on-edit version chain, the checksheet → SOP link, and a neutral demo seed."""
import re
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api import auth
from app.db import SessionLocal, init_db
from app.main import app
from app.models import (Asset, AssetClass, ChecksheetFormat, ChecksheetStatus, Criticality, Location,
                        LocationKind, User, UserRole)

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _pdf():
    return PDF + uuid.uuid4().hex.encode()   # unique bytes, so the sha256 dedup never trips across tests


@pytest.fixture
def env(monkeypatch):
    """Two lines (A, B), one VCB asset on each, and users: admin (unscoped),
    a technician + a viewer on line A, a technician on line B."""
    init_db()
    monkeypatch.setattr(auth, "AUTH_ON", True)
    auth.ensure_admin()
    tag = uuid.uuid4().hex[:6]
    with SessionLocal() as db:
        cls = AssetClass(name=f"MS VCB {tag}")
        db.add(cls); db.flush()
        out = {"cls": cls.name, "tag": tag}
        for ln in ("A", "B"):
            site = Location(name=f"MS {ln} {tag}", kind=LocationKind.SITE)
            db.add(site); db.flush()
            stn = Location(name=f"MS {ln} yard {tag}", kind=LocationKind.STATION, parent_id=site.id)
            db.add(stn); db.flush()
            db.add(Asset(code=f"{ln}{tag}-VCB-01", name="VCB", asset_class_id=cls.id, location_id=stn.id,
                         line_id=site.id, criticality=Criticality.A))
            out[ln] = site.id
        db.add_all([
            User(username=f"tech_a_{tag}", full_name="Tech A", role=UserRole.TECHNICIAN,
                 password_hash=auth.hash_password("x"), line_id=out["A"]),
            User(username=f"view_a_{tag}", full_name="View A", role=UserRole.VIEWER,
                 password_hash=auth.hash_password("x"), line_id=out["A"]),
            User(username=f"tech_b_{tag}", full_name="Tech B", role=UserRole.TECHNICIAN,
                 password_hash=auth.hash_password("x"), line_id=out["B"]),
        ])
        db.commit()

    def client(name):
        c = TestClient(app)
        c.cookies.set(auth.COOKIE, auth.make_token(name))
        return c
    out.update(admin=client("admin"), tech_a=client(f"tech_a_{tag}"), view_a=client(f"view_a_{tag}"),
               tech_b=client(f"tech_b_{tag}"))
    return out


def _upload(c, title, **kw):
    data = {"title": title, "mtype": "O&M manual", **kw}
    return c.post("/api/manuals", data=data, files={"file": ("m.pdf", _pdf(), "application/pdf")})


# ---- manuals ---------------------------------------------------------------

def test_manual_upload_list_file_edit_retract(env):
    c = env["tech_a"]
    r = _upload(c, "VCB O&M", asset_class=env["cls"], make="Kestrel")
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["source"] == "upload" and m["ext"] == "pdf" and m["on_server"] and m["line_id"] == env["A"]
    assert any(x["id"] == m["id"] for x in c.get("/api/manuals").json()["manuals"])
    f = c.get(f"/api/manuals/{m['id']}/file")
    assert f.status_code == 200 and f.content.startswith(b"%PDF") and f.headers["content-type"] == "application/pdf"
    detail = c.get(f"/api/manuals/{m['id']}").json()
    assert [a["code"] for a in detail["linked"]] == [f"A{env['tag']}-VCB-01"]   # class match, in scope only
    r = c.put(f"/api/manuals/{m['id']}", json={"title": "VCB O&M rev", "asset_codes": "A*-VCB-*"})
    assert r.status_code == 200 and r.json()["title"] == "VCB O&M rev" and r.json()["asset_class"] is None
    assert c.delete(f"/api/manuals/{m['id']}").status_code == 200
    assert c.get(f"/api/manuals/{m['id']}").status_code == 404
    assert all(x["id"] != m["id"] for x in c.get("/api/manuals").json()["manuals"])


def test_manual_upload_rejects_bad_type_and_duplicates(env):
    c = env["tech_a"]
    assert c.post("/api/manuals", data={"title": "x"},
                  files={"file": ("x.exe", b"MZ", "application/octet-stream")}).status_code == 422
    body = _pdf()
    one = c.post("/api/manuals", data={"title": "one"}, files={"file": ("a.pdf", body, "application/pdf")})
    assert one.status_code == 201
    two = c.post("/api/manuals", data={"title": "two"}, files={"file": ("b.pdf", body, "application/pdf")})
    assert two.status_code == 409


def test_manual_for_asset_and_ai_list(env):
    c = env["tech_a"]
    m = _upload(c, "Code-pattern manual", asset_codes=f"A{env['tag']}-VCB-*").json()
    rows = c.get("/api/manuals/for-asset", params={"code": f"A{env['tag']}-VCB-01"}).json()
    assert [x["id"] for x in rows] == [m["id"]]
    assert c.get("/api/manuals/for-asset", params={"code": "NO-SUCH"}).json() == []
    assert f"manual:{m['id']}" in {x["id"] for x in c.get("/api/manuals/ai").json()}


def test_manual_line_scoping(env):
    m = _upload(env["tech_a"], "Line A only").json()
    b = env["tech_b"]
    assert b.get(f"/api/manuals/{m['id']}").status_code == 404
    assert b.get(f"/api/manuals/{m['id']}/file").status_code == 404
    assert all(x["id"] != m["id"] for x in b.get("/api/manuals").json()["manuals"])
    assert b.put(f"/api/manuals/{m['id']}", json={"title": "hijack"}).status_code == 404
    assert b.delete(f"/api/manuals/{m['id']}").status_code == 404
    # admin (no line) sees everything; viewer on line A reads it
    assert env["admin"].get(f"/api/manuals/{m['id']}").status_code == 200
    assert env["view_a"].get(f"/api/manuals/{m['id']}").status_code == 200


def test_viewer_cannot_write_manuals(env):
    v = env["view_a"]
    assert _upload(v, "nope").status_code == 403
    m = _upload(env["tech_a"], "readable").json()
    assert v.put(f"/api/manuals/{m['id']}", json={"title": "x"}).status_code == 403
    assert v.delete(f"/api/manuals/{m['id']}").status_code == 403


def test_manuals_need_sign_in_when_auth_on(env):
    assert TestClient(app).get("/api/manuals").status_code == 401


# ---- SOPs ------------------------------------------------------------------

def _sop(env, **kw):
    body = {"title": "VCB racking", "number": f"SOP-{env['tag']}", "asset_class": env["cls"],
            "safety": ["LOTO", "Arc-rated PPE"], "tools": ["Racking handle"],
            "steps": [{"text": "Open the breaker"}, {"text": "Rack to TEST", "note": "do not force"}],
            **kw}
    return body


def test_sop_draft_approve_print(env):
    t, a = env["tech_a"], env["admin"]
    man = _upload(t, "VCB manual").json()
    r = t.post("/api/sops", json=_sop(env, refs=[{"kind": "manual", "id": str(man["id"])}]))
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["status"] == "draft" and s["version"] == 1 and s["line_id"] == env["A"]
    assert s["refs"][0]["label"] == "VCB manual"
    # a draft is hidden from viewers and from the published list
    assert env["view_a"].get(f"/api/sops/{s['id']}").status_code == 404
    assert t.post(f"/api/sops/{s['id']}/approve", json={}).status_code == 403   # technician can't approve
    r = a.post(f"/api/sops/{s['id']}/approve", json={"effective_date": "2026-12-01"})
    assert r.status_code == 200 and r.json()["status"] == "published"
    assert r.json()["effective_date"] == "2026-12-01" and r.json()["approved_by"] == "admin"
    v = env["view_a"]
    assert v.get(f"/api/sops/{s['id']}").status_code == 200
    p = v.get(f"/api/sops/{s['id']}/print")
    assert p.status_code == 200 and "text/html" in p.headers["content-type"]
    html = p.text
    assert "Open the breaker" in html and "Rack to TEST" in html and "do not force" in html
    assert "LOTO" in html and "VCB manual" in html and "Done" in html and "DRAFT</div>" not in html
    assert [x["id"] for x in v.get("/api/sops/for-asset", params={"code": f"A{env['tag']}-VCB-01"}).json()] == [s["id"]]
    assert f"sop:{s['id']}" in {x["id"] for x in v.get("/api/sops/ai").json()}
    hist = [h["action"] for h in t.get(f"/api/sops/{s['id']}/history").json()]
    assert "created" in hist and "approved" in hist


def test_sop_print_escapes_and_marks_draft(env):
    t = env["tech_a"]
    s = t.post("/api/sops", json=_sop(env, title="<script>x</script>")).json()
    html = t.get(f"/api/sops/{s['id']}/print").text
    assert "<script>x</script>" not in html and "&lt;script&gt;" in html
    assert "DRAFT</div>" in html


def test_sop_edit_published_forks_new_version(env):
    t, a = env["tech_a"], env["admin"]
    s = t.post("/api/sops", json=_sop(env)).json()
    assert t.put(f"/api/sops/{s['id']}", json=_sop(env, title="VCB racking (edited)")).json()["id"] == s["id"]
    a.post(f"/api/sops/{s['id']}/approve", json={})
    v2 = t.put(f"/api/sops/{s['id']}", json=_sop(env, title="VCB racking v2")).json()
    assert v2["id"] != s["id"] and v2["version"] == 2 and v2["slug"] == s["slug"] and v2["status"] == "draft"
    assert t.put(f"/api/sops/{s['id']}", json=_sop(env)).status_code == 409   # one draft at a time
    a.post(f"/api/sops/{v2['id']}/approve", json={})
    assert t.get(f"/api/sops/{s['id']}").json()["status"] == "archived"
    pub = [x for x in env["view_a"].get("/api/sops").json() if x["slug"] == s["slug"]]
    assert [x["version"] for x in pub] == [2]


def test_sop_scoping_and_viewer_read_only(env):
    t, v, b = env["tech_a"], env["view_a"], env["tech_b"]
    s = t.post("/api/sops", json=_sop(env)).json()
    env["admin"].post(f"/api/sops/{s['id']}/approve", json={})
    assert b.get(f"/api/sops/{s['id']}").status_code == 404
    assert all(x["id"] != s["id"] for x in b.get("/api/sops").json())
    assert v.post("/api/sops", json=_sop(env)).status_code == 403
    assert v.put(f"/api/sops/{s['id']}", json=_sop(env)).status_code == 403
    assert v.delete(f"/api/sops/{s['id']}").status_code == 403
    assert v.put(f"/api/sops/{s['id']}/checksheets", json={"format_ids": []}).status_code == 403
    assert v.post(f"/api/sops/{s['id']}/approve", json={}).status_code == 403


def test_sop_delete_draft_withdraws_published(env):
    t = env["tech_a"]
    d = t.post("/api/sops", json=_sop(env)).json()
    assert t.delete(f"/api/sops/{d['id']}").status_code == 200
    assert t.get(f"/api/sops/{d['id']}").status_code == 404
    p = t.post("/api/sops", json=_sop(env, number=f"SOP2-{env['tag']}")).json()
    env["admin"].post(f"/api/sops/{p['id']}/approve", json={})
    t.delete(f"/api/sops/{p['id']}")
    assert t.get(f"/api/sops/{p['id']}").json()["status"] == "archived"


def test_approve_needs_steps(env):
    s = env["tech_a"].post("/api/sops", json=_sop(env, steps=[])).json()
    assert env["admin"].post(f"/api/sops/{s['id']}/approve", json={}).status_code == 422


def test_checksheet_links_its_sop(env):
    t, a = env["tech_a"], env["admin"]
    s = t.post("/api/sops", json=_sop(env)).json()
    a.post(f"/api/sops/{s['id']}/approve", json={})
    with SessionLocal() as db:
        f = ChecksheetFormat(slug=f"ms-{env['tag']}", grp="HT", label=f"MS {env['tag']}", title="MS",
                             items_json='["Check"]', version=1, status=ChecksheetStatus.PUBLISHED,
                             line_id=env["A"], created_by="t")
        db.add(f); db.commit(); fid = f.id
    r = t.put(f"/api/sops/{s['id']}/checksheets", json={"format_ids": [fid]})
    assert r.status_code == 200 and [x["id"] for x in r.json()] == [fid]
    fmt = a.get(f"/api/checksheets/formats/{fid}").json()
    assert fmt["sop_slug"] == s["slug"]
    assert [x["id"] for x in t.get(f"/api/sops/{s['id']}").json()["checksheets"]] == [fid]
    assert f"MS {env['tag']}" in t.get(f"/api/sops/{s['id']}/print").text
    # editing the published format without sop_slug keeps the link on the fork
    body = {"label": fmt["label"], "title": "MS", "items": [{"activity": "Check"}]}
    nf = t.put(f"/api/checksheets/formats/{fid}", json=body).json()
    assert nf["id"] != fid and nf["sop_slug"] == s["slug"]
    nf2 = t.put(f"/api/checksheets/formats/{nf['id']}", json={**body, "sop_slug": None}).json()
    assert nf2["sop_slug"] is None
    assert t.put(f"/api/sops/{s['id']}/checksheets", json={"format_ids": []}).json() == []


# ---- demo seed -------------------------------------------------------------

BANNED = re.compile(r"metro|kmrcl|green line|kolkata|railway|\brail\b|station|esplanade|howrah|sealdah", re.I)


def test_demo_docs_are_neutral():
    import seed_docs
    root = Path(seed_docs.__file__).resolve().parent.parent
    src = Path(seed_docs.__file__).read_text() + (root / "scripts" / "make_demo_manuals.py").read_text()
    hits = [m.group(0) for m in BANNED.finditer(src)]
    assert not hits, hits
    for f, *_ in seed_docs.MANUALS:
        assert (seed_docs.DEMO_DIR / f).read_bytes().startswith(b"%PDF")
    assert 4 <= len(seed_docs.SOPS) <= 6


def test_demo_docs_seed_is_idempotent_and_links(monkeypatch):
    import seed_docs
    init_db()
    with SessionLocal() as db:
        if not db.query(Location).filter_by(name=seed_docs.DEMO_SITE, kind=LocationKind.SITE).first():
            db.add(Location(name=seed_docs.DEMO_SITE, kind=LocationKind.SITE))
            db.commit()
    seed_docs.add_docs()
    seed_docs.add_docs()   # second run adds nothing
    from app.models import Manual, Sop
    with SessionLocal() as db:
        assert db.query(Manual).filter(Manual.stored_name.like("demo/%")).count() == len(seed_docs.MANUALS)
        sops = db.query(Sop).filter(Sop.slug.in_([s[0] for s in seed_docs.SOPS])).all()
        assert len(sops) == len(seed_docs.SOPS) and all(s.status == "published" for s in sops)
        linked = {f.label: f.sop_slug for f in db.query(ChecksheetFormat).filter(ChecksheetFormat.sop_slug.isnot(None))}
    if "33KV VCB" in linked:
        assert linked["33KV VCB"] == "sop-el-001-vcb-racking"
    c = TestClient(app)   # AUTH off: open admin
    m = c.get("/api/manuals").json()["manuals"]
    demo = next(x for x in m if x["file"] == "ht-vcb-om-manual.pdf")
    assert demo["on_server"] and c.get(f"/api/manuals/{demo['id']}/file").content.startswith(b"%PDF")


# ---- generated SOPs (app/sop_gen.py), PDF, drive-sourced manuals -----------

def _format(env, line="A", **kw):
    items = kw.pop("items", [{"activity": "Check the VCB contacts for wear.", "freqs": ["Monthly"]},
                             {"activity": "Measure insulation resistance.", "freqs": ["Yearly"]},
                             {"activity": "Clean the panel.", "freqs": ["Monthly"]}])
    with SessionLocal() as db:
        f = ChecksheetFormat(slug=f"gen-{env['tag']}-{uuid.uuid4().hex[:4]}", grp="HT", label=f"33KV VCB {env['tag']}",
                             title="33 KV SWITCHGEAR PANEL/VCB MAINTENANCE", asset_class=env["cls"],
                             items_json=__import__("json").dumps(items), version=1,
                             status=ChecksheetStatus.PUBLISHED, line_id=env[line], created_by="t", **kw)
        db.add(f); db.commit()
        return f.id


def test_generator_drafts_steps_safety_and_refs(env):
    from app import sop_gen
    from app.models import ChecksheetFormat as CF
    fid = _format(env)
    with SessionLocal() as db:
        f = db.get(CF, fid)
        pool = [{"id": 7, "title": "HT VCB O&M manual", "system": "HT", "asset_class": env["cls"], "ext": "pdf"},
                {"id": 8, "title": "Escalator handbook", "system": "E&M", "asset_class": "Escalator", "ext": "pdf"}]
        d = sop_gen.draft(f, pool)
    assert d["slug"] == sop_gen.sop_slug(f) and d["number"].startswith("SOP-HT-")
    assert d["title"].endswith("— procedure") and "Scope:" in d["purpose"]
    texts = [s["text"] for s in d["steps"]]
    # the checksheet's items, in order, between the isolation step and the restore/record steps
    i = [next(k for k, t in enumerate(texts) if a in t) for a in ("contacts", "insulation", "Clean the panel")]
    assert i == sorted(i) and i[0] > 0 and len(texts) > i[-1] + 1
    assert any("Accept:" in (s.get("note") or "") for s in d["steps"])
    assert any("permit" in x.lower() for x in d["safety"]) and d["tools"]
    refs = [r for r in d["refs"] if r["kind"] == "manual"]
    assert [r["id"] for r in refs] == ["7"]   # same class, not the escalator


def test_from_checksheet_links_and_is_idempotent(env):
    t, v, b = env["tech_a"], env["view_a"], env["tech_b"]
    fid = _format(env)
    assert v.post(f"/api/sops/from-checksheet/{fid}").status_code == 403
    assert b.post(f"/api/sops/from-checksheet/{fid}").status_code == 404   # other line
    r = t.post(f"/api/sops/from-checksheet/{fid}")
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["status"] == "draft" and s["created_by"] == f"tech_a_{env['tag']}"
    assert [c["id"] for c in s["checksheets"]] == [fid] and len(s["steps"]) >= 5
    assert t.get(f"/api/checksheets/formats/{fid}").json()["sop_slug"] == s["slug"]
    assert t.post(f"/api/sops/from-checksheet/{fid}").status_code == 409
    # the generator never duplicates: generate_all skips linked formats
    from app import sop_gen
    with SessionLocal() as db:
        assert all(x.slug != s["slug"] for x in sop_gen.generate_all(db))
        db.rollback()


def test_sop_pdf_and_print_when_signed_in(env):
    t, a = env["tech_a"], env["admin"]
    s = t.post(f"/api/sops/from-checksheet/{_format(env)}").json()
    p = t.get(f"/api/sops/{s['id']}/pdf")
    assert p.status_code == 200 and p.headers["content-type"] == "application/pdf"
    assert p.content.startswith(b"%PDF-1.4") and p.content.rstrip().endswith(b"%%EOF")
    assert "attachment" in p.headers["content-disposition"] and "DRAFT.pdf" in p.headers["content-disposition"]
    h = t.get(f"/api/sops/{s['id']}/print")
    assert h.status_code == 200 and "DRAFT</div>" in h.text and "Download PDF" in h.text
    assert "pending in-charge approval" in h.text and "<h2>Records</h2>" in h.text and "<h2>Scope</h2>" in h.text
    e = t.get(f"/api/sops/{s['id']}/print?embed=1&autoprint=1").text
    assert 'class="bar"' not in e and "print()" in e
    assert env["view_a"].get(f"/api/sops/{s['id']}/pdf").status_code == 404   # drafts hidden from viewers
    assert a.post(f"/api/sops/{s['id']}/approve", json={}).status_code == 200
    pub = env["view_a"].get(f"/api/sops/{s['id']}/pdf")
    assert pub.status_code == 200 and "DRAFT" not in pub.headers["content-disposition"]


def test_sop_pdf_and_print_need_login_when_login_only(env, monkeypatch):
    s = env["tech_a"].post(f"/api/sops/from-checksheet/{_format(env)}").json()
    monkeypatch.setattr(auth, "LOGIN_ONLY", True)
    anon = TestClient(app)
    for path in (f"/api/sops/{s['id']}/pdf", f"/api/sops/{s['id']}/print", "/api/sops", "/api/manuals"):
        assert anon.get(path).status_code == 401, path
    assert env["tech_a"].get(f"/api/sops/{s['id']}/pdf").status_code == 200


def test_drive_sourced_manual_row_and_fetch(env, monkeypatch):
    from app import gdrive
    from app.models import Manual
    monkeypatch.setattr(gdrive, "enabled", lambda: False)
    did = "D" + uuid.uuid4().hex[:27]
    with SessionLocal() as db:
        asset = db.query(Asset).filter(Asset.code == f"A{env['tag']}-VCB-01").one()
        m = Manual(title="Site VCB O&M", mtype="O&M manual", filename="vcb.pdf", stored_name=f"drive:{did}.pdf",
                   mime="application/pdf", size=1234, sha256=uuid.uuid4().hex, drive_id=did, location="ALL",
                   asset_ids_json=f"[{asset.id}]", uploaded_by="import")
        db.add(m); db.commit(); mid = m.id
    a = env["admin"]
    row = next(x for x in a.get("/api/manuals").json()["manuals"] if x["id"] == mid)
    assert row["source"] == "drive" and row["location"] == "ALL" and row["assets"] == 1 and not row["on_server"]
    assert a.get(f"/api/manuals/{mid}/file").status_code == 404          # not on disk, Drive off
    (gdrive.MEDIA / "drawings").mkdir(parents=True, exist_ok=True)
    (gdrive.MEDIA / "drawings" / f"{did}.pdf").write_bytes(_pdf())
    f = a.get(f"/api/manuals/{mid}/file")
    assert f.status_code == 200 and f.content.startswith(b"%PDF")
    hits = a.get(f"/api/manuals/for-asset?code=A{env['tag']}-VCB-01").json()
    assert any(x["id"] == mid for x in hits)
    assert not any(x["id"] == mid for x in a.get(f"/api/manuals/for-asset?code=B{env['tag']}-VCB-01").json())



def test_docs_seed_site_exists_in_network_seed():
    # seed_docs only fills the network demo's depot; a rename there silently seeded nothing
    import seed_docs, seed_network
    assert seed_docs.DEMO_SITE in [row[0] for row in seed_network.LINES]


def test_generator_families_follow_the_db_label():
    # the demo renames its formats to neutral words; the generator reads the row, so both spellings work
    from app import sop_gen
    def fams(label, title=""):
        return sop_gen.rules_for(ChecksheetFormat(label=label, title=title or label, grp="HT"))[1]
    assert {"track", "patrol"} <= fams("CABLE ROUTE WALKDOWN") and fams("CABLE ROUTE WALKDOWN") == fams("FOOT PATROLLING")
    assert fams("BUS RISER PANEL") == fams("BUS RAISER/HBPT") == {"hv", "dc"}
    assert "control" in fams("EMERGENCY TRIP & STOP SWITCH") and fams("EMERGENCY TRIP & STOP SWITCH") == fams("ETS & BLS")
    assert fams("BUSBAR TROLLEY & LOAD BREAK SWITCH") == fams("(IBL&IL) STRINGER SYSTEM")
    f = ChecksheetFormat(slug="bus-riser-panel", label="BUS RISER PANEL", title="BUS RISER PANEL MAINTENANCE", grp="HT",
                         items_json='["Visual check"]', version=1)
    d = sop_gen.draft(f, [])
    assert d["slug"] == "sop-cs-bus-riser-panel" and d["number"] == "SOP-HT-BUS-RISER-PANEL"
    assert "riser" in d["title"].lower() and "raiser" not in str(d).lower() and "hbpt" not in str(d).lower()
