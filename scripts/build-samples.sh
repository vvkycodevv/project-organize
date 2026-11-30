#!/usr/bin/env bash
# Regenerates the sample course files in public/samples (needs LibreOffice).
set -euo pipefail
cd "$(dirname "$0")/samples"
OUT=../../public/samples
TMP=$(mktemp -d)
soffice --headless --convert-to pdf --outdir "$TMP" ITPRB_W09_screens_v2.html scan_0045.html >/dev/null
soffice --headless --convert-to 'docx:MS Word 2007 XML' --outdir "$TMP" ex8_matrices.html >/dev/null
soffice --headless --convert-to pptx --outdir "$TMP" PRG1_L09_Classes.fodp >/dev/null
mkdir -p "$OUT"
cp "$TMP/ITPRB_W09_screens_v2.pdf" "$OUT/ITPRB_W09_screens_v2.pdf"
cp "$TMP/scan_0045.pdf" "$OUT/scan_0045.pdf"
cp "$TMP/ex8_matrices.docx" "$OUT/ex8_matrices.docx"
cp "$TMP/PRG1_L09_Classes.pptx" "$OUT/PRG1_L09_Classes (1).pptx"
cp Week9_team_notes.md "$OUT/Week9_team_notes.md"
rm -rf "$TMP"
ls -la "$OUT"
