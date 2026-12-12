package dev.ghostnode.nexuswatch;

import android.content.Context;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TimeZone;

/**
 * 🐾 Fluffogotchi – Verbindung zur Webseite (eigene Umsetzung). Nur HTTPS zu ghostnode-labs.dev, kein Ausweich-DNS:
 * ist der Server nicht erreichbar, bleibt alles lokal und wird später erneut versucht (PetJob, Bildschirm, nach Aktionen).
 *  - Anmeldung per Geräte-Code: watch_pair_start → Code anzeigen → watch_pair_poll (alle 5 s) bis zum Token.
 *  - Token nur im Kopf „Authorization: Bearer …“ (+ X-Watch-Token, falls der Hoster Authorization filtert), nie in Logs.
 *  - Abgleich: watch_pet_save schickt den lokalen Stand; der Server führt „was neuer ist, gewinnt“ zusammen und gibt den Stand zurück,
 *    die Uhr übernimmt ihn (PetSync.merge(Server, lokal): lokal gewinnt nur, was während der Anfrage neu dazukam).
 *  - Uhrzeit-Versatz: jede Antwort enthält „now“ (Server, ms). |Versatz| > 60 s → Zeitfelder vor dem Senden umrechnen und zurück.
 */
final class PetNet {
    static final String BASE = "https://ghostnode-labs.dev/furhub.php?api=";
    static final String PAIR_HINT = "ghostnode-labs.dev → Zentrale → Mein Konto → Uhr verbinden";
    static final String PAIR_URL = "ghostnode-labs.dev/admin.php?tab=account#uhr";
    private static final Object SYNC = new Object();

    static final class Resp {
        final int code; final Map<String, Object> json;
        Resp(int code, Map<String, Object> json) { this.code = code; this.json = json; }
        String error() { Object e = json.get("error"); return e != null ? String.valueOf(e) : "Fehler " + code; }
    }
    /** Server nicht erreichbar (kein Netz, DNS, Zeitüberschreitung) */
    static final class Offline extends Exception { Offline() { super("Offline – Server nicht erreichbar. Wird später erneut versucht."); } }

    static Resp call(Context c, String method, String api, Map<String, Object> body, String token) throws Offline {
        long t0 = System.currentTimeMillis();
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(BASE + api).openConnection();
            h.setConnectTimeout(10000); h.setReadTimeout(20000);
            h.setUseCaches(false); h.setInstanceFollowRedirects(false);
            h.setRequestMethod(method);
            h.setRequestProperty("Accept", "application/json");
            h.setRequestProperty("User-Agent", "NexusWatch/" + Updater.installedName(c));
            if (token != null && !token.isEmpty()) { h.setRequestProperty("Authorization", "Bearer " + token); h.setRequestProperty("X-Watch-Token", token); }
            if (body != null) {
                byte[] b = Json.str(body).getBytes(StandardCharsets.UTF_8);
                h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json");
                h.setFixedLengthStreamingMode(b.length);
                try (OutputStream o = h.getOutputStream()) { o.write(b); }
            }
            int code = h.getResponseCode();
            InputStream in = code >= 400 ? h.getErrorStream() : h.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            if (in != null) { byte[] buf = new byte[16384]; int n; while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 600000) throw new java.io.IOException("Antwort zu groß"); } in.close(); }
            long t1 = System.currentTimeMillis();
            Map<String, Object> j;
            try { j = Json.obj(bo.toString("UTF-8")); } catch (Exception e) { j = new LinkedHashMap<>(); if (code < 400) throw new Offline(); }
            Object now = j.get("now");
            if (now instanceof Number) PetStore.setOffset(c, ((Number) now).longValue() - (t0 + t1) / 2);
            return new Resp(code, j);
        } catch (java.io.IOException e) { throw new Offline(); }
        finally { if (h != null) h.disconnect(); }
    }

    // ---------- Anmeldung ----------
    /** Code anfordern → {code, …}; wirft mit lesbarer Meldung */
    static String pairStart(Context c) throws Exception {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("name", android.os.Build.MODEL);
        Resp r = call(c, "POST", "watch_pair_start", b, null);
        if (r.code != 200) throw new Exception(r.error());
        String code = String.valueOf(r.json.get("code")), poll = String.valueOf(r.json.get("poll_id"));
        long ttl = r.json.get("ttl") instanceof Number ? ((Number) r.json.get("ttl")).longValue() : 600;
        PetStore.setPairing(c, code, poll, System.currentTimeMillis() + ttl * 1000);
        return code;
    }
    /** einmal nachfragen: "wait", "ok" (verbunden) oder Exception (abgelaufen/abgelehnt) */
    static String pairPoll(Context c) throws Exception {
        String poll = PetStore.pollId(c);
        if (poll.isEmpty()) throw new Exception("Keine Anmeldung offen.");
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("poll_id", poll);
        Resp r = call(c, "POST", "watch_pair_poll", b, null);
        if (r.code == 429) return "wait";
        if (r.code != 200) { PetStore.clearPairing(c); throw new Exception(r.error()); }
        if (!"ok".equals(r.json.get("status"))) return "wait";
        PetStore.setToken(c, String.valueOf(r.json.get("token")), String.valueOf(r.json.get("user")));
        return "ok";
    }
    /** Trennen: Token sofort löschen, Server bescheid geben (wenn erreichbar) */
    static void unpair(Context c) {
        String t = PetStore.token(c);
        PetStore.clearToken(c, false);
        if (!t.isEmpty()) try { call(c, "POST", "watch_unpair", new LinkedHashMap<>(), t); } catch (Exception ignored) { /* Server löscht abgelaufene Tokens selbst */ }
    }

    // ---------- Abgleich ----------
    /**
     * Stand mit dem Server abgleichen. → null (ok/nichts zu tun) oder Meldung. Wirft Offline, wenn der Server nicht erreichbar ist.
     * Ohne lokalen Stand wird nur geholt (die Uhr legt dem Konto kein leeres Ei an).
     */
    @SuppressWarnings("unchecked")
    static String sync(Context c) throws Offline {
        synchronized (SYNC) {
            String tok = PetStore.token(c);
            if (tok.isEmpty()) return PetStore.connected(c) ? "Zugang nicht lesbar – bitte neu verbinden." : null;
            long off = PetStore.offset(c);
            Map<String, Object> local = PetStore.load(c);
            Resp r;
            if (local == null) r = call(c, "GET", "watch_pet", null, tok);
            else {
                Map<String, Object> b = new LinkedHashMap<>();
                b.put("state", PetSync.shift(local, off));
                r = call(c, "POST", "watch_pet_save", b, tok);
            }
            if (r.code == 401) { PetStore.clearToken(c, true); return "Verbindung zu GhostNode wurde getrennt – bitte neu verbinden."; }
            if (r.code != 200) { PetStore.prefs(c).edit().putString("err", r.error()).apply(); return r.error(); }
            Map<String, Object> srv = Pet.m(r.json.get("state"));
            off = PetStore.offset(c);   // frisch gemessen
            boolean still = false;
            if (srv != null) {
                Map<String, Object> mine = PetStore.load(c);   // erneut lesen: Aktionen während der Anfrage gewinnen (echt neuer)
                Map<String, Object> back = PetSync.shift(srv, -off);
                Map<String, Object> merged = PetSync.merge(back, mine).state;
                Map<String, Object> slots = Pet.m(merged.get("slots")), ss = Pet.m(back.get("slots"));
                if (slots != null && !slots.isEmpty()) PetStore.save(c, merged);
                if (slots != null) for (Map.Entry<String, Object> e : slots.entrySet()) {   // lokal neuer als der Server → später nochmal
                    Map<String, Object> a = Pet.m(e.getValue()), s = ss != null ? Pet.m(ss.get(e.getKey())) : null;
                    if (s == null || Pet.n(a, "upd") > Pet.n(s, "upd")) still = true;
                }
            }
            PetStore.setDirty(c, still);
            PetStore.prefs(c).edit().putLong("synced", System.currentTimeMillis()).remove("err").apply();
            return null;
        }
    }

    /** Spiel laden (oder null, wenn noch keins da ist) – Uhrzeit/Zeitzone/Zufall der Uhr */
    static Pet loadPet(Context c, long now) {
        Map<String, Object> w = PetStore.load(c);
        if (w == null) return null;
        return new Pet(w, TimeZone.getDefault(), Math::random, now);
    }
}
