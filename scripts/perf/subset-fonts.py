#!/usr/bin/env python3
"""Font subsetting experiment (docs/perf, spec §2.4-A and §15).

Measures what subsetting the bundled UI fonts would save and PROVES that nothing the
app's four languages need is lost. It does NOT touch the app: the output goes to a scratch
folder and nothing is wired in until the owner approves (see docs/perf/REPORT.md).

  python3 scripts/perf/subset-fonts.py [out-dir]      (needs fontTools: `python3 -c 'import fontTools'`)

Kept: Basic Latin + Latin-1 + Latin Extended-A/B + Latin Extended Additional (Kurmanji ç ê î û ş, English),
all Arabic blocks (Arabic, Sorani/Kurdish letters, Persian, presentation forms A/B, digits), general
punctuation, currency, arrows, ZWNJ/ZWJ/bidi marks. All OpenType layout features are kept (Arabic
shaping needs GSUB/GPOS), hinting is dropped (Android ignores TrueType hinting at these sizes).
"""
import glob, os, sys, tempfile
from fontTools import subset
from fontTools.ttLib import TTFont

UNICODES = (
    list(range(0x0020, 0x007F)) + list(range(0x00A0, 0x0250)) + list(range(0x1E00, 0x1F00)) +
    list(range(0x0600, 0x0700)) + list(range(0x0750, 0x0780)) + list(range(0x08A0, 0x0900)) +
    list(range(0xFB50, 0xFE00)) + list(range(0xFE70, 0xFF00)) +
    list(range(0x2000, 0x2070)) + list(range(0x20A0, 0x20C0)) + list(range(0x2190, 0x21A0)) +
    [0x200C, 0x200D, 0x200E, 0x200F, 0x061C, 0x2022, 0x2026, 0x2212, 0x00D7, 0x00F7]
)
# Letters the product must render in the PRIMARY font of a script (spec §4.4 + Kurmanji).
SORANI = [0x0695, 0x06B5, 0x06CE, 0x06C6, 0x06D5, 0x06A4, 0x0698, 0x06AF, 0x067E, 0x0686, 0x06A9, 0x06CC]
KURMANJI = [ord(c) for c in "çêîûşÇÊÎÛŞ"]

root = os.path.join(os.path.dirname(__file__), '..', '..', 'node_modules', '@expo-google-fonts')
families = {
    'lora': ('Lora_*.ttf', 'latin'), 'ibm-plex-sans': ('IBMPlexSans_*.ttf', 'latin'),
    'vazirmatn': ('Vazirmatn_*.ttf', 'arabic'), 'amiri': ('Amiri_*.ttf', 'arabic'),
    'ibm-plex-mono': ('IBMPlexMono_*.ttf', 'latin'),
}
out = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix='nibras-fonts-')
os.makedirs(out, exist_ok=True)
opts = subset.Options(); opts.layout_features = ['*']; opts.hinting = False; opts.notdef_outline = True
opts.name_IDs = [1, 2, 3, 4, 6]; opts.drop_tables += ['DSIG']; opts.glyph_names = False

tot_in = tot_out = 0; problems = []
for fam, (pat, kind) in sorted(families.items()):
    for src in sorted(glob.glob(os.path.join(root, fam, '*', pat))):
        dst = os.path.join(out, os.path.basename(src))
        f = TTFont(src); cmap_in = f.getBestCmap()
        sub = subset.Subsetter(opts); sub.populate(unicodes=UNICODES); sub.subset(f)
        f.save(dst); f.close()
        a, b = os.path.getsize(src), os.path.getsize(dst)
        tot_in += a; tot_out += b
        cmap_out = TTFont(dst).getBestCmap()
        # Everything the original font had inside the kept ranges must survive...
        lost = [hex(c) for c in UNICODES if c in cmap_in and c not in cmap_out]
        # ...and the script-specific letters must be present in the fonts that claim that script.
        need = SORANI if kind == 'arabic' else KURMANJI
        missing = [hex(c) for c in need if c not in cmap_out]
        flag = ' LOST=' + ','.join(lost[:5]) if lost else ''
        flag += ' MISSING=' + ','.join(missing) if missing else ''
        if lost or missing: problems.append(os.path.basename(src))
        print(f"{os.path.basename(src):42s} {a:>9,d} -> {b:>9,d}  ({100*b/a:4.0f}%){flag}")
print(f"{'TOTAL':42s} {tot_in:>9,d} -> {tot_out:>9,d}  ({100*tot_out/tot_in:4.0f}%)   saved {tot_in-tot_out:,d} bytes")
print('glyph coverage check:', 'FAILED for ' + ', '.join(problems) if problems else 'OK (nothing lost inside the kept ranges; Sorani + Kurmanji letters present)')
sys.exit(1 if problems else 0)
