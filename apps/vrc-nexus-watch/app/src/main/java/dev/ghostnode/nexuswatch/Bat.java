package dev.ghostnode.nexuswatch;

import android.content.Context;
import android.os.VibrationEffect;
import android.os.Vibrator;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * 9.0: Akkus von Headset, Controllern und Trackern (SteamVR) – Gegenstelle zu backend/watchbat.js.
 * Der PC liefert im Zustand „bat“: { t, warn, list: [ { id, kind: hmd|left|right|tracker, name, pct, chg } ] }
 * (nur mit eingeschalteten SteamVR-Werkzeugen am PC). Hier: Farbe nach Schwelle und eine kurze Vibration,
 * sobald ein Gerät unter die Schwelle fällt (Einstellung „bat_buzz“, Standard an; einmal je Gerät, erneut erst nach dem Laden
 * oder wenn der Akku wieder über Schwelle + 5 % war).
 */
final class Bat {
    private static final Map<String, Integer> last = new HashMap<>();   // letzter bekannter Stand je Gerät
    private static final Set<String> warned = new HashSet<>();
    private Bat() { }

    /** Liste aus dem Zustand (oder null, wenn der PC keine Akkus meldet) */
    static JSONArray list(JSONObject state) {
        JSONObject b = state != null ? state.optJSONObject("bat") : null;
        JSONArray a = b != null ? b.optJSONArray("list") : null;
        return a != null && a.length() > 0 ? a : null;
    }
    static int warn(JSONObject state) {
        JSONObject b = state != null ? state.optJSONObject("bat") : null;
        return Math.max(5, Math.min(60, b != null ? b.optInt("warn", 20) : 20));
    }
    static String icon(String kind) {
        switch (kind) {
            case "hmd": return "🥽";
            case "left": case "right": return "🎮";
            default: return "📍";
        }
    }
    /** aus einer Antwort des PCs: kurz vibrieren, wenn ein Gerät unter die Schwelle gefallen ist (nicht beim allerersten Blick) */
    static void handle(Context c, JSONObject state) {
        JSONArray a = list(state);
        if (a == null) { synchronized (Bat.class) { last.clear(); warned.clear(); } return; }
        int warn = warn(state);
        boolean buzz = false;
        synchronized (Bat.class) {
            for (int i = 0; i < a.length(); i++) {
                JSONObject d = a.optJSONObject(i);
                if (d == null) continue;
                String id = d.optString("id");
                int pct = d.optInt("pct", 100);
                boolean chg = d.optBoolean("chg");
                Integer prev = last.get(id);
                last.put(id, pct);
                if (chg || pct > warn + 5) { warned.remove(id); continue; }
                if (pct <= warn && prev != null && !warned.contains(id)) { warned.add(id); buzz = true; }
                else if (pct <= warn && prev == null) warned.add(id);   // schon beim ersten Blick schwach: nicht vibrieren
            }
        }
        if (buzz && Nexus.prefs(c).getBoolean("bat_buzz", true)) {
            try { c.getSystemService(Vibrator.class).vibrate(VibrationEffect.createWaveform(new long[]{ 0, 150, 120, 150 }, -1)); } catch (Exception ignored) { }
        }
    }
}
