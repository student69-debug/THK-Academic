#!/bin/sh
# Layout crawl of THK-Academic with a fake database (tools/crawl.html) at 375, 768 and 1280 px. Run from the repo root in Git Bash.
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
python -I -m http.server 5181 --bind 127.0.0.1 >/dev/null 2>&1 & SRV=$!
sleep 1
for W in 375 768 1280; do
  P=$(cygpath -w "${TMP:-/tmp}/thk-academic-crawl-$W"); rm -rf "${TMP:-/tmp}/thk-academic-crawl-$W"
  timeout 200 "$CH" --headless=new --disable-gpu --user-data-dir="$P" --window-size=1400,900 --virtual-time-budget=120000 \
    --dump-dom "http://127.0.0.1:5181/tools/crawl.html?w=$W$CRAWL_EXTRA" 2>/dev/null | grep -o '<pre id="out">.*</pre>' | sed 's/<pre id="out">//; s/<\/pre>//'
  echo
done
kill $SRV
