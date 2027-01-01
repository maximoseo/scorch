package com.maximoseo.scorch;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Pure helpers for OTA integrity: hashing, digest comparison, URL validation and
 * file cleanup. Nothing here touches the Android runtime, so the whole class is
 * unit-tested on the JVM (see UpdateIntegrityTest).
 */
public final class UpdateIntegrity {

    private UpdateIntegrity() {}

    /** Lowercase hex SHA-256 of a stream. The caller owns the stream; this method never closes it. */
    public static String sha256(InputStream input) throws IOException {
        if (input == null) throw new IOException("no stream to hash");
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[65536];
            int read;
            while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
            return toLowerHex(digest.digest());
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IOException("SHA-256 unavailable", unavailable);
        }
    }

    /** Lowercase hex SHA-256 of the bytes already on disk, so a truncated write can never pass. */
    public static String sha256(File file) throws IOException {
        if (file == null || !file.isFile()) throw new IOException("no file to hash");
        try (InputStream input = new FileInputStream(file)) {
            return sha256(input);
        }
    }

    public static String toLowerHex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(String.format("%02x", b));
        return out.toString();
    }

    /** A SHA-256 digest as 64 hex characters, in either case. */
    public static boolean validDigest(String digest) {
        return digest != null && digest.matches("[0-9a-fA-F]{64}");
    }

    /** Both sides must be real digests and equal; case is ignored because publishers differ. */
    public static boolean digestMatches(String expected, String actual) {
        return validDigest(expected) && validDigest(actual) && expected.equalsIgnoreCase(actual);
    }

    /**
     * The download must come from HTTPS with a real host and no embedded credentials:
     * an http:// or user@host URL from a tampered manifest must never be fetched.
     */
    public static boolean isHttpsUrl(String url) {
        if (url == null) return false;
        try {
            URI uri = new URI(url);
            return "https".equalsIgnoreCase(uri.getScheme())
                    && uri.getHost() != null
                    && uri.getRawUserInfo() == null;
        } catch (URISyntaxException invalid) {
            return false;
        }
    }

    /** Delete a mismatched or failed APK so stale bytes never remain on the device. */
    public static boolean deleteIfExists(File file) {
        return file != null && file.exists() && file.delete();
    }
}
