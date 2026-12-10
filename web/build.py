"""편집기 HTML 만들기.
python3 web/build.py          → dist/index.html (온라인 페이지용, 라이브러리는 CDN)
python3 web/build.py app      → android/app/src/main/assets/www/ (앱용, 라이브러리 내장 → 오프라인 동작)
"""
import json, os, shutil, sys

W = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(W)
mode = sys.argv[1] if len(sys.argv) > 1 else 'web'

src = lambda n: open(os.path.join(W, 'src', n), encoding='utf-8').read()
core = src('core.js').replace('export function', 'function').replace('export ', '')
app = src('app.js').replace('/*CORE*/', core)
data = open(os.path.join(W, 'bambu_data.json'), encoding='utf-8').read().replace('<', '\\u003c')
bj = open(os.path.join(W, 'bambu.js'), encoding='utf-8').read()
page = src('page.html').replace('/*BAMBU_JS*/', bj).replace('/*BAMBU_DATA*/', data).replace('/*APP_JS*/', app)

CDN = {
    'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js': './lib/three.module.js',
    'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/': './lib/addons/',
    'https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.7.6/build/index.module.js': './lib/three-mesh-bvh.module.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js': './lib/jszip.min.js',
    'https://cdn.jsdelivr.net/npm/libtess@1.2.2/libtess.min.js': './lib/libtess.min.js',
}

if mode == 'app':
    out = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www')
    if os.path.isdir(out):
        shutil.rmtree(out)
    shutil.copytree(os.path.join(W, 'vendor'), os.path.join(out, 'lib'))
    for a, b in CDN.items():
        assert a in page, a
        page = page.replace(a, b)
    # 앱은 오프라인이어도 열리게: 웹 글꼴 대신 기기 글꼴
    page = page.replace('<link rel="preconnect" href="https://fonts.googleapis.com">', '')
    page = page.replace('<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet">', '')
else:
    out = os.path.join(ROOT, 'dist')
    os.makedirs(out, exist_ok=True)

with open(os.path.join(out, 'index.html'), 'w', encoding='utf-8') as f:
    f.write(page)
print(mode, os.path.join(out, 'index.html'), len(page.encode()), 'bytes')
