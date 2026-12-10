package kr.bodam.e3mf;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import android.view.WindowManager;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    private static final String HOST = "https://appassets.androidplatform.net";
    private static final int REQ_PICK = 1, REQ_SAVE = 2;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private volatile Uri pendingUri;
    private volatile String pendingName = "";
    private File saveTmp;
    private OutputStream saveOut;
    private String saveName;
    private boolean pageReady = false;
    private File lastApk;
    private ChatGpt gpt;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);
        immersive();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(100);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .addPathHandler("/open/", path -> openPendingStream())
                .build();

        web.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u.toString().startsWith(HOST)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try { startActivityForResult(i, REQ_PICK); } catch (ActivityNotFoundException e) { fileCallback = null; return false; }
                return true;
            }
        });

        gpt = new ChatGpt(this, this::js);
        web.addJavascriptInterface(new Bridge(), "Android");
        takeIntent(getIntent());
        web.loadUrl(HOST + "/assets/www/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeIntent(intent);
        if (pageReady && pendingUri != null) js("window.__appOpen && __appOpen(" + JSONObject.quote(pendingName) + ")");
    }

    private void takeIntent(Intent intent) {
        if (intent == null) return;
        Uri u = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) u = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (u == null) return;
        if ("bodamstudio".equals(u.getScheme())) return;   // ChatGPT 로그인 뒤 돌아오기
        pendingUri = u;
        pendingName = displayName(u);
    }

    private String displayName(Uri u) {
        String name = null;
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) { }
        if (name == null) name = u.getLastPathSegment();
        return name == null ? "model.3mf" : name;
    }

    private WebResourceResponse openPendingStream() {
        Uri u = pendingUri;
        if (u == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
        try {
            InputStream in = getContentResolver().openInputStream(u);
            return new WebResourceResponse("application/octet-stream", null, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 500, "Error", null, null);
        }
    }

    private void js(final String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_PICK) {
            if (fileCallback != null) {
                Uri u = (res == RESULT_OK && data != null) ? data.getData() : null;
                fileCallback.onReceiveValue(u == null ? null : new Uri[]{u});
                fileCallback = null;
            }
        } else if (req == REQ_SAVE) {
            if (res != RESULT_OK || data == null || data.getData() == null) { js("window.__appSaved && __appSaved(false)"); return; }
            final Uri dest = data.getData();
            new Thread(() -> {
                boolean ok = false;
                try (InputStream in = new FileInputStream(saveTmp); OutputStream out = getContentResolver().openOutputStream(dest, "wt")) {
                    byte[] buf = new byte[1 << 16]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    ok = true;
                } catch (Exception ignored) { }
                saveTmp.delete();
                js("window.__appSaved && __appSaved(" + ok + "," + JSONObject.quote(displayName(dest)) + ")");
            }).start();
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.__appBack ? String(__appBack()) : 'false'", r -> {
            if (!"\"true\"".equals(r) && !"true".equals(r)) MainActivity.super.onBackPressed();
        });
    }

    // ---------------- 업데이트 ----------------
    private void checkUpdate(boolean quiet) {
        JSONObject out = new JSONObject();
        try {
            out.put("quiet", quiet);
            if (BuildConfig.UPDATE_REPO.isEmpty()) throw new Exception("업데이트 서버가 설정되지 않은 빌드예요");
            HttpURLConnection c = (HttpURLConnection) new URL("https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest").openConnection();
            c.setRequestProperty("Accept", "application/vnd.github+json");
            c.setRequestProperty("User-Agent", "BodamStudio");
            c.setConnectTimeout(10000); c.setReadTimeout(15000);
            if (c.getResponseCode() != 200) throw new Exception("서버 응답 " + c.getResponseCode());
            JSONObject r = new JSONObject(readAll(c.getInputStream()));
            String tag = r.optString("tag_name", "v0").replaceAll("[^0-9]", "");
            out.put("latest", tag.isEmpty() ? 0 : Integer.parseInt(tag));
            out.put("latestName", r.optString("name", r.optString("tag_name")));
            out.put("notes", r.optString("body", ""));
            JSONArray as = r.optJSONArray("assets");
            if (as != null) for (int i = 0; i < as.length(); i++) {
                JSONObject a = as.getJSONObject(i);
                if (a.optString("name").endsWith(".apk")) { out.put("url", a.optString("browser_download_url")); out.put("size", a.optLong("size")); break; }
            }
        } catch (Exception e) {
            try { out.put("error", e.getMessage() == null ? e.toString() : e.getMessage()); } catch (Exception ignored) { }
        }
        js("window.__appUpdate && __appUpdate(" + out + ")");
    }

    private void downloadUpdate(String url) {
        try {
            File dir = new File(getExternalCacheDir(), "update");
            dir.mkdirs();
            File f = new File(dir, "bodam-studio.apk");
            HttpURLConnection c = null;
            String u = url;
            for (int hop = 0; hop < 6; hop++) { // GitHub 은 다른 주소로 넘겨 줌
                c = (HttpURLConnection) new URL(u).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("User-Agent", "BodamStudio");
                c.setConnectTimeout(15000); c.setReadTimeout(30000);
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) { u = c.getHeaderField("Location"); c.disconnect(); continue; }
                if (code != 200) throw new Exception("서버 응답 " + code);
                break;
            }
            long total = c.getContentLengthLong(), got = 0, lastT = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(f)) {
                byte[] buf = new byte[1 << 16]; int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n); got += n;
                    long now = System.currentTimeMillis();
                    if (total > 0 && now - lastT > 150) { lastT = now; js("window.__appProgress && __appProgress(" + ((double) got / total) + ")"); }
                }
            }
            js("window.__appProgress && __appProgress(1," + JSONObject.quote("내려받았어요. 설치 화면을 여는 중…") + ")");
            lastApk = f;
            runOnUiThread(this::installApk);
        } catch (Exception e) {
            js("window.__appProgress && __appProgress(0," + JSONObject.quote("내려받기 실패: " + e.getMessage()) + ")");
        }
    }

    private void installApk() {
        if (lastApk == null) return;
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(this, "이 앱의 ‘알 수 없는 앱 설치’를 허용한 뒤 돌아오면 설치가 이어져요", Toast.LENGTH_LONG).show();
            waitingInstallPermission = true;
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        Uri u = FileProvider.getUriForFile(this, getPackageName() + ".files", lastApk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(u, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(i);
    }

    private boolean waitingInstallPermission = false;

    // 몰입 전체화면: 위 상태바·아래 내비게이션바 숨김 (가장자리에서 밀면 잠깐 나타났다 다시 숨음)
    private void immersive() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    @Override
    protected void onResume() {
        super.onResume();
        immersive();
        if (waitingInstallPermission && Build.VERSION.SDK_INT >= 26 && getPackageManager().canRequestPackageInstalls()) {
            waitingInstallPermission = false;
            installApk();
        }
    }

    private static String readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toString("UTF-8");
    }

    // ---------------- 웹 페이지가 부르는 함수 ----------------
    private class Bridge {
        @JavascriptInterface
        public String appInfo() {
            try {
                return new JSONObject().put("versionCode", BuildConfig.VERSION_CODE).put("versionName", BuildConfig.VERSION_NAME).put("repo", BuildConfig.UPDATE_REPO).toString();
            } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface
        public String pendingName() { return pendingUri == null ? "" : pendingName; }

        @JavascriptInterface
        public void saveBegin(String name) {
            try {
                if (saveOut != null) saveOut.close();
                saveName = name;
                saveTmp = new File(getCacheDir(), "save.tmp");
                saveOut = new FileOutputStream(saveTmp);
            } catch (Exception e) { saveOut = null; }
        }

        @JavascriptInterface
        public void saveChunk(String b64) {
            try { if (saveOut != null) saveOut.write(Base64.decode(b64, Base64.DEFAULT)); } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void saveEnd() {
            try { if (saveOut != null) saveOut.close(); } catch (Exception ignored) { }
            saveOut = null;
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("application/octet-stream");
                i.putExtra(Intent.EXTRA_TITLE, saveName);
                try { startActivityForResult(i, REQ_SAVE); } catch (ActivityNotFoundException e) { js("window.__appSaved && __appSaved(false)"); }
            });
        }

        @JavascriptInterface
        public void checkUpdate(boolean quiet) { new Thread(() -> MainActivity.this.checkUpdate(quiet)).start(); }

        // ChatGPT 로그인 (Sign in with ChatGPT)
        @JavascriptInterface public String gptStatus() { return gpt.status(); }
        @JavascriptInterface public void gptLogin() { gpt.login(); }
        @JavascriptInterface public void gptCancel() { gpt.cancelLogin(); }
        @JavascriptInterface public void gptLogout() { gpt.logout(); }
        @JavascriptInterface public void gptModels() { gpt.models(); }
        @JavascriptInterface public void gptSetModel(String m) { gpt.setModel(m); }
        @JavascriptInterface public void gptAsk(String id, String req) { gpt.ask(id, req); }

        @JavascriptInterface
        public void downloadUpdate(String url) { new Thread(() -> MainActivity.this.downloadUpdate(url)).start(); }
    }
}
