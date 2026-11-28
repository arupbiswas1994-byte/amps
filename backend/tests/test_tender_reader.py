# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Contract reader with only volume.pdf on file (the cloud copy): page images render
on demand and are cached; text.json is built once from the PDF's text layer."""
import json
import time

import pytest
from fastapi import HTTPException

from app.api import tenders


def _pdf(pages: list[str]) -> bytes:
    """A minimal valid PDF, one Helvetica line per page ("" = blank page)."""
    n = len(pages)
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>",
            b"<< /Type /Pages /Kids [%s] /Count %d >>" % (b" ".join(b"%d 0 R" % (4 + 2 * i) for i in range(n)), n),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for i, t in enumerate(pages):
        body = b"BT /F1 24 Tf 72 720 Td (%s) Tj ET" % t.encode() if t else b""
        objs.append(b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >>"
                    b" /Contents %d 0 R >>" % (5 + 2 * i))
        objs.append(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(body), body))
    out, offs = bytearray(b"%PDF-1.4\n"), []
    for k, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (k, o)
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offs)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, x)
    return bytes(out)


@pytest.fixture
def vol(tmp_path, monkeypatch):
    monkeypatch.setattr(tenders, "CONTRACTS", tmp_path)
    d = tmp_path / "c1" / "V1"
    d.mkdir(parents=True)
    (d / "volume.pdf").write_bytes(_pdf(["Clause 12.3 Defects liability", ""]))
    tenders._text.cache_clear()
    return d


def test_page_image_rendered_and_cached(vol):
    r = tenders.page_image("V1", 2, "c1", user=None)
    assert str(r.path) == str(vol / "0002.jpg")
    assert (vol / "0002.jpg").read_bytes()[:2] == b"\xff\xd8"  # a JPEG
    with pytest.raises(HTTPException) as e:
        tenders.page_image("V1", 3, "c1", user=None)
    assert e.value.status_code == 404
    assert not (vol / "0003.jpg").exists()


def test_text_built_once_from_pdf(vol):
    with pytest.raises(HTTPException) as e:
        tenders.page_text("V1", 1, "c1", user=None)
    assert e.value.status_code == 503  # indexing in the background
    for _ in range(50):
        if (vol / "text.json").is_file():
            break
        time.sleep(0.1)
    pages = json.loads((vol / "text.json").read_text())
    assert len(pages) == 2 and "Defects liability" in pages[0] and not pages[1].strip()
    assert tenders.page_text("V1", 2, "c1", user=None)["pages"] == 2
