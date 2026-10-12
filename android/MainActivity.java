package com.epikblox.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.widget.Toast;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;
import java.util.Collections;
import java.util.Locale;

/** Two independently installable editions. No JavaScript bridge or device permissions. */
public final class MainActivity extends Activity {
    private static final String LIVE_HOST = "epikblox-website.justusguy421.workers.dev";
    private static final String LOCAL_HOST = "appassets.androidplatform.net";
    private WebView web;
    private ProgressBar progress;
    private LinearLayout failure;
    private LinearLayout root;
    private boolean offline;
    private boolean brokenRenderer;
    private String lastPage;
    private boolean updateChecking;
    private long nextUpdateCheck;
    private int pendingVersion, offeredVersion;
    private final Handler updateHandler = new Handler(Looper.getMainLooper());
    private final Runnable updatePoll = new Runnable() { public void run() { checkForUpdates(false); updateHandler.postDelayed(this,60000); } };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        offline = getPackageName().endsWith(".offline");
        lastPage = "https://" + (offline ? LOCAL_HOST : LIVE_HOST) + "/";
        getWindow().setStatusBarColor(Color.rgb(111, 40, 153));
        getWindow().setNavigationBarColor(Color.BLACK);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(progress, new LinearLayout.LayoutParams(-1, 6));
        setContentView(root);
        makeFailurePanel();
        createWebView();
        PackageInfo provider = WebView.getCurrentWebViewPackage();
        int version = 0;
        try { version = Integer.parseInt(provider.versionName.split("\\.")[0]); }
        catch (Exception ignored) { }
        if (version > 0 && version < 111) {
            new AlertDialog.Builder(this).setTitle("Update Android System WebView")
                .setMessage("EpikBlox needs a newer Android System WebView to run its games. Update it and Chrome in the Play Store, then reopen EpikBlox.")
                .setPositiveButton("Update", (d, w) -> openExternal(Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview")))
                .setNegativeButton("Close", (d, w) -> finish()).show();
            return;
        }
        if (state != null && web.restoreState(state) != null) return;
        web.loadUrl(lastPage);
    }

    private void createWebView() {
        brokenRenderer = false;
        web = new WebView(this);
        web.setVerticalScrollBarEnabled(false); web.setHorizontalScrollBarEnabled(false);
        web.setLongClickable(false); web.setOnLongClickListener(v -> true);
        web.setBackgroundColor(Color.rgb(167, 201, 229));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString()+" EpikbloxApp/Android/1.4");
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setTextZoom(100);
        CookieManager.getInstance().setAcceptCookie(!offline);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View view, CustomViewCallback callback) { callback.onCustomViewHidden(); }
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value < 100 ? View.VISIBLE : View.GONE);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isAppPage(uri)) {
                    if (request.isForMainFrame() && "/api/account/discord/browser".equals(uri.getPath())) { if (request.hasGesture()) openExternal(Uri.parse("https://"+LIVE_HOST+"/account?discord=browser#discord-settings")); return true; }
                    if (request.isForMainFrame() && "/app/check-updates".equals(uri.getPath())) { if (request.hasGesture()) { nextUpdateCheck=0; checkForUpdates(true); } return true; }
                    if (request.isForMainFrame() && "/download/Epikblox.apk".equals(uri.getPath())) { if (request.hasGesture()) openExternal(uri); return true; }
                    if (request.isForMainFrame() && uri.getPath().matches("^/download(?:/(?:index\\.html)?)?$")) { view.loadUrl("https://"+LIVE_HOST+"/home/"); return true; }
                    return false;
                }
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme())) openExternal(uri);
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!offline) return null;
                Uri uri = request.getUrl();
                if (!isAppPage(uri) || !"GET".equals(request.getMethod())) return denied(403);
                String path = uri.getPath();
                if (path == null || "/".equals(path)) path = "/index.html";
                if (path.contains("..") || path.contains("\\") || path.indexOf('\0') >= 0) return denied(403);
                try {
                    return new WebResourceResponse(mime(path), "UTF-8", 200, "OK",
                        Collections.singletonMap("Cache-Control", "no-cache"), getAssets().open("www" + path));
                } catch (IOException missing) { return denied(404); }
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (!isAppPage(Uri.parse(url))) return;
                lastPage = url;
                failure.setVisibility(View.GONE);
                view.setVisibility(View.VISIBLE);
                boolean playing = Uri.parse(url).getPath().matches("^/(play|build)(/.*)?$");
                setRequestedOrientation(playing ? ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_USER);
                if (playing) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            @Override public void onPageFinished(WebView view, String url) { offerUpdate(); }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showFailure();
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                root.removeView(view);
                view.destroy();
                web = null;
                brokenRenderer = true;
                showFailure();
                return true;
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
    }

    private boolean isAppPage(Uri uri) {
        return "https".equals(uri.getScheme()) && (offline ? LOCAL_HOST : LIVE_HOST).equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
    }
    private static WebResourceResponse denied(int code) {
        return new WebResourceResponse("text/plain", "UTF-8", code, code == 404 ? "Not Found" : "Forbidden",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
    private static String mime(String name) {
        name = name.toLowerCase(Locale.ROOT);
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js")) return "application/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".json")) return "application/json";
        if (name.endsWith(".wasm")) return "application/wasm";
        if (name.endsWith(".glb")) return "model/gltf-binary";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".webp")) return "image/webp";
        if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
        if (name.endsWith(".gif")) return "image/gif";
        if (name.endsWith(".wav")) return "audio/wav";
        if (name.endsWith(".mp3")) return "audio/mpeg";
        if (name.endsWith(".ogg")) return "audio/ogg";
        if (name.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }
    private void makeFailurePanel() {
        failure = new LinearLayout(this);
        failure.setOrientation(LinearLayout.VERTICAL);
        failure.setGravity(android.view.Gravity.CENTER);
        failure.setPadding(32, 32, 32, 32);
        TextView message = new TextView(this);
        message.setText("EpikBlox could not open.\n" + (offline ? "Tap Retry to reopen the game." : "Check your internet connection, then tap Retry."));
        message.setTextColor(Color.BLACK);
        message.setTextSize(20);
        failure.addView(message);
        Button retry = new Button(this);
        retry.setText("Retry");
        retry.setOnClickListener(v -> {
            if (brokenRenderer || web == null) createWebView();
            web.loadUrl(lastPage);
        });
        failure.addView(retry);
        Button home = new Button(this);
        home.setText("Games");
        home.setOnClickListener(v -> {
            if (brokenRenderer || web == null) createWebView();
            web.loadUrl("https://" + (offline ? LOCAL_HOST + "/" : LIVE_HOST + "/games/"));
        });
        failure.addView(home);
        failure.setVisibility(View.GONE);
        root.addView(failure, new LinearLayout.LayoutParams(-1, 0, 1));
    }
    private void showFailure() {
        progress.setVisibility(View.GONE);
        if (web != null) web.setVisibility(View.GONE);
        failure.setVisibility(View.VISIBLE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    private void openExternal(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
        catch (android.content.ActivityNotFoundException ignored) { }
    }
    private void offerUpdate() {
        if (pendingVersion <= offeredVersion || isFinishing() || isDestroyed() || Uri.parse(lastPage).getPath().matches("^/(play|build)(/.*)?$")) return;
        offeredVersion=pendingVersion;
        new AlertDialog.Builder(this).setTitle("Epikblox update available")
            .setMessage("Download the latest Epikblox APK, then approve its installation in Android.")
            .setPositiveButton("Update", (dialog, which) -> openExternal(Uri.parse("https://"+LIVE_HOST+"/download/Epikblox.apk")))
            .setNegativeButton("Later", null).show();
    }
    private void checkForUpdates(boolean manual) {
        if (offline || updateChecking || SystemClock.elapsedRealtime() < nextUpdateCheck) return;
        updateChecking = true;
        if(manual)Toast.makeText(this,"Checking for updates…",Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            HttpURLConnection connection = null;
            boolean success=false;
            try {
                connection = (HttpURLConnection)new URL("https://" + LIVE_HOST + "/download/android.json").openConnection();
                connection.setUseCaches(false); connection.setRequestProperty("Cache-Control","no-cache");
                connection.setConnectTimeout(10000); connection.setReadTimeout(10000); connection.setInstanceFollowRedirects(false);
                if (connection.getResponseCode() != 200) throw new IOException("Update service unavailable");
                java.io.ByteArrayOutputStream data = new java.io.ByteArrayOutputStream();
                try (java.io.InputStream input = connection.getInputStream()) {
                    byte[] chunk = new byte[1024]; int count;
                    while ((count = input.read(chunk)) != -1) { if (data.size()+count > 8192) throw new IOException("Invalid update response"); data.write(chunk,0,count); }
                }
                int available = new JSONObject(data.toString("UTF-8")).getInt("versionCode");
                long installed = getPackageManager().getPackageInfo(getPackageName(),0).getLongVersionCode();
                success=true;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    if (available > installed) { pendingVersion=available; if(manual)offeredVersion=0; offerUpdate(); }
                    else if(manual)Toast.makeText(this,"Epikblox is up to date.",Toast.LENGTH_SHORT).show();
                });
            } catch (Exception ignored) {
                if(manual)runOnUiThread(() -> { if(!isFinishing())Toast.makeText(this,"Could not check. Epikblox will retry automatically.",Toast.LENGTH_LONG).show(); });
            } finally {
                if (connection != null) connection.disconnect();
                final long pause=success?15*60*1000:60000;
                runOnUiThread(() -> { updateChecking=false;nextUpdateCheck=SystemClock.elapsedRealtime()+pause; });
            }
        }, "epikblox-update").start();
    }
    @Override public void onBackPressed() {
        if (web != null && Uri.parse(lastPage).getPath().matches("^/(play|build)(/.*)?$")) {
            new AlertDialog.Builder(this).setTitle("Leave this game?")
                .setPositiveButton("Leave", (d, w) -> web.loadUrl("https://" + (offline ? LOCAL_HOST + "/" : LIVE_HOST + "/games/")))
                .setNegativeButton("Keep playing", null).show();
        } else if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (web != null) web.saveState(state);
    }
    @Override protected void onPause() {
        updateHandler.removeCallbacks(updatePoll);
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        updateHandler.removeCallbacks(updatePoll); updateHandler.post(updatePoll); offerUpdate();
    }
    @Override protected void onDestroy() {
        updateHandler.removeCallbacks(updatePoll);
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }
}
