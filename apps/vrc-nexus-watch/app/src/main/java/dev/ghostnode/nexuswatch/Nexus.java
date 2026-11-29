package dev.ghostnode.nexuswatch;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Verbindung zur VRC-Nexus-Windows-App im Heimnetz (eigene Umsetzung, ohne Bibliotheken).
 * Suche per UDP-Broadcast „NXW?1“ (Port 17873) – nur ein Hinweis auf die Adresse.
 * 9.4: Kopplung per ECDH (LanCrypto), danach jede Anfrage signiert und verschlüsselt; nur Antworten, die mit dem
 * Kopplungs-Schlüssel versiegelt sind, gelten – ein falscher „PC“ im WLAN liest und steuert nichts.
 */
final class Nexus {
    static final int DISC_PORT = 17873, DEF_PORT = 17874;
    private static volatile Network wifi;
    private static boolean wifiAsked = false;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("nexus", Context.MODE_PRIVATE); }
    static boolean paired(Context c) { return !prefs(c).getString("key", "").isEmpty() && !prefs(c).getString("dev", "").isEmpty(); }
    /** 9.4: alte Kopplung (Schlüssel im Klartext) – muss neu gekoppelt werden */
    static boolean legacy(Context c) { return !paired(c) && !prefs(c).getString("token", "").isEmpty(); }
    static String host(Context c) { return prefs(c).getString("host", ""); }
    static int port(Context c) { return prefs(c).getInt("port", DEF_PORT); }

    /** Wear OS nimmt sonst gern die Bluetooth-Verbindung übers Handy – für das Heimnetz WLAN anfordern */
    static void wantWifi(Context c) {
        synchronized (Nexus.class) { if (wifiAsked) return; wifiAsked = true; }   // 8.2: einmal je Prozess (Kacheln/Komplikationen rufen das oft)
        c = c.getApplicationContext();
        try {
            ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkRequest req = new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build();
            cm.requestNetwork(req, new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network n) { wifi = n; }
                @Override public void onLost(Network n) { if (n.equals(wifi)) wifi = null; }
            });
        } catch (Exception ignored) { /* ohne WLAN-Anforderung weiter */ }
    }

    /** PC im Heimnetz suchen: liefert {host, port, name} oder null */
    static JSONObject discover() {
        try (DatagramSocket s = new DatagramSocket()) {
            if (wifi != null) wifi.bindSocket(s);
            s.setBroadcast(true);
            s.setSoTimeout(1500);
            byte[] q = "NXW?1".getBytes(StandardCharsets.UTF_8);
            s.send(new DatagramPacket(q, q.length, InetAddress.getByName("255.255.255.255"), DISC_PORT));
            byte[] buf = new byte[512];
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            s.receive(p);
            JSONObject j = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
            if (!"watch".equals(j.optString("nexus"))) return null;
            j.put("host", p.getAddress().getHostAddress());
            return j;
        } catch (Exception e) { return null; }
    }

    /** rohe HTTP-Anfrage → {code, sealed, body} */
    private static Object[] raw(Context c, String host, int port, String path, String method, String body, java.util.Map<String, String> headers, int max) throws Exception {
        URL u = new URL("http://" + host + ":" + port + path);
        HttpURLConnection h = (HttpURLConnection) (wifi != null ? wifi.openConnection(u) : u.openConnection());
        h.setConnectTimeout(5000); h.setReadTimeout(20000);
        h.setRequestProperty("Content-Type", headers != null ? "text/plain" : "application/json");
        if (headers != null) for (java.util.Map.Entry<String, String> e : headers.entrySet()) h.setRequestProperty(e.getKey(), e.getValue());
        h.setRequestProperty("X-Nexus-Watch-Version", Updater.installedName(c));
        try {   // 8.2: Akkustand für den Geräte-Hub am PC (ohne Berechtigung, „sticky“ Broadcast)
            android.content.Intent bi = c.registerReceiver(null, new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED));
            if (bi != null) { int lv = bi.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1), sc = bi.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, -1); if (lv >= 0 && sc > 0) h.setRequestProperty("X-Nexus-Battery", String.valueOf(Math.round(lv * 100f / sc))); }
        } catch (Exception e) { /* ohne Akkustand */ }
        h.setRequestMethod(method);
        if (body != null && !body.isEmpty()) {
            h.setDoOutput(true);
            try (OutputStream o = h.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
        }
        try {
            int code = h.getResponseCode();
            InputStream in = code >= 400 ? h.getErrorStream() : h.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            if (in != null) { byte[] b = new byte[16384]; int n; while ((n = in.read(b)) > 0) { bo.write(b, 0, n); if (bo.size() > max) throw new Exception("Antwort zu groß."); } in.close(); }
            return new Object[] { code, "1".equals(h.getHeaderField("X-Nexus-Sealed")), bo.toString("UTF-8") };
        } finally { h.disconnect(); }
    }

    /** 9.4: signierte, verschlüsselte Anfrage; body == null → GET. Wirft mit lesbarer Meldung. */
    static JSONObject call(Context c, String host, int port, String path, JSONObject body) throws Exception { return call(c, host, port, path, body, 65536 * 4); }
    static JSONObject call(Context c, String host, int port, String path, JSONObject body, int max) throws Exception {
        SharedPreferences p = prefs(c);
        String keyB = p.getString("key", ""), dev = p.getString("dev", "");
        if (keyB.isEmpty() || dev.isEmpty()) throw new Exception(legacy(c) ? "Sicherheits-Update: bitte neu koppeln." : "Noch nicht gekoppelt.");
        String method = body == null ? "GET" : "POST";
        LanCrypto.Signed s = LanCrypto.sign(LanCrypto.unb64(keyB), dev, method, path, body == null ? null : body.toString(), null, null, null);
        java.util.Map<String, String> hd = new java.util.HashMap<>();
        hd.put("X-Nexus-Dev", dev); hd.put("X-Nexus-Ts", s.ts); hd.put("X-Nexus-Nonce", s.nonce); hd.put("X-Nexus-Sig", s.sig);
        Object[] r = raw(c, host, port, path, method, s.raw, hd, max);
        int code = (Integer) r[0];
        JSONObject j;
        if ((Boolean) r[1]) {
            try { j = new JSONObject(s.openResponse((String) r[2])); }
            catch (Exception e) { throw new Exception("Antwort nicht echt – ist das wirklich dein PC?"); }
        } else {
            String t = (String) r[2];
            try { j = t.isEmpty() ? new JSONObject() : new JSONObject(t); } catch (Exception e) { j = new JSONObject(); }
            if (code < 400) throw new Exception("Antwort nicht echt – ist das wirklich dein PC?");
        }
        if (code == 401 || code == 426) { p.edit().putBoolean("lost", true).apply(); throw new Exception(code == 426 ? j.optString("error", "Bitte neu koppeln.") : "Nicht mehr gekoppelt – bitte neu koppeln."); }
        if (code >= 400) throw new Exception(j.optString("error", "Fehler " + code));
        return j;
    }
    static JSONObject call(Context c, String path, JSONObject body) throws Exception {
        String host = host(c);
        if (host.isEmpty()) throw new Exception("Noch nicht gekoppelt.");
        try { return call(c, host, port(c), path, body); }
        catch (java.io.IOException e) {
            // PC hat evtl. eine neue Adresse bekommen → neu suchen und einmal wiederholen
            JSONObject d = discover();
            if (d == null) throw new Exception("PC nicht erreichbar – läuft VRC Nexus?");
            prefs(c).edit().putString("host", d.optString("host")).putInt("port", d.optInt("port", DEF_PORT)).apply();
            return call(c, d.optString("host"), d.optInt("port", DEF_PORT), path, body);
        }
    }

    /** Hintergrundbild vom PC holen (nur gekoppelt), höchstens 4 MB – 9.4: versiegelt als {data: base64} */
    static byte[] bytes(Context c, String path) throws Exception {
        JSONObject j = call(c, host(c), port(c), path, null, 8 * 1024 * 1024);
        byte[] b = LanCrypto.unb64(j.optString("data", ""));
        if (b.length == 0) throw new Exception("Bild nicht verfügbar.");
        if (b.length > 4 * 1024 * 1024) throw new Exception("Bild zu groß.");
        return b;
    }

    /** 9.4: Kopplung per ECDH – Code bindet an den PC, Schlüssel wird nie übertragen */
    static JSONObject pair(Context c, String host, int port, String pin) throws Exception {
        LanCrypto.Pairing pg = new LanCrypto.Pairing(pin);
        JSONObject b = new JSONObject();
        b.put("v", 2);
        b.put("epub", pg.epub);
        b.put("proof", pg.proof());
        b.put("name", android.os.Build.MODEL);
        Object[] r = raw(c, host, port, "/watch/pair", "POST", b.toString(), null, 65536);
        JSONObject j;
        try { j = new JSONObject((String) r[2]); } catch (Exception e) { j = new JSONObject(); }
        if ((Integer) r[0] >= 400) throw new Exception(j.optString("error", "Fehler " + r[0]));
        if (j.optInt("v") != 2 || j.optString("epub").isEmpty() || j.optString("box").isEmpty()) throw new Exception("Am PC erst VRC Nexus aktualisieren.");
        byte[] key = pg.key(j.getString("epub"));
        String id = j.optString("id", "");
        JSONObject info;
        try { info = new JSONObject(new String(LanCrypto.open(LanCrypto.encKey(key), "pair|" + id, j.getString("box")), StandardCharsets.UTF_8)); }
        catch (Exception e) { throw new Exception("Kopplung nicht bestätigt – Code prüfen und neu versuchen."); }
        prefs(c).edit().remove("token").putString("host", host).putInt("port", port).putString("key", LanCrypto.b64(key)).putString("dev", id)
            .putString("pc", info.optString("name", "PC")).putBoolean("lost", false).apply();
        return info.put("ok", true);
    }
    static void unpair(Context c) {
        // 8.2: nur Kopplung & Zustand löschen – eigene Einstellungen (Intervall, Diskret, Alarm …) bleiben
        prefs(c).edit().remove("token").remove("key").remove("dev").remove("host").remove("port").remove("pc").remove("lost").remove("st_json").remove("st_at").apply();
    }
}
