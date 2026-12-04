#!/usr/bin/env python3
"""Builds the single-file dist/rezzig-cad.html by inlining src/dxf.js and src/app.js into src/index.html."""
import pathlib

root = pathlib.Path(__file__).parent
html = (root / 'src' / 'index.html').read_text(encoding='utf-8')
dxf = (root / 'src' / 'dxf.js').read_text(encoding='utf-8')
app = (root / 'src' / 'app.js').read_text(encoding='utf-8')
wgl = (root / 'src' / 'webgl3d.js').read_text(encoding='utf-8')
csg = (root / 'src' / 'csg.js').read_text(encoding='utf-8')
html = html.replace('<script src="dxf.js"></script>', '<script>\n' + dxf + '\n</script>')
html = html.replace('<script src="csg.js"></script>', '<script>\n' + csg + '\n</script>')
html = html.replace('<script src="webgl3d.js"></script>', '<script>\n' + wgl + '\n</script>')
html = html.replace('<script src="app.js"></script>', '<script>\n' + app + '\n</script>')
out = root / 'dist' / 'rezzig-cad.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding='utf-8')
print('wrote', out, len(html), 'bytes')
