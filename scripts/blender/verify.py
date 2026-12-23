"""Offline integrity check. No image quality or official identity is implied."""

import hashlib
import json
from pathlib import Path
import struct
import sys

folder = Path(sys.argv[1])
r = json.loads((folder / "qa.json").read_text())


def check(ok, message):
    if not ok:
        raise SystemExit("BLOCKED: " + message)


def check_hash(name, digest):
    data = (folder / name).read_bytes()
    check(hashlib.sha256(data).hexdigest() == digest, name)
    return data


check(r["status"] == "REVIEW_REQUIRED" and r["undefined"] == [], "node audit")
check("NVIDIA" in r["device"][0].upper(), "GPU mismatch")
check_hash("Firefly-study.blend", r["source_sha256"])
views = r["views"]
expected = {"full", "left", "front", "right"} | {
    v + "_" + side for v in ("body", "profile", "back") for side in ("left", "right")
}
check(
    set(views) == expected and r["cheek_rgb_delta"] > 0.001, "view set or static face"
)
for name, view in views.items():
    data = check_hash(name + ".png", view["sha256"])
    size = 640 if name in ("left", "front", "right") else 1024
    check(
        data.startswith(b"\x89PNG\r\n\x1a\n")
        and struct.unpack(">II", data[16:24]) == (size, size),
        name + " invalid PNG",
    )
print(r["device"], "Integrity verified. REVIEW_REQUIRED.")
