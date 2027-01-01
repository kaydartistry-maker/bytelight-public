// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.webkit.CookieManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Fetches the owner's developer token from her own house, with the sign-in the
 * app already has. Android asks for it here, not through the page: a debug
 * build writes what the page hands over to the phone's log. It is held in
 * memory only, never saved, never logged.
 */
final class ToyToken {
    private static final String PATH = "/api/secrets/lovense_developer_token";

    /** One of token or problem is null. */
    static final class Result {
        final String token;
        final String problem;
        private Result(String token, String problem) { this.token = token; this.problem = problem; }
    }

    private ToyToken() {}

    /** Not on the main thread. */
    static Result fetch(String house) {
        HttpURLConnection call = null;
        try {
            URL url = new URL(new URL(house), PATH);
            if (!"https".equals(url.getProtocol())) return new Result(null, "house");
            call = (HttpURLConnection) url.openConnection();
            call.setConnectTimeout(10_000);
            call.setReadTimeout(10_000);
            call.setInstanceFollowRedirects(false);
            call.setRequestProperty("Accept", "application/json");
            String cookies = CookieManager.getInstance().getCookie(url.toString());
            if (cookies != null) call.setRequestProperty("Cookie", cookies);
            int status = call.getResponseCode();
            if (status == 404) return new Result(null, "no-token");
            if (status == 401 || status == 403) return new Result(null, "signed-out");
            if (status != 200) return new Result(null, "house");
            String token = new JSONObject(read(call.getInputStream())).optString("value", "").trim();
            return token.isEmpty() ? new Result(null, "no-token") : new Result(token, null);
        } catch (IOException | JSONException | RuntimeException unreachable) {
            return new Result(null, "house");
        } finally {
            if (call != null) call.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream from = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int got;
            while ((got = from.read(buffer)) > 0 && out.size() < 64 * 1024) out.write(buffer, 0, got);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
