package kr.bodam.e3mf;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.RSAPublicKeySpec;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * "ChatGPT로 로그인" (OpenAI Sign in with ChatGPT, 오픈소스 앱용 흐름).
 * 사용자의 ChatGPT Plus/Pro 요금제로 Responses API 를 부른다. API 키 필요 없음.
 * - 로그인: 시스템 브라우저 + 기기 안 127.0.0.1 수신 창구(PKCE, 비밀 키 없음)
 * - 토큰은 이 앱의 개인 저장소(SharedPreferences)에만 둔다.
 */
class ChatGpt {
    interface Out { void js(String code); }

    private static final String AUTH = "https://auth.openai.com/api/accounts/authorize";
    private static final String TOKEN = "https://auth.openai.com/api/accounts/oauth/token";
    private static final String ISSUER = "https://auth.openai.com";
    private static final String RESOURCE = "https://api.openai.com/v1";
    private static final String SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
    private static final String NAME = "Bodam Studio";

    private final Context ctx;
    private final Out out;
    private final SharedPreferences sp;
    private ServerSocket server;
    private volatile boolean busyLogin = false;

    ChatGpt(Context ctx, Out out) {
        this.ctx = ctx; this.out = out;
        sp = ctx.getSharedPreferences("chatgpt", Context.MODE_PRIVATE);
        if (!sp.contains("host")) sp.edit().putString("host", "urn:uuid:" + UUID.randomUUID()).apply();
    }

    // ---------- 상태 ----------
    String status() {
        try {
            JSONObject o = new JSONObject();
            boolean on = sp.getString("refresh", null) != null;
            o.put("signedIn", on);
            if (on) { o.put("email", sp.getString("email", "")); o.put("model", sp.getString("model", "")); }
            o.put("busy", busyLogin);
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    void logout() {
        String host = sp.getString("host", null), client = sp.getString("client", null);
        SharedPreferences.Editor e = sp.edit().clear();
        if (host != null) e.putString("host", host);
        if (client != null) e.putString("client", client);   // 같은 기기에서 다시 로그인할 때 재사용
        e.apply();
    }

    void setModel(String m) { sp.edit().putString("model", m).apply(); }

    // ---------- 로그인 ----------
    void login() {
        if (busyLogin) { done("gptLogin", false, "로그인 창이 이미 열려 있어요"); return; }
        busyLogin = true;
        new Thread(() -> {
            try {
                ServerSocket ss = null; int port = 0;
                for (int p = 1455; p <= 1465 && ss == null; p++) {
                    try { ss = new ServerSocket(p, 4, InetAddress.getByName("127.0.0.1")); port = p; } catch (Exception ignored) { }
                }
                if (ss == null) throw new Exception("로그인 수신 창구를 열지 못했어요");
                server = ss; ss.setSoTimeout(10 * 60 * 1000);
                String redirect = "http://127.0.0.1:" + port + "/auth/callback";
                String verifier = rnd(48), state = rnd(24), nonce = rnd(24);
                String challenge = b64u(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes("US-ASCII")));
                String client = sp.getString("client", null);
                StringBuilder u = new StringBuilder(AUTH).append('?');
                q(u, "client_id", client != null ? client : "dynamic_agent_client");
                if (client == null) q(u, "agent_name_hint", NAME);
                q(u, "ext_agent_host_id", sp.getString("host", ""));
                String em = sp.getString("email", null); if (em != null && !em.isEmpty()) q(u, "login_hint", em);
                q(u, "response_type", "code"); q(u, "redirect_uri", redirect); q(u, "scope", SCOPE); q(u, "resource", RESOURCE);
                q(u, "state", state); q(u, "nonce", nonce); q(u, "code_challenge_method", "S256"); q(u, "code_challenge", challenge);
                u.setLength(u.length() - 1);

                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u.toString()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);

                Map<String, String> cb = null;
                while (cb == null) {
                    try (Socket s = ss.accept()) {
                        String line = new BufferedReader(new InputStreamReader(s.getInputStream(), "UTF-8")).readLine();
                        if (line == null || !line.startsWith("GET /auth/callback")) { reply(s, 404, "<p>Not found</p>"); continue; }
                        String path = line.split(" ")[1];
                        Map<String, String> m = parseQuery(path.contains("?") ? path.substring(path.indexOf('?') + 1) : "");
                        boolean ok = m.containsKey("code") && state.equals(m.get("state"));
                        reply(s, 200, page(ok));
                        cb = m;
                    }
                }
                try { ss.close(); } catch (Exception ignored) { }
                server = null;
                if (cb.containsKey("error")) throw new Exception("로그인을 취소했거나 거절됐어요 (" + cb.get("error") + ")");
                if (!state.equals(cb.get("state")) || !cb.containsKey("code")) throw new Exception("로그인 응답이 올바르지 않아요. 다시 해 주세요");
                if (cb.containsKey("client_id")) client = cb.get("client_id");
                if (client == null || "dynamic_agent_client".equals(client)) throw new Exception("앱 등록 정보를 받지 못했어요. 다시 해 주세요");

                Map<String, String> f = new HashMap<>();
                f.put("grant_type", "authorization_code"); f.put("client_id", client); f.put("code", cb.get("code"));
                f.put("code_verifier", verifier); f.put("redirect_uri", redirect); f.put("resource", RESOURCE);
                JSONObject tok = postForm(TOKEN, f);
                JSONObject claims = verifyIdToken(tok.getString("id_token"), client, nonce);
                String scopes = tok.optString("scope", cb.getOrDefault("scope", ""));
                if (!(" " + scopes.replace('+', ' ') + " ").contains(" chatgpt.tokens.use.direct ")) throw new Exception("ChatGPT 요금제 사용 권한이 허락되지 않았어요");
                sp.edit().putString("client", client).putString("email", claims.optString("email", ""))
                        .putString("sub", claims.optString("sub", "")).putString("id", tok.getString("id_token"))
                        .putString("access", tok.getString("access_token")).putString("refresh", tok.getString("refresh_token"))
                        .putLong("exp", System.currentTimeMillis() + tok.optLong("expires_in", 3600) * 1000L).apply();
                done("gptLogin", true, claims.optString("email", ""));
            } catch (Exception e) {
                done("gptLogin", false, msg(e));
            } finally {
                busyLogin = false;
                try { if (server != null) server.close(); } catch (Exception ignored) { }
                server = null;
            }
        }).start();
    }

    void cancelLogin() { try { if (server != null) server.close(); } catch (Exception ignored) { } }

    // ---------- 토큰 ----------
    private synchronized String access() throws Exception {
        String a = sp.getString("access", null), r = sp.getString("refresh", null);
        if (r == null) throw new Exception("NEED_LOGIN");
        if (a != null && System.currentTimeMillis() < sp.getLong("exp", 0) - 120000) return a;
        Map<String, String> f = new HashMap<>();
        f.put("grant_type", "refresh_token"); f.put("client_id", sp.getString("client", "")); f.put("refresh_token", r); f.put("resource", RESOURCE);
        JSONObject tok;
        try { tok = postForm(TOKEN, f); }
        catch (HttpErr e) {
            if (e.code == 400 || e.code == 401) { logout(); throw new Exception("NEED_LOGIN"); }
            throw e;
        }
        SharedPreferences.Editor ed = sp.edit().putString("access", tok.getString("access_token"))
                .putLong("exp", System.currentTimeMillis() + tok.optLong("expires_in", 3600) * 1000L);
        if (tok.has("refresh_token")) ed.putString("refresh", tok.getString("refresh_token"));
        if (tok.has("id_token")) ed.putString("id", tok.getString("id_token"));
        ed.apply();
        return tok.getString("access_token");
    }

    // ---------- 모델 목록 ----------
    void models() {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(RESOURCE + "/models").openConnection();
                c.setRequestProperty("Authorization", "Bearer " + access());
                int code = c.getResponseCode();
                String body = readAll(code < 400 ? c.getInputStream() : c.getErrorStream());
                if (code >= 400) throw new Exception(apiErr(code, body));
                JSONArray d = new JSONObject(body).optJSONArray("data"), outA = new JSONArray();
                for (int i = 0; d != null && i < d.length(); i++) {
                    JSONObject m = d.getJSONObject(i);
                    if (m.has("visibility") && !"list".equals(m.optString("visibility"))) continue;
                    String slug = m.optString("slug", m.optString("id"));
                    if (!slug.isEmpty()) outA.put(new JSONObject().put("id", slug).put("name", m.optString("display_name", slug)));
                }
                done("gptModels", true, outA.toString());
            } catch (Exception e) { done("gptModels", false, msg(e)); }
        }).start();
    }

    // ---------- 질문 (Responses API, stream) ----------
    void ask(String id, String reqJson) {
        new Thread(() -> {
            try {
                JSONObject req = new JSONObject(reqJson);
                String model = req.optString("model", sp.getString("model", ""));
                if (model.isEmpty()) throw new Exception("ChatGPT 모델을 먼저 골라 주세요");
                JSONArray content = new JSONArray();
                JSONArray imgs = req.optJSONArray("images");
                for (int i = 0; imgs != null && i < imgs.length(); i++)
                    content.put(new JSONObject().put("type", "input_image").put("image_url", "data:image/jpeg;base64," + imgs.getString(i)));
                content.put(new JSONObject().put("type", "input_text").put("text", req.getString("text")));
                JSONObject body = new JSONObject().put("model", model).put("store", false).put("stream", true)
                        .put("input", new JSONArray().put(new JSONObject().put("role", "user").put("content", content)));
                String result = null;
                for (int attempt = 0; attempt < 2 && result == null; attempt++) {
                    HttpURLConnection c = (HttpURLConnection) new URL(RESOURCE + "/responses").openConnection();
                    c.setRequestMethod("POST"); c.setDoOutput(true); c.setConnectTimeout(20000); c.setReadTimeout(180000);
                    c.setRequestProperty("Authorization", "Bearer " + access());
                    c.setRequestProperty("Content-Type", "application/json");
                    c.setRequestProperty("Accept", "text/event-stream");
                    try (OutputStream o = c.getOutputStream()) { o.write(body.toString().getBytes("UTF-8")); }
                    int code = c.getResponseCode();
                    if (code == 401 && attempt == 0) { sp.edit().putLong("exp", 0).apply(); continue; }   // 토큰 새로 받아 한 번만 다시
                    if (code >= 400) throw new Exception(apiErr(code, readAll(c.getErrorStream())));
                    result = readStream(c.getInputStream());
                }
                if (result == null) throw new Exception("ChatGPT 로그인이 만료됐어요. 설정에서 다시 로그인해 주세요");
                done("gptAsk:" + id, true, result);
            } catch (Exception e) { done("gptAsk:" + id, false, msg(e)); }
        }).start();
    }

    /** SSE 를 response.completed 까지 읽어 output_text 를 모은다 */
    private String readStream(InputStream in) throws Exception {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        StringBuilder delta = new StringBuilder(), data = new StringBuilder();
        String line;
        while ((line = r.readLine()) != null) {
            if (line.startsWith("data:")) { data.append(line.substring(5).trim()); continue; }
            if (!line.isEmpty() || data.length() == 0) continue;
            String d = data.toString(); data.setLength(0);
            if ("[DONE]".equals(d)) break;
            JSONObject ev; try { ev = new JSONObject(d); } catch (Exception e) { continue; }
            String type = ev.optString("type");
            if ("response.output_text.delta".equals(type)) delta.append(ev.optString("delta"));
            else if ("response.completed".equals(type)) {
                String full = outputText(ev.optJSONObject("response"));
                return full.isEmpty() ? delta.toString() : full;
            } else if ("response.failed".equals(type) || "response.incomplete".equals(type) || "error".equals(type)) {
                JSONObject resp = ev.optJSONObject("response"), er = ev.optJSONObject("error");
                if (er == null && resp != null) er = resp.optJSONObject("error");
                String code = er != null ? er.optString("code") : "";
                throw new Exception(friendly(code, er != null ? er.optString("message") : type));
            }
        }
        throw new Exception("ChatGPT 답이 중간에 끊겼어요. 다시 해 주세요");
    }

    private static String outputText(JSONObject resp) {
        if (resp == null) return "";
        StringBuilder sb = new StringBuilder();
        JSONArray o = resp.optJSONArray("output");
        for (int i = 0; o != null && i < o.length(); i++) {
            JSONArray c = o.optJSONObject(i) != null ? o.optJSONObject(i).optJSONArray("content") : null;
            for (int j = 0; c != null && j < c.length(); j++) {
                JSONObject p = c.optJSONObject(j);
                if (p != null && "output_text".equals(p.optString("type"))) sb.append(p.optString("text"));
            }
        }
        return sb.toString();
    }

    private static String apiErr(int code, String body) {
        String c = "", m = "";
        try { JSONObject e = new JSONObject(body).optJSONObject("error"); if (e != null) { c = e.optString("code"); m = e.optString("message"); } } catch (Exception ignored) { }
        if (code == 401) return "ChatGPT 로그인이 만료됐어요. 설정에서 다시 로그인해 주세요";
        return friendly(c, m.isEmpty() ? "HTTP " + code : m);
    }

    private static String friendly(String code, String m) {
        switch (code == null ? "" : code) {
            case "subscription_sharing_usage_limit_exceeded": return "ChatGPT 요금제의 이 앱 사용 한도에 닿았어요. 잠시 뒤에 쓰거나 ChatGPT 설정에서 한도를 확인해 주세요";
            case "subscription_sharing_user_not_eligible": return "이 ChatGPT 계정은 앱 연동을 쓸 수 없어요 (Plus·Pro 요금제 필요)";
            case "subscription_sharing_usage_unavailable": case "subscription_sharing_user_unavailable": return "ChatGPT가 잠시 응답하지 않아요. 조금 뒤 다시 해 주세요";
            case "subscription_sharing_unsupported_capability": return "이 모델은 사진을 받지 못해요. 다른 모델을 골라 주세요";
            case "model_not_found": return "고른 모델을 쓸 수 없어요. 설정에서 다른 모델을 골라 주세요";
            default: return "ChatGPT 오류: " + m;
        }
    }

    // ---------- ID 토큰 확인 (서명·발급자·대상·만료·nonce) ----------
    private JSONObject verifyIdToken(String jwt, String aud, String nonce) throws Exception {
        String[] p = jwt.split("\\.");
        if (p.length != 3) throw new Exception("ID 토큰 형식이 이상해요");
        JSONObject head = new JSONObject(new String(Base64.decode(p[0], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP), "UTF-8"));
        JSONObject cl = new JSONObject(new String(Base64.decode(p[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP), "UTF-8"));
        if (!ISSUER.equals(cl.optString("iss").replaceAll("/$", ""))) throw new Exception("ID 토큰 발급자가 달라요");
        Object a = cl.opt("aud"); boolean audOk = aud.equals(a);
        if (a instanceof JSONArray) for (int i = 0; i < ((JSONArray) a).length(); i++) if (aud.equals(((JSONArray) a).optString(i))) audOk = true;
        if (!audOk) throw new Exception("ID 토큰 대상이 달라요");
        if (cl.optLong("exp", 0) * 1000L < System.currentTimeMillis() - 60000) throw new Exception("ID 토큰이 만료됐어요");
        if (!nonce.equals(cl.optString("nonce"))) throw new Exception("ID 토큰 확인값이 달라요");
        // 서명: OpenID 설정 → jwks_uri 에서 kid 에 맞는 RSA 키
        JSONObject conf = new JSONObject(get(ISSUER + "/.well-known/openid-configuration"));
        JSONArray keys = new JSONObject(get(conf.getString("jwks_uri"))).getJSONArray("keys");
        String kid = head.optString("kid");
        for (int i = 0; i < keys.length(); i++) {
            JSONObject k = keys.getJSONObject(i);
            if (!kid.isEmpty() && !kid.equals(k.optString("kid"))) continue;
            if (!"RSA".equals(k.optString("kty"))) continue;
            BigInteger n = new BigInteger(1, Base64.decode(k.getString("n"), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP));
            BigInteger e = new BigInteger(1, Base64.decode(k.getString("e"), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP));
            PublicKey pk = KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(n, e));
            Signature s = Signature.getInstance("SHA256withRSA");
            s.initVerify(pk); s.update((p[0] + "." + p[1]).getBytes("US-ASCII"));
            if (s.verify(Base64.decode(p[2], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP))) return cl;
        }
        throw new Exception("ID 토큰 서명을 확인하지 못했어요");
    }

    // ---------- 도우미 ----------
    static class HttpErr extends Exception { final int code; HttpErr(int c, String m) { super(m); code = c; } }

    private static JSONObject postForm(String url, Map<String, String> f) throws Exception {
        StringBuilder b = new StringBuilder();
        for (Map.Entry<String, String> e : f.entrySet()) b.append(URLEncoder.encode(e.getKey(), "UTF-8")).append('=').append(URLEncoder.encode(e.getValue(), "UTF-8")).append('&');
        if (b.length() > 0) b.setLength(b.length() - 1);
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod("POST"); c.setDoOutput(true); c.setConnectTimeout(20000); c.setReadTimeout(30000);
        c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        c.setRequestProperty("Accept", "application/json");
        try (OutputStream o = c.getOutputStream()) { o.write(b.toString().getBytes("UTF-8")); }
        int code = c.getResponseCode();
        String body = readAll(code < 400 ? c.getInputStream() : c.getErrorStream());
        if (code >= 400) {
            String er = ""; try { JSONObject j = new JSONObject(body); er = j.optString("error_description", j.optString("error")); } catch (Exception ignored) { }
            throw new HttpErr(code, "로그인 서버 오류 (" + code + (er.isEmpty() ? "" : ": " + er) + ")");
        }
        return new JSONObject(body);
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(20000);
        int code = c.getResponseCode();
        if (code >= 400) throw new Exception("HTTP " + code);
        return readAll(c.getInputStream());
    }

    private static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toString("UTF-8");
    }

    private static Map<String, String> parseQuery(String q) throws Exception {
        Map<String, String> m = new HashMap<>();
        for (String kv : q.split("&")) {
            if (kv.isEmpty()) continue;
            int i = kv.indexOf('=');
            m.put(URLDecoder.decode(i < 0 ? kv : kv.substring(0, i), "UTF-8"), i < 0 ? "" : URLDecoder.decode(kv.substring(i + 1), "UTF-8"));
        }
        return m;
    }

    private static void reply(Socket s, int code, String html) throws Exception {
        byte[] b = html.getBytes("UTF-8");
        String h = "HTTP/1.1 " + code + (code == 200 ? " OK" : " Not Found") + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + b.length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        OutputStream o = s.getOutputStream(); o.write(h.getBytes("UTF-8")); o.write(b); o.flush();
    }

    private static String page(boolean ok) {
        String back = "intent://gpt#Intent;scheme=bodamstudio;package=kr.bodam.e3mf;end";
        return "<!doctype html><html lang=ko><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<title>Bodam Studio</title><body style='font-family:sans-serif;background:#F8F2E8;color:#2b2118;display:grid;place-items:center;min-height:90vh;text-align:center'>"
                + "<div><h2>" + (ok ? "ChatGPT 연결 완료" : "로그인을 마치지 못했어요") + "</h2>"
                + "<p>" + (ok ? "이제 Bodam Studio로 돌아가세요." : "Bodam Studio로 돌아가 다시 시도해 주세요.") + "</p>"
                + "<p><a href='" + back + "' style='display:inline-block;padding:14px 28px;border-radius:24px;background:#9a7346;color:#fff;text-decoration:none;font-weight:700'>Bodam Studio로 돌아가기</a></p>"
                + "</div><script>setTimeout(function(){location.href='" + back + "'},400)</script></body></html>";
    }

    private static void q(StringBuilder u, String k, String v) throws Exception {
        u.append(URLEncoder.encode(k, "UTF-8")).append('=').append(URLEncoder.encode(v, "UTF-8").replace("+", "%20")).append('&');
    }

    private static String rnd(int n) { byte[] b = new byte[n]; new SecureRandom().nextBytes(b); return b64u(b); }
    private static String b64u(byte[] b) { return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP); }

    private static String msg(Exception e) { String m = e.getMessage(); return m == null || m.isEmpty() ? e.getClass().getSimpleName() : m; }

    private void done(String what, boolean ok, String data) {
        out.js("window.__gpt && __gpt(" + JSONObject.quote(what) + "," + ok + "," + JSONObject.quote(data == null ? "" : data) + ")");
    }
}
