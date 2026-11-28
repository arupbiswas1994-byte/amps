# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Manuals — the equipment / OEM manual register, the sibling of Drawings.

Two sources, one list:
  * uploaded manuals (the `manuals` table): a writer uploads a PDF/image and
    tags it to an asset class and/or asset-code patterns; viewers read only;
  * the drawing register's O&M manuals (kind != drawing), read-only, opened in
    the drawing viewer — so a register that already lists manuals shows them here.

Scoping follows checksheets: a line-scoped user sees their line's manuals plus
org-wide ones (line_id NULL); uploads are stamped with the uploader's line.
Removal is a retract (the row and file are kept for the audit trail).

A third, live-only source: rows imported from the register by
a site register importer (outside this repo) carry a `drive_id` instead of an upload — the
file is the register's own copy (media/drawings/<drive_id>.<ext>), pulled from
Drive on first open, so nothing is duplicated."""
import hashlib
import json
import os
import re
import uuid
from fnmatch import fnmatchcase
from pathlib import Path

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import gdrive
from app.api.auth import current_user, current_writer, scope_location_ids
from app.db import audit, get_db
from app.models import Asset, Location, Manual

router = APIRouter()

MEDIA = Path(os.environ.get("AMPS_MEDIA_DIR", "/app/media"))
DEMO_DIR = Path(__file__).resolve().parent.parent / "demo" / "manuals"
MIME_EXT = {"application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}
# register imports may also be Word documents or a training video (served, never uploaded)
EXT_MIME = {**{v: k for k, v in MIME_EXT.items()}, "jpeg": "image/jpeg",
            "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "doc": "application/msword", "mp4": "video/mp4", "xlsx":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
MAX_BYTES = 60 << 20   # O&M manuals run large; 60 MB keeps a scanned one in


# ---- shared with SOPs: scoping + asset matching ----------------------------

def scoped(q, model, user):
    """Line scoping: a line-scoped user sees their line's rows + org-wide (NULL)."""
    if getattr(user, "line_id", None) is not None:
        q = q.where((model.line_id == user.line_id) | (model.line_id.is_(None)))
    return q


def in_scope(row, user) -> bool:
    lid = getattr(user, "line_id", None)
    return lid is None or row.line_id in (None, lid)


def patterns(raw: str | None) -> list[str]:
    return [p.strip() for p in re.split(r"[,\n;]+", raw or "") if p.strip()]


def asset_ids(row) -> set[int]:
    try:
        return {int(x) for x in json.loads(getattr(row, "asset_ids_json", None) or "[]")}
    except (ValueError, TypeError):
        return set()


def matches_asset(row, asset: Asset) -> bool:
    """A manual/SOP applies to an asset by an explicit link, its class name or a code pattern."""
    if asset.id in asset_ids(row):
        return True
    cls = (asset.asset_class.name if asset.asset_class else "") or ""
    if row.asset_class and cls and row.asset_class.strip().lower() == cls.strip().lower():
        return True
    code = (asset.code or "").upper()
    return any(fnmatchcase(code, p.upper()) for p in patterns(row.asset_codes))


def find_asset(db: Session, code: str, location: str, user) -> Asset | None:
    """The asset this code names inside the user's scope (the station pins a
    code that repeats across lines); None when nothing visible matches."""
    q = select(Asset).where(Asset.code == code.strip())
    if location:
        q = q.join(Location, Asset.location_id == Location.id).where(Location.name == location)
    scope = scope_location_ids(db, user) if getattr(user, "line_id", None) is not None else None
    if scope is not None:
        q = q.where(Asset.location_id.in_(scope))
    if getattr(user, "depot", None):
        q = q.where(Asset.depot == user.depot)
    return db.scalars(q).first()


def linked_assets(db: Session, row, user, limit: int = 200) -> list[dict]:
    """Assets a manual/SOP covers (class match or code pattern), in scope."""
    q = select(Asset)
    scope = scope_location_ids(db, user) if getattr(user, "line_id", None) is not None else None
    if scope is not None:
        q = q.where(Asset.location_id.in_(scope))
    if not row.asset_class and not patterns(row.asset_codes) and not asset_ids(row):
        return []
    out = []
    for a in db.scalars(q.order_by(Asset.code)):
        if matches_asset(row, a):
            out.append({"id": a.id, "code": a.code, "name": a.name,
                        "location": a.location.name if a.location else ""})
            if len(out) >= limit:
                break
    return out


# ---- schemas ---------------------------------------------------------------

class ManualMeta(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    mtype: str = Field("O&M manual", max_length=40)
    doc_no: str | None = Field(None, max_length=80)
    make: str | None = Field(None, max_length=120)
    system: str | None = Field(None, max_length=80)
    asset_class: str | None = Field(None, max_length=120)
    asset_codes: str | None = Field(None, max_length=2000)
    version: str | None = Field(None, max_length=40)
    issued: str | None = Field(None, max_length=20)
    remarks: str | None = Field(None, max_length=2000)


def _clean(s: str | None) -> str | None:
    s = (s or "").strip()
    return s or None


def _ext(m: Manual) -> str:
    return MIME_EXT.get(m.mime, Path(m.filename).suffix.lstrip(".").lower() or "bin")


def drive_rel(m: Manual) -> str | None:
    """media-relative path of a Drive-sourced manual (shared with the drawing register)."""
    return f"drawings/{m.drive_id}.{_ext(m)}" if m.drive_id else None


def _src(m: Manual) -> dict | None:
    return {"drive": m.drive_id, "size": m.size or None} if m.drive_id else None


def _path(m: Manual) -> Path:
    if m.drive_id:
        return MEDIA / drive_rel(m)
    if m.stored_name.startswith("demo/"):
        return DEMO_DIR / Path(m.stored_name).name
    return MEDIA / "manuals" / m.stored_name


def row(m: Manual) -> dict:
    on = _path(m).is_file()
    return {"id": m.id, "source": "drive" if m.drive_id else "upload", "drive_id": m.drive_id,
            "location": m.location, "assets": len(asset_ids(m)) or None,
            "fetchable": on or (bool(m.drive_id) and gdrive.can_pull(drive_rel(m), _src(m))), "title": m.title, "mtype": m.mtype, "doc_no": m.doc_no,
            "make": m.make, "system": m.system, "asset_class": m.asset_class, "asset_codes": m.asset_codes,
            "version": m.version, "issued": m.issued, "remarks": m.remarks, "file": m.filename,
            "ext": _ext(m), "size": m.size, "on_server": on, "line_id": m.line_id,
            "uploaded_by": m.uploaded_by, "uploaded_at": m.uploaded_at.isoformat() if m.uploaded_at else None}


def _register_manuals(db: Session) -> list[dict]:
    """The drawing register's manuals (kind != drawing), read-only rows."""
    from app.api import drawings
    try:
        regs, _, _ = drawings._register()
        vs = drawings._verdicts(db)
    except Exception:   # no register on this deployment
        return []
    imported = {x for x in db.scalars(select(Manual.drive_id).where(Manual.drive_id.isnot(None),
                                                                    Manual.retracted.isnot(True)))}
    out = []
    for d in regs.get("drawings", []):
        if d["id"] in imported:   # already in the register proper (imported row wins)
            continue
        if d.get("kind") == "drawing" or drawings.trust(d, vs.get(d["id"])) == "hidden":
            continue
        out.append({"id": f"dwg:{d['id']}", "drawing_id": d["id"], "source": "register", "title": d["title"],
                    "mtype": d.get("dtype") or "O&M manual", "doc_no": str(d.get("sn") or ""), "make": None,
                    "system": d.get("system"), "asset_class": d.get("cls"), "asset_codes": None,
                    "version": d.get("stage") or None, "issued": d.get("date") or None, "remarks": d.get("remarks") or None,
                    "file": d.get("file"), "ext": d.get("ext"), "size": d.get("size"), "on_server": True,
                    "assets": len(d.get("asset_ids") or []), "uploaded_by": None, "uploaded_at": None})
    return out


def _get(db: Session, mid: int, user) -> Manual:
    m = db.get(Manual, mid)
    if not m or m.retracted or not in_scope(m, user):
        raise HTTPException(404, "manual not found")
    return m


def visible(db: Session, user) -> list[Manual]:
    q = scoped(select(Manual).where(Manual.retracted.isnot(True)), Manual, user)
    return list(db.scalars(q.order_by(Manual.system, Manual.title)))


# ---- read ------------------------------------------------------------------

@router.get("")
def list_manuals(db: Session = Depends(get_db), user=Depends(current_user)):
    """The manual register: uploaded manuals first, then the drawing register's."""
    rows = [row(m) for m in visible(db, user)]
    return {"manuals": rows + _register_manuals(db), "uploaded": len(rows)}


@router.get("/ai")
def ai_manuals(db: Session = Depends(get_db), user=Depends(current_user)):
    """What the AI layer may cite: uploaded manuals' metadata (title, class, codes)."""
    return [{"id": f"manual:{m.id}", "title": m.title, "mtype": m.mtype, "asset_class": m.asset_class,
             "asset_codes": patterns(m.asset_codes), "system": m.system} for m in visible(db, user)]


def for_asset_rows(db: Session, code: str, location: str, user) -> list[dict]:
    a = find_asset(db, code, location, user)
    if not a:
        return []
    return [row(m) for m in visible(db, user) if matches_asset(m, a)]


@router.get("/for-asset")
def for_asset(code: str, location: str = "", db: Session = Depends(get_db), user=Depends(current_user)):
    """Uploaded manuals for one asset — the asset page's Manuals card. (Register
    manuals already show in the Drawings card beside it.)"""
    return for_asset_rows(db, code, location, user)


@router.get("/{mid}")
def manual(mid: int, db: Session = Depends(get_db), user=Depends(current_user)):
    m = _get(db, mid, user)
    return {**row(m), "linked": linked_assets(db, m, user)}


@router.get("/{mid}/file")
def manual_file(mid: int, db: Session = Depends(get_db), user=Depends(current_user)):
    m = _get(db, mid, user)
    f = _path(m)
    if not f.is_file() and m.drive_id:   # pull the register's copy from Drive on first open
        st = gdrive.pull(drive_rel(m), wait=50, src=_src(m))
        if st["state"] == "fetching":
            raise HTTPException(503, "still fetching from Drive — try again in a moment",
                                headers={"Retry-After": "5"})
    if not f.is_file():
        raise HTTPException(404, "file not on the server")
    inline = m.mime == "application/pdf" or m.mime.startswith(("image/", "video/"))
    return FileResponse(f, media_type=m.mime, filename=None if inline else m.filename,
                        headers={"Cache-Control": "private, max-age=86400"})


@router.post("/{mid}/fetch")
def fetch_manual(mid: int, db: Session = Depends(get_db), user=Depends(current_user)):
    """Start (or poll) the on-demand Drive pull of an imported manual."""
    m = _get(db, mid, user)
    if _path(m).is_file():
        return {"state": "ready", "size": _path(m).stat().st_size}
    if not m.drive_id:
        return {"state": "unknown", "error": "not on the server"}
    return gdrive.pull(drive_rel(m), wait=20, src=_src(m))


# ---- write (writers only; viewers get 403 from current_writer) -------------

@router.post("", status_code=201)
async def upload_manual(file: UploadFile, title: str = Form(...), mtype: str = Form("O&M manual"),
                        doc_no: str = Form(""), make: str = Form(""), system: str = Form(""),
                        asset_class: str = Form(""), asset_codes: str = Form(""), version: str = Form(""),
                        issued: str = Form(""), remarks: str = Form(""),
                        db: Session = Depends(get_db), user=Depends(current_writer)):
    meta = ManualMeta(title=title.strip(), mtype=mtype.strip() or "O&M manual", doc_no=doc_no, make=make,
                      system=system, asset_class=asset_class, asset_codes=asset_codes, version=version,
                      issued=issued, remarks=remarks)
    ext = MIME_EXT.get(file.content_type or "")
    if not ext:
        raise HTTPException(422, "only PDF or JPEG / PNG / WebP images are accepted")
    data = await file.read()
    if not data:
        raise HTTPException(422, "empty file")
    if len(data) > MAX_BYTES:
        raise HTTPException(413, f"file too large ({len(data) >> 20} MB, limit {MAX_BYTES >> 20} MB)")
    digest = hashlib.sha256(data).hexdigest()
    dup = db.scalar(scoped(select(Manual).where(Manual.sha256 == digest, Manual.retracted.isnot(True)), Manual, user))
    if dup:
        raise HTTPException(409, f"this file is already in the register as “{dup.title}”")
    (MEDIA / "manuals").mkdir(parents=True, exist_ok=True)
    stored = f"{uuid.uuid4().hex}.{ext}"
    (MEDIA / "manuals" / stored).write_bytes(data)
    m = Manual(**{k: _clean(v) if k != "title" else v for k, v in meta.model_dump().items()},
               filename=(file.filename or f"manual.{ext}")[:200], stored_name=stored,
               mime=file.content_type, size=len(data), sha256=digest,
               line_id=getattr(user, "line_id", None), uploaded_by=user.username)
    m.mtype = m.mtype or "O&M manual"
    db.add(m); db.flush()
    audit(db, "manual", m.id, "uploaded", detail=f"{m.title} · {m.filename} {m.size}B", actor=user.username)
    db.commit(); db.refresh(m)
    return row(m)


@router.put("/{mid}")
def edit_manual(mid: int, body: ManualMeta, db: Session = Depends(get_db), user=Depends(current_writer)):
    m = _get(db, mid, user)
    for k, v in body.model_dump().items():
        setattr(m, k, v.strip() if k == "title" else _clean(v))
    m.mtype = m.mtype or "O&M manual"
    audit(db, "manual", m.id, "edited", detail=m.title, actor=user.username)
    db.commit(); db.refresh(m)
    return row(m)


@router.delete("/{mid}")
def retract_manual(mid: int, db: Session = Depends(get_db), user=Depends(current_writer)):
    m = _get(db, mid, user)
    m.retracted = True
    audit(db, "manual", m.id, "retracted", detail=m.title, actor=user.username)
    db.commit()
    return {"ok": True, "id": mid}
