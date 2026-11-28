# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Drawings & manuals — the PS drawing register, tagged to assets.

Signed-in only. The register is a curated JSON file (app/data/drawings.json),
built from the PS/CPD Drive folder "DRAWING & MANNUAL" and mirrored in the
Green Line drawing sheet (S N 28 onward). Each entry carries its AMPS system,
class, station, stage (As Built / Final / with comments …) and the ids of the
assets it covers, so an asset page lists its own drawings. The files themselves
sit on the media volume (drawings/<drive id>.<ext>) and are served with range
requests, so the pdf.js viewer opens a large drawing set on the pages in view.
A file not on the volume yet is fetched from Drive on first open and kept
(read-only service account, app/gdrive.py), so a new upload needs no copy step.

Fault finding wants the drawing that matches the field, so each drawing gets a
trust level (Arup, 24 Nov): As Built = trusted and the ONLY set the AI layer may
read (`ai`); Final / Approved = shown; no stage marked = shown as "not confirmed";
review copies (with comments) and superseded issues are not served at all. An
in-charge confirms a drawing As Built (or drops it) from the viewer; that verdict
lives in the drawing_stage table and overrides the register's stage.

Without that file (the public / neutral build) the API serves the synthetic
Demo Industries register in app/demo/ (scripts/make_demo_drawings.py): each
entry carries code patterns instead of asset ids, resolved against the asset
table on first use, and its SVG sheet ships with the app.
"""
import json
import os
import re
from datetime import datetime
from fnmatch import fnmatchcase
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import String, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import gdrive
from app.api.auth import current_approver, current_user
from app.db import SessionLocal, engine, get_db
from app.models import Asset, Base, Location

router = APIRouter()

DATA = Path(__file__).resolve().parent.parent / "data" / "drawings.json"
FILES = Path(os.environ.get("AMPS_MEDIA_DIR", "/app/media")) / "drawings"
DEMO = Path(__file__).resolve().parent.parent / "demo"
DID = re.compile(r"^[A-Za-z0-9_-]{10,80}$")
MIME = {"pdf": "application/pdf", "xls": "application/vnd.ms-excel",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "mp4": "video/mp4", "svg": "image/svg+xml", "rar": "application/vnd.rar", "7z": "application/x-7z-compressed"}


def _load() -> dict:
    """The operator's register, else the synthetic demo one with its code
    patterns resolved to asset ids."""
    if DATA.exists():
        return json.loads(DATA.read_text())
    reg = json.loads((DEMO / "drawings_demo.json").read_text())
    with SessionLocal() as db:
        assets = db.execute(select(Asset.id, Asset.code)).all()
    for d in reg["drawings"]:
        pats = d.pop("match", [])
        d["asset_ids"] = [i for i, c in assets if any(fnmatchcase(c or "", p) for p in pats)]
        d["demo"] = True
    return reg


def _demo_file(d: dict) -> Path | None:
    f = DEMO / "drawings" / f"{d['id']}.{d['ext']}"
    return f if d.get("demo") and f.is_file() else None


AS_BUILT, DROP = "As Built", "Drop"


class DrawingStage(Base):
    """An in-charge's verdict on one drawing: confirmed As Built, or dropped."""
    __tablename__ = "drawing_stage"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)   # register id (Drive id)
    stage: Mapped[str] = mapped_column(String(20))                   # As Built | Drop
    by: Mapped[str] = mapped_column(String(60), default="")
    at: Mapped[datetime] = mapped_column(default=datetime.now)


_ready = False


def _verdicts(db: Session) -> dict[str, DrawingStage]:
    global _ready
    if not _ready:
        Base.metadata.create_all(engine, tables=[DrawingStage.__table__])
        _ready = True
    return {v.id: v for v in db.scalars(select(DrawingStage))}


def trust(d: dict, v: DrawingStage | None = None) -> str:
    """asbuilt | final | unconfirmed | manual | hidden (review copy, superseded, dropped)."""
    if v is not None:
        return "asbuilt" if v.stage == AS_BUILT else "hidden"
    if d["kind"] != "drawing":
        return "manual"
    st = (d["stage"] or "").lower()
    if d["superseded"] or "comment" in st:
        return "hidden"
    if st == "as built":
        return "asbuilt"
    if st == "final" or st.startswith("approved"):
        return "final"
    return "unconfirmed"


@lru_cache(maxsize=1)
def _register() -> tuple[dict, dict, dict[int, list[str]]]:
    reg = _load()
    by_id = {d["id"]: d for d in reg["drawings"]}
    by_asset: dict[int, list[str]] = {}
    for d in reg["drawings"]:
        for aid in d["asset_ids"]:
            by_asset.setdefault(aid, []).append(d["id"])
    return reg, by_id, by_asset


def _row(d: dict, v: DrawingStage | None = None) -> dict:
    """List shape: everything but the (long) asset id list."""
    r = {k: x for k, x in d.items() if k != "asset_ids"}
    r["trust"] = trust(d, v)
    r["ai"] = r["trust"] == "asbuilt"
    if v is not None:
        r["stage"], r["confirmed_by"], r["confirmed_at"] = v.stage, v.by, v.at.isoformat(timespec="minutes")
    r["assets"] = len(d["asset_ids"])
    r["on_server"] = (FILES / f"{d['id']}.{d['ext']}").exists() or _demo_file(d) is not None
    r["fetchable"] = r["on_server"] or gdrive.can_pull(_rel(d))
    return r


def _get(did: str, vs: dict | None = None) -> dict:
    """One served drawing; hidden ones (review copies, superseded, dropped) are 404."""
    if not DID.match(did):
        raise HTTPException(404, "no such drawing")
    d = _register()[1].get(did)
    if not d or (vs is not None and trust(d, vs.get(did)) == "hidden"):
        raise HTTPException(404, "no such drawing")
    return d


def _shown(vs: dict) -> list[tuple[dict, DrawingStage | None]]:
    return [(d, vs.get(d["id"])) for d in _register()[0]["drawings"] if trust(d, vs.get(d["id"])) != "hidden"]


@router.get("")
def list_drawings(db: Session = Depends(get_db), user=Depends(current_user)):
    reg = _register()[0]
    return {"line": reg["line"], "source": reg["source"], "built": reg["built"],
            "drawings": [_row(d, v) for d, v in _shown(_verdicts(db))]}


@router.get("/ai")
def ai_drawings(db: Session = Depends(get_db), user=Depends(current_user)):
    """The only drawings the AI layer may read or quote: As Built (register or confirmed)."""
    return [_row(d, v) for d, v in _shown(_verdicts(db)) if trust(d, v) == "asbuilt"]


@router.get("/for-asset")
def for_asset(code: str, location: str = "", db: Session = Depends(get_db), user=Depends(current_user)):
    """Drawings tagged to one asset — the asset page's Drawings card. Codes repeat
    across lines, so the station pins it; latest (As Built) sets first."""
    q = select(Asset.id).where(Asset.code == code.strip())
    if location:
        q = q.join(Location, Asset.location_id == Location.id).where(Location.name == location)
    ids = [i for (i,) in db.execute(q)]
    _, by_id, by_asset = _register()
    vs = _verdicts(db)
    seen, out = set(), []
    for aid in ids:
        for did in by_asset.get(aid, []):
            if did not in seen and trust(by_id[did], vs.get(did)) != "hidden":
                seen.add(did)
                out.append(_row(by_id[did], vs.get(did)))
    order = {"asbuilt": 0, "final": 1, "unconfirmed": 2, "manual": 3}
    out.sort(key=lambda r: (order[r["trust"]], r["cls"], r["title"]))
    return out


@router.get("/{did}")
def drawing(did: str, db: Session = Depends(get_db), user=Depends(current_user)):
    """One drawing with the assets it covers (code, name, station)."""
    vs = _verdicts(db)
    d = _get(did, vs)
    rows = db.execute(
        select(Asset.id, Asset.code, Asset.name, Location.name)
        .join(Location, Asset.location_id == Location.id)
        .where(Asset.id.in_(d["asset_ids"])).order_by(Location.name, Asset.code)).all() if d["asset_ids"] else []
    r = _row(d, vs.get(did))
    r["linked"] = [{"id": i, "code": c, "name": n, "location": loc} for i, c, n, loc in rows]
    # other issues of the same set (same class + station) — e.g. the As Built beside its review copies
    reg = _register()[0]["drawings"]
    r["siblings"] = [{"id": x["id"], "title": x["title"], "stage": x["stage"], "date": x["date"], "latest": x["latest"]}
                     for x in reg if x["id"] != did and x["kind"] == d["kind"] and x["cls"] == d["cls"]
                     and x["location"] == d["location"] and d["location"] != "ALL"
                     and trust(x, vs.get(x["id"])) != "hidden"]
    return r


class Verdict(BaseModel):
    stage: str   # As Built | Drop


@router.post("/{did}/confirm")
def confirm(did: str, body: Verdict, db: Session = Depends(get_db), user=Depends(current_approver)):
    """In-charge confirms a drawing As Built (it turns trusted and the AI may read it) or drops it."""
    if body.stage not in (AS_BUILT, DROP):
        raise HTTPException(422, "stage must be 'As Built' or 'Drop'")
    vs = _verdicts(db)
    d = _get(did, vs)
    if d["kind"] != "drawing":
        raise HTTPException(422, "only drawings take a stage")
    v = vs.get(did) or DrawingStage(id=did)
    v.stage, v.by, v.at = body.stage, user.username, datetime.now()
    db.merge(v)
    db.commit()
    return _row(d, v)


def _rel(d: dict) -> str:
    return f"drawings/{d['id']}.{d['ext']}"


@router.post("/{did}/fetch")
def fetch(did: str, db: Session = Depends(get_db), user=Depends(current_user)):
    """Bring the file onto the server from Drive (the viewer polls this before
    opening): {state: ready|fetching|failed|unknown, got, size, error}."""
    d = _get(did, _verdicts(db))
    if demo := _demo_file(d):
        return {"state": "ready", "size": demo.stat().st_size}
    return gdrive.pull(_rel(d), wait=20)


@router.get("/{did}/file")
def drawing_file(did: str, db: Session = Depends(get_db), user=Depends(current_user)):
    d = _get(did, _verdicts(db))
    if demo := _demo_file(d):
        return FileResponse(demo, media_type=MIME["svg"], headers={"Cache-Control": "private, max-age=86400"})
    st = gdrive.pull(_rel(d), wait=50)
    if st["state"] == "fetching":
        raise HTTPException(503, f"fetching from Drive ({st['got'] >> 20} of {(st['size'] or 0) >> 20} MB), try again shortly")
    if st["state"] != "ready":
        raise HTTPException(404, f"file not on the server — {st.get('error', '')}")
    f = FILES / f"{d['id']}.{d['ext']}"
    inline = d["ext"] in ("pdf", "mp4")
    return FileResponse(f, media_type=MIME.get(d["ext"], "application/octet-stream"),
                        filename=None if inline else d["file"],
                        headers={"Cache-Control": "private, max-age=86400"})
