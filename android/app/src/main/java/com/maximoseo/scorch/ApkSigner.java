package com.maximoseo.scorch;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;

/**
 * Reads the SHA-256 of the certificate that signed an APK: the running app, or a
 * downloaded file that has not been installed yet.
 *
 * The digest is over the DER certificate, which is exactly what
 * `apksigner verify --print-certs` prints as "Signer #1 certificate SHA-256 digest",
 * so the value pinned in src/platform/updater.ts and published in version.json is
 * directly comparable to what this returns.
 */
public final class ApkSigner {

    private ApkSigner() {}

    /** Lowercase hex SHA-256 of the certificate that signed the installed app, or null. */
    public static String installedSignerSha256(Context context) {
        try {
            PackageInfo info = context.getPackageManager()
                    .getPackageInfo(context.getPackageName(), signingFlags());
            return signerSha256(info);
        } catch (PackageManager.NameNotFoundException | RuntimeException unreadable) {
            return null;
        }
    }

    /** Package facts of an APK file on disk without installing it; null when it is not a readable APK. */
    public static PackageInfo archiveInfo(Context context, File apk) {
        if (apk == null || !apk.isFile()) return null;
        try {
            return context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), signingFlags());
        } catch (RuntimeException unreadable) {
            return null;
        }
    }

    /** Lowercase hex SHA-256 of the certificate that signed an APK file on disk, or null. */
    public static String archiveSignerSha256(Context context, File apk) {
        return signerSha256(archiveInfo(context, apk));
    }

    /** The single signing certificate of a package, or null when it is missing or multiply signed. */
    public static String signerSha256(PackageInfo info) {
        if (info == null) return null;
        Signature[] signatures = signaturesOf(info);
        // A release APK has exactly one signer; more than one means this is not our release build.
        if (signatures == null || signatures.length != 1) return null;
        try {
            return UpdateIntegrity.toLowerHex(
                    java.security.MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray()));
        } catch (java.security.NoSuchAlgorithmException | RuntimeException failure) {
            return null;
        }
    }

    /** versionCode of a package, across the API 28 long-versionCode split. */
    public static long versionCodeOf(PackageInfo info) {
        if (info == null) return 0L;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        return info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static int signingFlags() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signaturesOf(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
        }
        return info.signatures;
    }
}
