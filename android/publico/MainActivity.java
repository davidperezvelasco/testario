package es.testario.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.WindowInsets;
import android.window.OnBackInvokedDispatcher;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import javax.net.ssl.HttpsURLConnection;

/**
 * Variante publica: biblioteca empotrada en assets/web, sin servidor privado.
 * Solo se sirve el origen local; los enlaces https explicitos se abren fuera.
 * Las actualizaciones, si el build trae URL en assets/publico.json, usan la
 * verificacion TLS del sistema (sin factorias ni verificadores propios).
 */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String INDEX = "estudio-datos/indice.json";
    private static final String STATUS = "conexion-tablet.json";
    private static final long MAX_MANIFEST = 65536L;
    private static final long MAX_LIBRARY = 640L << 20;
    private static final Map<String, String> NO_CACHE = Collections.singletonMap("Cache-Control", "no-store");
    private static final AtomicBoolean UPDATING = new AtomicBoolean();
    private WebView web;
    private String updateUrl = "";
    private volatile long lastCheck = -300000L;
    private volatile long received;
    private volatile long total;
    private volatile String updateProblem = "";
    private volatile String currentVersion = "";
    private volatile String activeVersion = "";
    private volatile ZipFile activeLibrary;
    private volatile boolean foreground;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xfff5f6f1);
        getWindow().setNavigationBarColor(0xfff5f6f1);
        getWindow().getDecorView().setSystemUiVisibility(0x00002000 | 0x00000010);
        try {
            updateUrl = readUpdateUrl();
            currentVersion = getPreferences(MODE_PRIVATE).getString("biblioteca-version", "");
            activateLibrary();
        } catch (Exception failure) {
            throw new IllegalStateException("No se pudo leer la configuración de Testario", failure);
        }
        web = new WebView(this);
        web.setBackgroundColor(0xfff5f6f1);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSafeBrowsingEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serve(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (isLocal(target)) return false;
                if (("https".equals(target.getScheme()) || "mailto".equals(target.getScheme()))
                        && request.isForMainFrame()) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, target)); }
                    catch (ActivityNotFoundException ignored) { }
                }
                return true;
            }
        });
        ServiceWorkerController workers = ServiceWorkerController.getInstance();
        workers.getServiceWorkerWebSettings().setAllowContentAccess(false);
        workers.getServiceWorkerWebSettings().setAllowFileAccess(false);
        workers.setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return serve(request);
            }
        });
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xfff5f6f1);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        web.loadUrl("https://" + HOST + "/estudio.html");
    }

    @Override public void onResume() {
        super.onResume();
        foreground = true;
        requestUpdate();
    }

    @Override public void onStop() {
        foreground = false;
        super.onStop();
    }

    @Override protected void onDestroy() {
        synchronized (this) {
            if (activeLibrary != null) {
                try { activeLibrary.close(); } catch (IOException ignored) { }
                activeLibrary = null;
            }
        }
        super.onDestroy();
    }

    private void handleBack() {
        web.evaluateJavascript("(function(){try{return window.testarioAtras?window.testarioAtras():(window.opofuenteAtras?window.opofuenteAtras():false)}catch(e){return false}})()", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        handleBack();
    }

    private String readUpdateUrl() {
        try (InputStream input = getAssets().open("publico.json")) {
            String url = new JSONObject(readText(input)).optString("url", "");
            return url.startsWith("https://") ? url : "";
        } catch (Exception absent) {
            return "";
        }
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private WebResourceResponse serve(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!isLocal(uri)) return response("text/plain", 403, "Forbidden", bytes(""));
        String path = uri.getPath();
        if (!"GET".equals(request.getMethod()) || path == null || path.contains("..") || path.contains("\\") || !path.startsWith("/")) {
            return response("text/plain", 404, "Not Found", bytes(""));
        }
        String resource = path.substring(1);
        try {
            if (resource.equals(STATUS)) {
                requestUpdate();
                JSONObject status = new JSONObject();
                try {
                    status.put("connected", true).put("complete", true)
                        .put("updated", false).put("syncing", UPDATING.get())
                        .put("bytes", received).put("total", total)
                        .put("size", libraryZip().length()).put("error", updateProblem)
                        .put("libraryVersion", currentVersion);
                } catch (org.json.JSONException impossible) { throw new IOException(impossible); }
                return response("application/json", 200, "OK", bytes(status.toString()));
            }
            if (resource.equals("usar-biblioteca.json")) {
                return response("application/json", 200, "OK", bytes("{\"ready\":true}"));
            }
            if (resource.equals("estudio.html") && request.isForMainFrame()) activateLibrary();
            if (resource.startsWith("estudio-datos/") || resource.startsWith("biblioteca/")) {
                InputStream local = libraryEntry(resource);
                if (local != null) return response(mime(resource), 200, "OK", local);
                try {
                    return response(mime(resource), 200, "OK", getAssets().open("web/" + resource));
                } catch (IOException missing) {
                    return response("text/plain", 404, "Not Found", bytes(""));
                }
            }
            if (resource.matches("(?:estudio(?:-[a-z0-9]+)*\\.(?:html|css|mjs|webmanifest)|estudio-icon-(?:192|512)\\.png|vendor/(?:ts-fsrs|pdfjs/pdf(?:\\.worker)?\\.min)\\.mjs)")
                    || resource.matches("vendor/(?:ts-fsrs\\.LICENSE|pdfjs/LICENSE)")
                    || resource.matches("[a-z0-9_\\-./]+\\.(?:html|css|mjs|json|webmanifest|png|svg|jpe?g|webp|gif)")) {
                try {
                    return response(mime(resource), 200, "OK", getAssets().open("web/" + resource));
                } catch (IOException missing) {
                    return response("text/plain", 404, "Not Found", bytes(""));
                }
            }
        } catch (IOException failure) {
            return response("text/plain", 503, "Unavailable", bytes(""));
        }
        return response("text/plain", 404, "Not Found", bytes(""));
    }

    private File libraryZip() { return new File(getFilesDir(), "biblioteca-publica.zip"); }

    private synchronized InputStream libraryEntry(String name) throws IOException {
        if (activeLibrary == null) return null;
        ZipEntry entry = activeLibrary.getEntry(name);
        return entry == null ? null : activeLibrary.getInputStream(entry);
    }

    private synchronized void activateLibrary() {
        if (activeLibrary != null && currentVersion.equals(activeVersion) || !libraryZip().isFile()) return;
        try {
            ZipFile next = new ZipFile(libraryZip());
            if (activeLibrary != null) activeLibrary.close();
            activeLibrary = next;
            activeVersion = currentVersion;
        } catch (IOException failure) {
            updateProblem = "No se pudo abrir la biblioteca guardada.";
        }
    }

    private void requestUpdate() {
        if (updateUrl.isEmpty() || !foreground) return;
        long now = SystemClock.elapsedRealtime();
        if (now - lastCheck < 300000L || !UPDATING.compareAndSet(false, true)) return;
        lastCheck = now;
        new Thread(() -> {
            try { updateWithRetries(); }
            catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            catch (Exception failure) { updateProblem = "No se pudo comprobar la actualización. Se reintentará más tarde."; }
            finally { UPDATING.set(false); }
        }, "testario-updates").start();
    }

    private void updateWithRetries() throws Exception {
        Exception last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            try {
                if (checkOnce()) { updateProblem = ""; return; }
                return;
            } catch (Exception failure) {
                last = failure;
                if (attempt < 2) Thread.sleep((attempt + 1) * 1000L);
            }
        }
        throw last == null ? new IOException("Sin actualizacion") : last;
    }

    private boolean isUnmeteredWifi() {
        try {
            ConnectivityManager manager = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (manager == null) return false;
            Network network = manager.getActiveNetwork();
            if (network == null) return false;
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        } catch (Exception denied) {
            return false;
        }
    }

    private boolean checkOnce() throws Exception {
        if (!isUnmeteredWifi()) return false;
        JSONObject manifest = new JSONObject(readHttps(updateUrl, MAX_MANIFEST));
        String version = manifest.optString("version", "");
        String zipUrl = manifest.optString("zipUrl", "");
        String sha = manifest.optString("sha256", "");
        long size = manifest.optLong("size", -1L);
        if (version.isEmpty() || version.equals(currentVersion)) return true;
        if (!zipUrl.startsWith("https://") || !sha.matches("[a-f0-9]{64}") || size <= 0L || size > MAX_LIBRARY) {
            throw new IOException("Manifiesto de actualización no válido");
        }
        downloadLibrary(zipUrl, sha, size);
        synchronized (this) {
            currentVersion = sha;
            getPreferences(MODE_PRIVATE).edit().putString("biblioteca-version", currentVersion).apply();
        }
        return true;
    }

    private String readHttps(String url, long limit) throws IOException {
        HttpsURLConnection link = openHttps(url);
        try {
            if (link.getResponseCode() != 200) throw new IOException("Actualización no disponible");
            try (InputStream input = link.getInputStream()) {
                ByteArrayOutputStream text = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (text.size() + count > limit) throw new IOException("Manifiesto demasiado grande");
                    text.write(buffer, 0, count);
                }
                return new String(text.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally { link.disconnect(); }
    }

    private void downloadLibrary(String url, String sha, long size) throws Exception {
        File temp = new File(getFilesDir(), "biblioteca-publica-en-curso.zip");
        if (getFilesDir().getUsableSpace() < size + (32L << 20)) {
            updateProblem = "No hay espacio libre para actualizar la biblioteca.";
            throw new IOException("Sin espacio");
        }
        HttpsURLConnection link = openHttps(url);
        try {
            if (link.getResponseCode() != 200) throw new IOException("Actualización no disponible");
            long length = link.getContentLengthLong();
            if (length > 0L && length != size) throw new IOException("Tamaño inesperado");
            total = size;
            received = 0;
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            try (InputStream input = link.getInputStream(); FileOutputStream output = new FileOutputStream(temp)) {
                byte[] buffer = new byte[128 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    hash.update(buffer, 0, count);
                    output.write(buffer, 0, count);
                    received += count;
                    if (received > size) throw new IOException("Tamaño inesperado");
                }
                output.getFD().sync();
            }
            StringBuilder digest = new StringBuilder();
            for (byte value : hash.digest()) digest.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            if (received != size || !sha.contentEquals(digest)) throw new IOException("Actualización incompleta");
            try (ZipFile test = new ZipFile(temp)) {
                if (test.getEntry(INDEX) == null) throw new IOException("Falta el indice");
            }
            Files.move(temp.toPath(), libraryZip().toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            link.disconnect();
            Files.deleteIfExists(temp.toPath());
            total = received = 0;
        }
    }

    private HttpsURLConnection openHttps(String url) throws IOException {
        URL target = new URL(url);
        if (!"https".equals(target.getProtocol()) || target.getHost() == null || target.getHost().isEmpty()) {
            throw new IOException("URL no valida");
        }
        HttpsURLConnection link = (HttpsURLConnection) target.openConnection(java.net.Proxy.NO_PROXY);
        link.setInstanceFollowRedirects(false);
        link.setConnectTimeout(10000);
        link.setReadTimeout(60000);
        return link;
    }

    private static InputStream bytes(String value) {
        return new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8));
    }

    private static String readText(InputStream input) throws IOException {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int size;
        while ((size = input.read(buffer)) != -1) text.write(buffer, 0, size);
        return new String(text.toByteArray(), StandardCharsets.UTF_8);
    }

    private static WebResourceResponse response(String mime, int status, String reason, InputStream stream) {
        return new WebResourceResponse(mime, "UTF-8", status, reason, NO_CACHE, stream);
    }

    private static String mime(String path) {
        if (path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".pdf")) return "application/pdf";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".gif")) return "image/gif";
        return "image/jpeg";
    }
}

