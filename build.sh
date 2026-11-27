#!/bin/bash
set -e
cd "$(dirname "$0")"
python3 - <<'PY'
import io, pathlib
base = pathlib.Path('.')
shell = (base/'src/shell.html').read_text(encoding='utf-8')
css   = (base/'src/styles.css').read_text(encoding='utf-8')
data  = (base/'src/data.js').read_text(encoding='utf-8')
app   = (base/'src/app.js').read_text(encoding='utf-8')
out = shell.replace('/*__CSS__*/', css).replace('/*__DATA__*/', data).replace('/*__APP__*/', app)
(base/'index.html').write_text(out, encoding='utf-8')
(base/'.nojekyll').write_text('', encoding='utf-8')
print('built', len(out), 'chars')
PY
