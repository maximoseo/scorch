package com.maximoseo.scorch;

import android.webkit.JavascriptInterface;

/**
 * The `window.TennisNative` object the web app already expects (src/platform/updater.ts).
 *
 * This is deliberately a plain @JavascriptInterface rather than a Capacitor plugin:
 * updater.ts calls getVersionCode()/getVersionName()/getSignerSha256() synchronously and
 * uses the return values directly, and it calls downloadAndInstall(...) as fire-and-forget.
 *
 * Every method is called on the WebView's JavaScript thread, never the main thread, so
 * downloadAndInstall only validates its arguments and hands the work to the activity's
 * background executor.
 */
public final class ScorchNativeBridge {

    /** Name the web layer looks for on `window`. */
    public static final String NAME = "ScorchNative";

    private final MainActivity activity;

    ScorchNativeBridge(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public int getVersionCode() {
        return BuildConfig.VERSION_CODE;
    }

    @JavascriptInterface
    public String getVersionName() {
        return BuildConfig.VERSION_NAME;
    }

    /** Lowercase hex SHA-256 of the certificate that signed the installed app. */
    @JavascriptInterface
    public String getSignerSha256() {
        String signer = ApkSigner.installedSignerSha256(activity);
        return signer == null ? "" : signer;
    }

    /**
     * Download the published APK, verify it, then start an in-place install.
     *
     * The web layer has already checked versionCode > installed and signerSha256 == pinned;
     * this side re-checks the signer against the installed app anyway, because a tampered
     * manifest must not be able to talk the app into installing a foreign-signed APK.
     */
    @JavascriptInterface
    public String downloadAndInstall(String url, String sha256, String signerSha256) {
        return activity.requestUpdate(url, sha256, signerSha256);
    }
}
