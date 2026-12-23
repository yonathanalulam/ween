"""Exercise the real Release reader with generated local content in Simulator."""
import json
import base64
import pathlib
import plistlib
import sqlite3
import struct
import subprocess
import sys
import time
import zipfile
import zlib

BUNDLE = "com.ween.reader"
ITEM = "ci-offline"


def sim(device, *arguments):
    return subprocess.check_output(["xcrun", "simctl", *arguments], text=True).strip()


def png(color):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    pixels = b"".join(b"\0" + bytes(color) * 240 for _ in range(360))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 240, 360, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))


def container(device):
    return pathlib.Path(sim(device, "get_app_container", device, BUNDLE, "data"))


def database(root):
    matches = list(root.rglob("yomu.db"))
    assert len(matches) == 1, f"Expected initialized library database, found {matches}"
    return matches[0]


def progress(root):
    with sqlite3.connect(database(root), timeout=10) as db:
        return db.execute("SELECT current_page, page_count, last_read_at FROM library_items WHERE id = ?", (ITEM,)).fetchone()


def wait_for_reader(root, previous_read=None):
    marker = root / "Documents" / "Yomu" / "pages" / ITEM / ".complete.json"
    for _ in range(60):
        row = progress(root)
        if marker.exists() and row and row[0:2] == (1, 3) and row[2] and row[2] != previous_read:
            time.sleep(3)
            assert progress(root)[0:2] == (1, 3), "Reader did not retain its starting page"
            return marker, row[2]
        time.sleep(1)
    raise AssertionError(f"Reader did not prepare the saved comic at page 2: {progress(root)}")


def snapshot(marker):
    manifest = json.loads(marker.read_text())
    assert len(manifest["pages"]) == 3
    result = {}
    for name in manifest["pages"]:
        page = marker.parent / name
        stat = page.stat()
        assert stat.st_size > 0
        result[name] = (stat.st_size, stat.st_mtime_ns)
    return result


def main(device, app):
    sim(device, "terminate", device, BUNDLE)
    root = container(device)
    documents = root / "Documents"
    comics = documents / "comics"
    comics.mkdir(parents=True, exist_ok=True)
    archive = comics / "ci-offline.cbz"
    colors = [(221, 165, 109), (72, 98, 81), (55, 57, 72)]
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as comic:
        for index, color in enumerate(colors):
            comic.writestr(f"pages/{index + 1:02d}.png", png(color))
    cover = comics / "ci-offline-cover.png"
    cover.write_bytes(png(colors[0]))
    with sqlite3.connect(database(root), timeout=10) as db:
        db.execute("""INSERT INTO library_items (
          id, original_title, display_title, archive_uri, local_cover_uri,
          file_format, edition_type, page_count, current_page, status, added_at
        ) VALUES (?, ?, ?, ?, ?, 'cbz', 'issue', 3, 1, 'reading', ?)""",
                   (ITEM, "Offline fixture #1", "Offline fixture #1", archive.as_uri(), cover.as_uri(), "2026-12-23"))
        # No source ID, source URL, or remote cover exists: this fixture cannot
        # be fetched again from a website or download host.
    # Match Expo CLI's simulator-only linking approval. simctl otherwise leaves
    # the test waiting on SpringBoard's "Open in Ween?" confirmation dialog.
    approval = pathlib.Path.home() / "Library/Developer/CoreSimulator/Devices" / device / "data/Library/Preferences/com.apple.launchservices.schemeapproval.plist"
    approved = plistlib.loads(approval.read_bytes()) if approval.exists() else {}
    approved["com.apple.CoreSimulator.CoreSimulatorBridge-->yomu"] = BUNDLE
    approval.parent.mkdir(parents=True, exist_ok=True)
    approval.write_bytes(plistlib.dumps(approved, fmt=plistlib.FMT_BINARY))
    sim(device, "openurl", device, f"yomu:///reader/{ITEM}")
    marker, first_read = wait_for_reader(root)
    before = snapshot(marker)
    sim(device, "terminate", device, BUNDLE)
    # An in-place update must preserve the archive, SQLite position and page
    # cache. Resolve the data container again in case iOS moved it.
    sim(device, "install", device, str(pathlib.Path(app).resolve()))
    root = container(device)
    sim(device, "openurl", device, f"yomu:///reader/{ITEM}")
    marker, _ = wait_for_reader(root, first_read)
    assert snapshot(marker) == before, "Saved pages were extracted again on reopening"
    with sqlite3.connect(database(root), timeout=10) as db:
        uri, source = db.execute("SELECT archive_uri, source_url FROM library_items WHERE id = ?", (ITEM,)).fetchone()
        assert uri.startswith((root / "Documents").as_uri() + "/"), "Archive still points at a previous container"
        assert source is None
    print("PASS: local CBZ extraction, saved page 2, and unchanged page cache after relaunch/in-place update")


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except Exception:
        # These are generated CI fixtures in an empty simulator, never reader
        # data. Keep diagnostics in free job logs rather than stored artifacts.
        device = sys.argv[1]
        try:
            root = container(device)
            print("LOCAL_READER_FILES", [str(p.relative_to(root)) for p in (root / "Documents").rglob("*")][:80], flush=True)
            screenshot = pathlib.Path("/tmp/ween-reader-failure.png")
            sim(device, "io", device, "screenshot", str(screenshot))
            print("WEEN_SCREENSHOT_BEGIN", flush=True)
            print(base64.encodebytes(screenshot.read_bytes()).decode("ascii"), flush=True)
            print("WEEN_SCREENSHOT_END", flush=True)
        except Exception as diagnostic:
            print("Diagnostic unavailable:", diagnostic, flush=True)
        raise
