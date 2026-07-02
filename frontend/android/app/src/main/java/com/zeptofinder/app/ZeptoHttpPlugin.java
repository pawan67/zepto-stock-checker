package com.zeptofinder.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.io.IOException;
import java.util.Iterator;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * The native half of the on-device Zepto engine's HTTP bridge.
 *
 * Deliberately STATELESS — no CookieJar. The TypeScript ZeptoClient owns all
 * cookie state (session_id, XSRF-TOKEN, serviceability, user_position). This is
 * the whole point of the plugin: a native request bypasses browser CORS and,
 * unlike WebView JS, can read Set-Cookie response headers — which the
 * serviceability sweep depends on.
 */
@CapacitorPlugin(name = "ZeptoHttp")
public class ZeptoHttpPlugin extends Plugin {

    private static final MediaType JSON = MediaType.parse("application/json; charset=utf-8");

    private final OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build();

    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }
        String method = call.getString("method", "GET").toUpperCase();
        boolean followRedirects = Boolean.TRUE.equals(call.getBoolean("followRedirects", true));

        Request.Builder rb = new Request.Builder().url(url);

        JSObject headers = call.getObject("headers");
        if (headers != null) {
            Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = headers.getString(k);
                if (v != null) rb.header(k, v);
            }
        }

        RequestBody body = null;
        if (!method.equals("GET") && !method.equals("HEAD")) {
            String bodyStr = call.getString("body", "");
            body = RequestBody.create(bodyStr == null ? "" : bodyStr, JSON);
        }
        rb.method(method, body);

        OkHttpClient c = followRedirects
                ? client
                : client.newBuilder().followRedirects(false).followSslRedirects(false).build();

        c.newCall(rb.build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call callX, IOException e) {
                call.reject("request failed: " + e.getMessage(), e);
            }

            @Override
            public void onResponse(Call callX, Response response) {
                try (Response r = response) {
                    JSObject ret = new JSObject();
                    ret.put("status", r.code());
                    ret.put("url", r.request().url().toString());

                    JSObject hdrs = new JSObject();
                    JSONArray setCookies = new JSONArray();
                    Headers hh = r.headers();
                    for (int i = 0; i < hh.size(); i++) {
                        String name = hh.name(i);
                        String value = hh.value(i);
                        if (name.equalsIgnoreCase("set-cookie")) {
                            setCookies.put(value);
                        } else {
                            hdrs.put(name.toLowerCase(), value);
                        }
                    }
                    ret.put("headers", hdrs);
                    ret.put("setCookies", setCookies);

                    ResponseBody rbody = r.body();
                    ret.put("body", rbody != null ? rbody.string() : "");
                    call.resolve(ret);
                } catch (Exception e) {
                    call.reject("read failed: " + e.getMessage(), e);
                }
            }
        });
    }
}
