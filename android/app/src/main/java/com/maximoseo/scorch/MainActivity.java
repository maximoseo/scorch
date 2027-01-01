package com.maximoseo.scorch;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The Scorch shell: an immersive fullscreen Capacitor WebView plus the native half
 * of the OTA updater that src/platform/updater.ts drives through window.ScorchNative.
 *
 * Update flow (all of it off the main thread until the installer is launched):
 *   1. reject anything that is not an HTTPS URL with a well-formed digest, or whose
 *      published signer is not the certificate already installed on this device;
 *   2. download the APK to the app's own external files dir;
 *   3. hash the bytes on disk and require an exact match with the published sha256;
 *   4. re-read the downloaded file's package name, versionCode and signing
 *      certificate, and refuse a different signer;
 *   5. hand the verified file to the package installer through the FileProvider.
 */
public class MainActivity extends BridgeActivity {

    /** The game's own background (index.html theme-color), so no white frame flashes on a cold start. */
    private static final int BACKGROUND_COLOR = 0xFF070B1D;

    private static final String UPDATE_APK_NAME = "scorch-update.apk";

    /** Downloading and hashing an APK must never run on the main thread. */
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();

    /** One update at a time: the web layer can call downloadAndInstall on every tap. */
    private final AtomicBoolean updateInFlight = new AtomicBoolean(false);

    /** A verified APK waiting only for the unknown-sources permission. */
    private File pendingInstallApk;

    private final ActivityResultLauncher<Intent> installPermissionSettings = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), result -> onInstallSettingsReturned());

    @Override
    protected void load() {
        // BridgeActivity has inflated this WebView. Its load() starts the first
        // navigation; Android exposes added JS interfaces on the next navigation.
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        webView.addJavascriptInterface(new ScorchNativeBridge(this), ScorchNativeBridge.NAME);
        super.load();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersive();
        keepScreenOn();
        getWindow().setBackgroundDrawable(new ColorDrawable(BACKGROUND_COLOR));
        disableWebViewDarkening();
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){ return typeof window.__scorchBack === 'function' ? window.__scorchBack() : false; })()",
                        value -> {
                            if (!"true".equals(value)) {
                                finish();
                            }
                        });
            }
        });
    }

    @Override
    public void onPause() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.evaluateJavascript("window.__scorchBackground && window.__scorchBackground()", null);
        }
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        // The system bars come back after a notification, a permission dialog or the installer.
        applyImmersive();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersive();
    }

    /**
     * Fullscreen game: no status bar, no navigation bar, and the WebView draws into the
     * display cutout as well. A swipe from the edge shows the bars transiently and they
     * hide again on their own.
     */
    private void applyImmersive() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = getWindow().getAttributes();
            attributes.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attributes);
        }
        WindowInsetsControllerCompat bars =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (bars == null) return;
        bars.hide(WindowInsetsCompat.Type.systemBars());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }

    /** A match can run for minutes without a touch; do not let the screen time out mid-point. */
    private void keepScreenOn() {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /**
     * The game paints its own dark palette on a WebGL canvas. Android's algorithmic
     * darkening inverted it on phones in dark mode, so it is off for the whole WebView.
     */
    private void disableWebViewDarkening() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebSettings settings = getBridge().getWebView().getSettings();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
    }

    // ---------------------------------------------------------------- OTA updater

    /**
     * Called from the bridge on the JavaScript thread; see ScorchNativeBridge#downloadAndInstall.
     * Returns "ok" when validation passes and the background download starts, or an error reason
     * string when rejected so the web layer shows a single accurate toast (no duplicate native Toast).
     */
    String requestUpdate(String url, String sha256, String signerSha256) {
        if (!UpdateIntegrity.isHttpsUrl(url)) {
            return "The update link is not a secure HTTPS address.";
        }
        if (!UpdateIntegrity.validDigest(sha256)) {
            return "The published checksum is not a SHA-256 digest.";
        }
        if (!UpdateIntegrity.validDigest(signerSha256)) {
            return "The published signer is not a SHA-256 digest.";
        }
        String installedSigner = ApkSigner.installedSignerSha256(this);
        if (installedSigner == null || !installedSigner.equalsIgnoreCase(signerSha256)) {
            // The web layer checks this too; a tampered manifest must not get past the native side.
            return "The update is signed with a different key than this app.";
        }
        if (!updateInFlight.compareAndSet(false, true)) {
            return "An update is already downloading.";
        }
        updateExecutor.execute(() -> downloadAndVerify(url, sha256, signerSha256));
        return "ok";
    }

    private void downloadAndVerify(String url, String sha256, String signerSha256) {
        File apk = updateApkFile();
        File partial = new File(apk.getParentFile(), UPDATE_APK_NAME + ".part");
        try {
            if (apk.getParentFile() == null || (!apk.getParentFile().isDirectory() && !apk.getParentFile().mkdirs())) {
                throw new IOException("no download directory");
            }
            UpdateIntegrity.deleteIfExists(apk);
            UpdateIntegrity.deleteIfExists(partial);

            download(url, partial);
            if (!UpdateIntegrity.digestMatches(sha256, UpdateIntegrity.sha256(partial))) {
                UpdateIntegrity.deleteIfExists(partial);
                reportFailure("Update not installed",
                        "The downloaded file does not match the published checksum, so it was deleted.");
                return;
            }

            String rejection = verifyArchive(partial, signerSha256);
            if (rejection != null) {
                UpdateIntegrity.deleteIfExists(partial);
                reportFailure("Update not installed", rejection);
                return;
            }

            // Only a fully verified file ever gets the installable name.
            if (!partial.renameTo(apk)) {
                UpdateIntegrity.deleteIfExists(partial);
                throw new IOException("could not finalise the download");
            }
            runOnUiThread(() -> startInstall(apk));
        } catch (IOException | RuntimeException failure) {
            UpdateIntegrity.deleteIfExists(partial);
            reportFailure("Update not installed", "The download did not complete. Please try again.");
        } finally {
            updateInFlight.set(false);
        }
    }

    /**
     * Reasons the downloaded APK may not replace this install, or null when it may.
     * The published digest already matched, so this covers the facts the checksum cannot.
     */
    private String verifyArchive(File apk, String signerSha256) {
        PackageInfo info = ApkSigner.archiveInfo(this, apk);
        if (info == null) return "The downloaded file is not a readable Android package.";
        if (!getPackageName().equals(info.packageName)) {
            return "The downloaded package belongs to a different app.";
        }
        if (ApkSigner.versionCodeOf(info) <= BuildConfig.VERSION_CODE) {
            return "The downloaded version is not newer than the installed one.";
        }
        String downloadedSigner = ApkSigner.signerSha256(info);
        if (downloadedSigner == null || !downloadedSigner.equalsIgnoreCase(signerSha256)) {
            return "The downloaded package is signed with a different key.";
        }
        String installedSigner = ApkSigner.installedSignerSha256(this);
        if (installedSigner == null || !downloadedSigner.equalsIgnoreCase(installedSigner)) {
            return "The downloaded package is signed with a different key than this app.";
        }
        return null;
    }

    private void download(String url, File target) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setUseCaches(false);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setRequestMethod("GET");
        connection.setRequestProperty("Accept", "application/vnd.android.package-archive");
        connection.setRequestProperty("User-Agent", "Scorch-Android/" + BuildConfig.VERSION_NAME);
        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new IOException("update HTTP " + status);
            try (InputStream input = connection.getInputStream();
                 OutputStream output = new FileOutputStream(target)) {
                byte[] buffer = new byte[65536];
                int read;
                while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
                output.flush();
            }
        } finally {
            connection.disconnect();
        }
    }

    private File updateApkFile() {
        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = getCacheDir();
        return new File(dir, UPDATE_APK_NAME);
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || getPackageManager().canRequestPackageInstalls();
    }

    /** Install the verified APK, asking for the unknown-sources permission first when needed. */
    private void startInstall(File apk) {
        if (isFinishing() || isDestroyed()) return;
        if (!canInstallPackages()) {
            pendingInstallApk = apk;
            Intent settings = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName()));
            try {
                installPermissionSettings.launch(settings);
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                pendingInstallApk = null;
                reportFailure("Update not installed", "This device does not allow installing updates in-app.");
            }
            return;
        }
        pendingInstallApk = null;
        launchInstaller(apk);
    }

    private void onInstallSettingsReturned() {
        File apk = pendingInstallApk;
        pendingInstallApk = null;
        if (apk == null || !apk.isFile()) return;
        // Settings reports RESULT_CANCELED even when the permission was granted.
        if (!canInstallPackages()) {
            toast("Install permission was not granted. You can try again later.");
            return;
        }
        launchInstaller(apk);
    }

    private void launchInstaller(File apk) {
        Uri contentUri;
        try {
            contentUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
        } catch (IllegalArgumentException notShared) {
            reportFailure("Update not installed", "The downloaded file could not be shared with the installer.");
            return;
        }
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(contentUri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(install);
        } catch (ActivityNotFoundException noInstaller) {
            reportFailure("Update not installed", "No package installer is available on this device.");
        }
    }

    private void reportFailure(String title, String message) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            new AlertDialog.Builder(this)
                    .setTitle(title)
                    .setMessage(message)
                    .setPositiveButton("OK", null)
                    .show();
        });
    }

    private void toast(String message) {
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        });
    }

    @Override
    public void onDestroy() {
        updateExecutor.shutdownNow();
        super.onDestroy();
    }
}
