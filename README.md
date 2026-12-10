# Bodam Studio — 3MF Paint · Edit (안드로이드 앱)

갤럭시탭에서 Bambu Studio 3MF·STL·OBJ를 열어 원하는 부위를 필라멘트 색으로 칠하고, 크기·회전·자르기·조각 붓으로 모양을 고친 뒤 다시 3MF로 저장하는 앱입니다.

## 구조
- `web/src/` 편집기 본체 (page.html, app.js, core.js) — 웹과 앱이 같은 코드를 씁니다.
- `web/vendor/` 앱에 넣는 라이브러리 (three.js, three-mesh-bvh, JSZip, libtess) — 인터넷 없이도 동작.
- `web/bambu.js`, `web/bambu_data.json` Bambu X2D 프로젝트 3MF 작성기와 정품 설정 템플릿.
- `android/` WebView 앱 (파일 열기·연결, .3mf 저장, 업데이트 확인·설치).
- `.github/workflows/release.yml` main 에 올리면 APK를 빌드해 릴리스 `v<번호>`로 올립니다. 앱의 ‘업데이트’ 버튼이 최신 릴리스를 받아 설치합니다.

## 필요한 비밀값 (Settings → Secrets and variables → Actions)
- `KEYSTORE_BASE64` 서명 키(release.jks)를 base64로 만든 값
- `KEYSTORE_PASSWORD` 서명 키 비밀번호

서명 키가 바뀌면 기존 앱 위에 업데이트가 설치되지 않습니다. 키 파일은 잃어버리지 않게 보관하세요.

## PC에서 직접 빌드
`python3 web/build.py app` 실행 후 Android Studio로 `android` 폴더를 열어 빌드합니다.
