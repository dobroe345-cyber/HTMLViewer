package com.dobroe.htmlviewer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.Manifest;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Оболочка для веб-приложения. Страницы лежат внутри APK, но открываются под адресом
 * GitHub Pages, поэтому работают так же, как в браузере, и без интернета.
 */
public class MainActivity extends Activity {
    private static final String HOST = "dobroe345-cyber.github.io";
    private static final String BASE = "/HTMLViewer/";
    private static final int PICK = 1, SAVE = 2, STORAGE = 3;

    private WebView web;
    private WebView site;          // открытая ссылка: отдельное окно без доступа к приложению
    private FrameLayout root;
    private ValueCallback<Uri[]> chooser;
    private byte[] pendingSave;
    private boolean inGame;
    private OutputStream backupOut;
    private boolean askedStorage;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff0b0b0c);
        root = new FrameLayout(this);
        root.addView(web);
        setContentView(root);

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);

        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return asset(request);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return asset(request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String scheme = url.getScheme();
                boolean external = ("http".equals(scheme) || "https".equals(scheme)) && !HOST.equals(url.getHost());
                if (!external || !request.isForMainFrame()) return false;
                try {
                    // ссылки — в обычный браузер, отдельным окном: приложение остаётся там же, где было
                    startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (ActivityNotFoundException e) {
                    toast("Нет браузера для ссылки");
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                // «Восстановить из копии» — открываем выбор сразу в папке с копиями, а не в пустых «Недавних»
                if (Build.VERSION.SDK_INT >= 26 && Arrays.toString(params.getAcceptTypes()).contains(".zip")) {
                    intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("*/*")
                            .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                                    "com.android.externalstorage.documents", "primary:Download/HTML Viewer"));
                }
                try {
                    startActivityForResult(intent, PICK);
                } catch (ActivityNotFoundException e) {
                    chooser = null;
                    return false;
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "HVNative");
        web.loadUrl("https://" + HOST + BASE + "index.html");
    }

    /** Файлы приложения берём из APK; всё остальное (GitHub API, Python) — из сети. */
    private WebResourceResponse asset(WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (!HOST.equals(url.getHost()) || path == null || !path.startsWith(BASE)
                || !"GET".equals(request.getMethod())) return null;
        String name = path.substring(BASE.length());
        if (name.isEmpty()) name = "index.html";
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        try {
            return new WebResourceResponse(mime(name), "utf-8", 200, "OK", headers, getAssets().open("www/" + name));
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mime(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".webmanifest")) return "application/manifest+json";
        return "text/plain";
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    /** Во время игры прячем строку с батареей и кнопки навигации; свайп от края вернёт их на пару секунд. */
    private void immersive(boolean on) {
        getWindow().getDecorView().setSystemUiVisibility(on
                ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                : View.SYSTEM_UI_FLAG_VISIBLE);
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus && inGame) immersive(true);
    }

    private void leaveGame() {
        inGame = false;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        immersive(false);
    }

    /** Сайт по ссылке на весь экран. У этого окна нет моста HVNative, чужая страница приложением не управляет. */
    private void openSite(String url) {
        site = new WebView(this);
        site.setBackgroundColor(0xff000000);
        WebSettings settings = site.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        site.setWebChromeClient(new WebChromeClient());
        site.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme);   // ссылки в другие программы не открываем
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                closeSite();
                return true;
            }
        });
        root.addView(site, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setVisibility(View.INVISIBLE);
        site.requestFocus();
        site.loadUrl(url);
    }

    private void closeSite() {
        if (site == null) return;
        root.removeView(site);
        site.destroy();
        site = null;
        web.setVisibility(View.VISIBLE);
        leaveGame();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (site != null) site.onPause();      // чтобы звук не играл в фоне
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (site != null) site.onResume();
    }

    /** Кладёт копию в «Загрузки/HTML Viewer»: такие файлы остаются после удаления приложения. */
    private String storeBackup(File source) {
        SharedPreferences prefs = getSharedPreferences("backup", MODE_PRIVATE);
        String uri = prefs.getString("uri", null);
        String name = prefs.getString("name", null);
        if (uri != null && copy(source, Uri.parse(uri))) return "Загрузки → HTML Viewer → " + name;

        name = "HTMLViewer копия " + new SimpleDateFormat("dd.MM.yyyy HH-mm", Locale.US).format(new Date()) + ".zip";
        Uri target = null;
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "application/zip");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/HTML Viewer");
            try {
                target = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            } catch (RuntimeException e) {
                return "";
            }
        } else {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "HTML Viewer");
            if (dir.isDirectory() || dir.mkdirs()) target = Uri.fromFile(new File(dir, name));
        }
        if (target == null || !copy(source, target)) return "";
        prefs.edit().putString("uri", target.toString()).putString("name", name).apply();
        return "Загрузки → HTML Viewer → " + name;
    }

    private boolean copy(File source, Uri target) {
        try (InputStream in = new FileInputStream(source);
             OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
            if (out == null) return false;
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return true;
        } catch (IOException | RuntimeException e) {
            return false;       // файл удалили или он от прошлой установки — сделаем новый
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (request == STORAGE && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            web.evaluateJavascript("window.hvBackup && window.hvBackup()", null);
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void play(final String orientation) {
            runOnUiThread(() -> {
                inGame = true;
                setRequestedOrientation("landscape".equals(orientation) ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        : "portrait".equals(orientation) ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                        : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                immersive(true);
            });
        }

        @JavascriptInterface
        public void menu() {
            runOnUiThread(MainActivity.this::leaveGame);
        }

        @JavascriptInterface
        public void open(final String url, final String orientation) {
            runOnUiThread(() -> {
                if (site != null || url == null || !url.startsWith("https://")) return;
                openSite(url);
                play(orientation);
                toast("Выйти — кнопка «Назад»");
            });
        }

        /* Копия игр приходит частями: start → chunk… → end. Всё это идёт по одному потоку моста. */
        @JavascriptInterface
        public boolean backupStart() {
            if (Build.VERSION.SDK_INT < 29
                    && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                if (!askedStorage) {
                    askedStorage = true;
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE));
                }
                return false;
            }
            try {
                if (backupOut != null) backupOut.close();
                backupOut = new FileOutputStream(new File(getCacheDir(), "backup.zip"));
                return true;
            } catch (IOException e) {
                backupOut = null;
                return false;
            }
        }

        @JavascriptInterface
        public void backupChunk(String base64) {
            if (backupOut == null) return;
            try {
                backupOut.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (IOException e) {
                backupOut = null;       // нет места — прежнюю копию не трогаем
            }
        }

        @JavascriptInterface
        public String backupEnd() {
            if (backupOut == null) return "";
            try {
                backupOut.close();
            } catch (IOException e) {
                return "";
            } finally {
                backupOut = null;
            }
            return storeBackup(new File(getCacheDir(), "backup.zip"));
        }

        @JavascriptInterface
        public void backupForget() {
            getSharedPreferences("backup", MODE_PRIVATE).edit().clear().apply();
        }

        @JavascriptInterface
        public void save(final String name, final String base64) {
            runOnUiThread(() -> {
                pendingSave = Base64.decode(base64, Base64.DEFAULT);
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(intent, SAVE);   // место выбирает пользователь
                } catch (ActivityNotFoundException e) {
                    toast("Некуда сохранить");
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK && chooser != null) {
            Uri[] uris = null;
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    uris = new Uri[clip.getItemCount()];
                    for (int i = 0; i < uris.length; i++) uris[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            chooser.onReceiveValue(uris);
            chooser = null;
        } else if (request == SAVE && result == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                out.write(pendingSave);
                toast("Сохранено");
            } catch (IOException e) {
                toast("Не удалось сохранить");
            }
            pendingSave = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (site != null) {
            if (site.canGoBack()) site.goBack();
            else closeSite();
            return;
        }
        web.evaluateJavascript("!!(window.hvBack && window.hvBack())", handled -> {
            if (!"true".equals(handled)) MainActivity.super.onBackPressed();
        });
    }
}
