"""편집기 HTML 만들기.
python3 web/build.py          → dist/index.html (미리보기용, 라이브러리는 CDN)
python3 web/build.py pages    → site/ (PC용 웹 GitHub Pages: 아이콘·홈 화면 설치 정보 포함)
python3 web/build.py app      → android/app/src/main/assets/www/ (앱용, 라이브러리 내장 → 오프라인 동작)
"""
import base64, datetime, json, os, shutil, subprocess, sys

W = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(W)
mode = sys.argv[1] if len(sys.argv) > 1 else 'web'

src = lambda n: open(os.path.join(W, 'src', n), encoding='utf-8').read()
core = src('core.js').replace('export function', 'function').replace('export ', '')
try:
    rev = subprocess.check_output(['git', '-C', ROOT, 'rev-list', '--count', 'HEAD'], text=True).strip()
except Exception:
    rev = '0'
build = datetime.date.today().strftime('%Y.%m.%d') + ' · ' + rev
app = src('app.js').replace('/*CORE*/', core).replace('/*BUILD_INFO*/', build)
_d = json.load(open(os.path.join(W, 'bambu_data.json'), encoding='utf-8'))
_d['fil'] = json.load(open(os.path.join(W, 'bambu_filaments.json'), encoding='utf-8'))
data = json.dumps(_d, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
bj = open(os.path.join(W, 'bambu.js'), encoding='utf-8').read()
tj = open(os.path.join(W, 'trace.js'), encoding='utf-8').read()
wasm = base64.b64encode(open(os.path.join(W, 'vendor', 'manifold.wasm'), 'rb').read()).decode()
import urllib.parse
IC = os.path.join(W, 'icons')
fav_svg = 'data:image/svg+xml,' + urllib.parse.quote(open(os.path.join(IC, 'favicon.svg'), encoding='utf-8').read(), safe=' =:/,.-')
b64png = lambda n: 'data:image/png;base64,' + base64.b64encode(open(os.path.join(IC, n), 'rb').read()).decode()
page = (src('page.html').replace('/*FAV_SVG*/', fav_svg).replace('/*FAV_PNG*/', b64png('fav32.png')).replace('/*TOUCH_PNG*/', b64png('touch180.png')).replace('/*BAMBU_JS*/', bj).replace('/*TRACE_JS*/', tj)
        .replace('/*BAMBU_DATA*/', data).replace('/*MANIFOLD_WASM*/', wasm).replace('/*CLOUD_CFG*/', open(os.path.join(W, 'cloud.json'), encoding='utf-8').read().strip()).replace('/*APP_JS*/', app))

CDN = {
    'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js': './lib/three.module.js',
    'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/': './lib/addons/',
    'https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.7.6/build/index.module.js': './lib/three-mesh-bvh.module.js',
    'https://cdn.jsdelivr.net/npm/manifold-3d@4.0.0/manifold.js': './lib/manifold.js',
    'https://cdn.jsdelivr.net/npm/meshoptimizer@1.3.0/meshopt_simplifier.js': './lib/meshopt_simplifier.js',
    'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.module.js': './lib/opentype.module.js',
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js': './lib/jszip.min.js',
    'https://cdn.jsdelivr.net/npm/libtess@1.2.2/libtess.min.js': './lib/libtess.min.js',
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js': './lib/supabase.js',
}

if mode == 'app':
    out = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www')
    if os.path.isdir(out):
        shutil.rmtree(out)
    shutil.copytree(os.path.join(W, 'vendor'), os.path.join(out, 'lib'), ignore=shutil.ignore_patterns('*.wasm'))
    for a, b in CDN.items():
        assert a in page, a
        page = page.replace(a, b)
    page = page.replace('<link rel="preconnect" href="https://fonts.googleapis.com">', '')
    page = page.replace('<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet">', '')
elif mode == 'pages':
    out = os.path.join(ROOT, 'site')
    os.makedirs(out, exist_ok=True)
    for n in ['manifest.webmanifest', 'icon192.png', 'icon512.png', 'favicon.svg']:
        shutil.copy(os.path.join(IC, n), os.path.join(out, n))
    page = page.replace('<!--MANIFEST-->', '<link rel="manifest" href="manifest.webmanifest">')
    open(os.path.join(out, '.nojekyll'), 'w').close()
    import hashlib
    ver = hashlib.sha1(page.encode()).hexdigest()[:10]
    open(os.path.join(out, 'sw.js'), 'w', encoding='utf-8').write(open(os.path.join(ROOT, 'web', 'sw.js'), encoding='utf-8').read().replace('__VER__', ver))
else:
    out = os.path.join(ROOT, 'dist')
    os.makedirs(out, exist_ok=True)

with open(os.path.join(out, 'index.html'), 'w', encoding='utf-8') as f:
    f.write(page)
print(mode, os.path.join(out, 'index.html'), len(page.encode()), 'bytes')
