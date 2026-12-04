"""Cache the selected chapter pages. Existing and publisher-supplied chapters are reused."""
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "app/src/main/assets"
CACHE = ROOT / ".android-tools/speech/chapters"
PERSONAL = Path("D:/AI/workspaces/bibles")
EDITIONS = {"asv":"AMERICAN STANDARD VERSION", "esv":"ENGLISH STANDARD VERSION",
            "gnt":"GOOD NEWS TRANSLATION","isv":"INTERNATIONAL STANDARD VERSION",
            "niv":"NEW INTERNATIONAL VERSION","nlt":"NEW LIVING TRANSLATION",
            "nasb_":"NEW AMERICAN STANDARD BIBLE"}
CATALOG_PAGES = ("kjv","web","cpdv","lsv")
def book_slug(book):
    return {"Song of Solomon":"songs"}.get(book,book.lower().replace(" ","_"))
def inputs():
    for slug,title in EDITIONS.items():
        yield slug,PERSONAL/(title+".json")
    for slug in CATALOG_PAGES:
        yield slug,ASSETS/f"library-{slug}.json"
def jobs():
    for slug,filename in inputs():
        books = json.loads(filename.read_text(encoding="utf-8-sig"))
        for book,chapters in books.items():
            for ch in chapters:
                yield f"{slug}/{book_slug(book)}/{int(ch)}.htm"
local = threading.local()
def fetch(path):
    dest = CACHE/path
    if dest.exists(): return 200
    if not hasattr(local,"session"):
        local.session = requests.Session()
    for attempt in range(4):
        try:
            response = local.session.get("https://biblehub.com/"+path,timeout=25)
            if response.status_code in (403,404,410): return response.status_code
            response.raise_for_status()
            if b"reftext" not in response.content: return 422
            dest.parent.mkdir(parents=True,exist_ok=True)
            tmp = dest.with_suffix(".part")
            tmp.write_bytes(response.content)
            tmp.replace(dest)
            return 200
        except requests.RequestException:
            time.sleep(2**attempt)
    return 503
if __name__ == "__main__":
    paths = list(jobs())
    failures = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for i,(path,status) in enumerate(zip(paths,pool.map(fetch,paths)),1):
            if status != 200: failures[path]=status
            if i%300==0:print(i,len(paths),path,"unavailable",len(failures),flush=True)
    (CACHE/"unavailable.json").write_text(json.dumps(failures,indent=2))
    print("finished",len(paths),len(failures),flush=True)
