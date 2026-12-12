package dev.ghostnode.nexuswatch;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.function.DoubleSupplier;

/**
 * 🐾 Fluffogotchi – Spielregeln für die Uhr. Portierung aus assets/js/furhub-tama.js (GhostNode, eigener Code): Verfall über Zeit,
 * Abklingzeiten, XP/Stufen/Münzen, Tod (Hardcore), Urlaub, Pause-Modus, Auto-Schlaf, Häufchen, Krankheit, Wachstum, Tages-Bonus
 * und die Aktionen Boop, Streicheln (Kraulen), Umarmen, Füttern, Spielen, Schlafen. Gleiche Testfälle wie das Web-Spiel
 * (tools/fixtures/fluffo_rules.json, erzeugt aus furhub-tama.js). Was die Uhr nicht kann (Shop, Minispiele, Bilder, Tricks …),
 * bleibt unverändert im Spielstand stehen – der Stand ist eine einfache Map, unbekannte Felder gehen nie verloren.
 * Reines Java (ohne Android): Uhrzeit, Zeitzone und Zufall kommen von außen.
 */
final class Pet {
    static final long H = 3600000L, DAY = 24 * H;
    static final String[] STATS = { "food", "fun", "clean", "love", "energy", "health" };
    /** Essen: Symbol, Name, Preis, Wirkung (wie FOODS im Web-Spiel) */
    static final Map<String, Object[]> FOODS = new LinkedHashMap<>();
    static {
        FOODS.put("kibble", new Object[]{ "🥣", "Trockenfutter", 0, new Object[]{ "food", 15 } });
        FOODS.put("treat", new Object[]{ "🍪", "Leckerli", 2, new Object[]{ "food", 8, "fun", 8, "love", 2 } });
        FOODS.put("meat", new Object[]{ "🍖", "Fleisch", 5, new Object[]{ "food", 30 } });
        FOODS.put("fish", new Object[]{ "🐟", "Fisch", 5, new Object[]{ "food", 30 } });
        FOODS.put("berries", new Object[]{ "🫐", "Beeren", 3, new Object[]{ "food", 18, "health", 3 } });
        FOODS.put("carrot", new Object[]{ "🥕", "Karotte", 3, new Object[]{ "food", 18, "health", 4 } });
        FOODS.put("cake", new Object[]{ "🍰", "Kuchen", 8, new Object[]{ "food", 20, "fun", 15, "health", -3 } });
        FOODS.put("pizza", new Object[]{ "🍕", "Pizza", 7, new Object[]{ "food", 35, "fun", 8, "health", -2 } });
    }
    /** Persönlichkeit → Verfall-Faktoren (PERS) */
    static final Map<String, Map<String, Double>> PERS = new HashMap<>();
    static {
        PERS.put("playful", Map.of("fun", 1.4)); PERS.put("hungry", Map.of("food", 1.4)); PERS.put("sleepy", Map.of("energy", 1.4));
        PERS.put("cuddly", Map.of("love", 1.6)); PERS.put("cheeky", Map.of("clean", 1.3));
    }
    static final Map<String, Double> DIFFS = Map.of("easy", 0.5, "normal", 1.0, "hard", 1.5, "hardcore", 2.0);
    static final Map<String, String> STAGES = new LinkedHashMap<>();
    static { STAGES.put("egg", "🥚 Ei"); STAGES.put("baby", "🍼 Baby"); STAGES.put("child", "🧸 Kind"); STAGES.put("teen", "🎒 Teenie"); STAGES.put("adult", "⭐ Erwachsen"); }
    static final Map<String, Long> COOLDOWN = Map.of("pat", 1200L, "hug", 3000L);

    final Map<String, Object> w;      // ganzer Spielstand { v, active, slots, savedAt, del, … }
    private final TimeZone tz;
    private final DoubleSupplier rnd;
    private final Map<String, Long> cool = new HashMap<>();
    private long lastBoop = 0;

    Pet(Map<String, Object> state, TimeZone tz, DoubleSupplier rnd, long now) {
        this.tz = tz; this.rnd = rnd;
        this.w = wrap(state, now);
    }

    // ---------- Hilfen für Map-Felder ----------
    @SuppressWarnings("unchecked") static Map<String, Object> m(Object v) { return v instanceof Map ? (Map<String, Object>) v : null; }
    static double n(Map<String, Object> p, String k) { Object v = p.get(k); return v instanceof Number ? ((Number) v).doubleValue() : 0; }
    static void put(Map<String, Object> p, String k, double v) { p.put(k, Json.num(v)); }
    static boolean truthy(Object v) {
        if (v == null) return false;
        if (v instanceof Boolean) return (Boolean) v;
        if (v instanceof Number) return ((Number) v).doubleValue() != 0;
        if (v instanceof String) return !((String) v).isEmpty();
        return true;
    }
    static boolean b(Map<String, Object> p, String k) { return truthy(p.get(k)); }
    static String s(Map<String, Object> p, String k) { Object v = p.get(k); return v == null ? "" : String.valueOf(v); }
    static double clamp(double v, double a, double b) { return Math.min(b, Math.max(a, v)); }
    @SuppressWarnings("unchecked") static List<Object> list(Map<String, Object> p, String k) { Object v = p.get(k); if (!(v instanceof List)) { v = new ArrayList<>(); p.put(k, v); } return (List<Object>) v; }
    static Map<String, Object> sub(Map<String, Object> p, String k) { Map<String, Object> x = m(p.get(k)); if (x == null) { x = new LinkedHashMap<>(); p.put(k, x); } return x; }
    static Map<String, Object> cfg(Map<String, Object> p) { return sub(p, "cfg"); }
    static boolean hc(Map<String, Object> p) { return b(cfg(p), "hardcore"); }
    static boolean has(Map<String, Object> p, String perm) { return list(p, "perm").contains(perm); }
    static double mult(Map<String, Object> p, String k) { Map<String, Double> x = PERS.get(s(p, "pers")); Double v = x != null ? x.get(k) : null; return v != null ? v : 1; }
    static double factor(Map<String, Object> p) { Double f = DIFFS.get(hc(p) ? "hardcore" : s(cfg(p), "diff")); return f != null ? f : 1; }

    String today(long now) { SimpleDateFormat f = new SimpleDateFormat("EEE MMM dd yyyy", Locale.US); f.setTimeZone(tz); return f.format(new java.util.Date(now)); }   // wie Date.toDateString()
    int hour(long now) { Calendar c = Calendar.getInstance(tz); c.setTimeInMillis(now); return c.get(Calendar.HOUR_OF_DAY); }

    static String stageOf(Map<String, Object> p, long now) {
        if (now < n(p, "hatchAt")) return "egg";
        double age = (now - n(p, "hatchAt")) * ("fast".equals(s(cfg(p), "growth")) ? 6 : 1);
        return age < DAY ? "baby" : age < 3 * DAY ? "child" : age < 7 * DAY ? "teen" : "adult";
    }

    // ---------- Spielstand ----------
    Map<String, Object> slots() { return sub(w, "slots"); }
    String activeId() { return s(w, "active"); }
    Map<String, Object> active() { return m(slots().get(activeId())); }

    /** neues Haustier wie fresh() im Web-Spiel (Zufallswerte aus rnd) */
    Map<String, Object> fresh(long now, Map<String, Object> cfgIn) {
        Map<String, Object> c = defCfg();
        if (cfgIn != null) c.putAll(cfgIn);
        if (truthy(c.get("hardcore"))) { c.put("diff", "hardcore"); c.put("time", "real"); c.put("poop", true); c.put("sick", true); c.put("vacation", false); }
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("v", 3L); p.put("name", "Fluffo"); p.put("born", now); p.put("hatchAt", now + 90000); p.put("last", now);
        p.put("food", 80L); p.put("fun", 80L); p.put("energy", 85L); p.put("clean", 90L); p.put("health", 100L); p.put("love", 30L);
        p.put("xp", 0L); p.put("level", 1L); p.put("coins", truthy(c.get("hardcore")) ? 10L : 20L); p.put("sleeping", false); p.put("sick", false); p.put("poops", 0L);
        p.put("nextPoop", Json.num(now + (2.5 + rnd.getAsDouble() * 1.5) * H));
        String[] pers = { "playful", "hungry", "sleepy", "cuddly", "cheeky" }, fav = { "meat", "fish", "berries", "carrot", "cake", "pizza" };
        p.put("pers", pers[(int) Math.floor(rnd.getAsDouble() * pers.length) % pers.length]); p.put("fav", fav[(int) Math.floor(rnd.getAsDouble() * fav.length) % fav.length]); p.put("voice", "yip");
        p.put("lookSrc", "avatar"); p.put("avatarSet", true); p.put("randomLook", new LinkedHashMap<>(Map.of("species", "fox"))); p.put("images", new LinkedHashMap<>()); p.put("hat", null);
        p.put("owned", new ArrayList<>()); p.put("perm", new ArrayList<>());
        Map<String, Object> inv = new LinkedHashMap<>(); inv.put("treat", 3L); inv.put("medicine", 1L); p.put("inv", inv);
        p.put("bg", "meadow"); p.put("shell", "#ff8fab");
        List<Object> log = new ArrayList<>(); log.add(new ArrayList<>(Arrays.asList(now, truthy(c.get("hardcore")) ? "💀 Ein Hardcore-Ei! Viel Glück …" : "🥚 Ein neues Ei!"))); p.put("log", log);
        Map<String, Object> st = new LinkedHashMap<>(); for (String k : new String[]{ "boops", "pats", "hugs", "feeds", "games", "cleaned" }) st.put(k, 0L); p.put("stat", st);
        p.put("daily", today(now)); p.put("stageSeen", "egg"); p.put("cfg", c); p.put("fx", new LinkedHashMap<>()); p.put("cheated", false); p.put("cheats", new ArrayList<>());
        p.put("dead", false); p.put("diedAt", 0L); p.put("created", now); p.put("lastNotify", 0L);
        return p;
    }
    static Map<String, Object> defCfg() {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("diff", "normal"); c.put("hardcore", false); c.put("time", "real"); c.put("growth", "normal"); c.put("poop", true); c.put("sick", true);
        c.put("autosleep", false); c.put("sound", true); c.put("bubbles", true); c.put("notify", false); c.put("vacation", false);
        return c;
    }
    /** fehlende Felder ergänzen (wie norm() im Web-Spiel; PHP liefert leere Objekte als []) */
    Map<String, Object> norm(Map<String, Object> x, long now) {
        boolean wasSet = x != null && truthy(x.get("avatarSet"));
        Map<String, Object> d = fresh(now, x != null ? m(x.get("cfg")) : null);
        if (x != null) d.putAll(x);
        for (String k : new String[]{ "images", "inv", "fx" }) if (m(d.get(k)) == null) d.put(k, new LinkedHashMap<>());
        Map<String, Object> c = defCfg(); Map<String, Object> cx = m(d.get("cfg")); if (cx != null) c.putAll(cx); d.put("cfg", c);
        if (truthy(c.get("hardcore"))) { c.put("diff", "hardcore"); c.put("time", "real"); c.put("poop", true); c.put("sick", true); c.put("vacation", false); }
        Map<String, Object> st = new LinkedHashMap<>(); for (String k : new String[]{ "boops", "pats", "hugs", "feeds", "games", "cleaned" }) st.put(k, 0L);
        Map<String, Object> sx = m(d.get("stat")); if (sx != null) st.putAll(sx); d.put("stat", st);
        for (String k : new String[]{ "owned", "perm", "log", "cheats" }) if (!(d.get(k) instanceof List)) d.put(k, new ArrayList<>());
        if (!wasSet) { if (!"custom".equals(s(d, "lookSrc"))) d.put("lookSrc", "avatar"); d.put("avatarSet", true); }
        return d;
    }
    static String newId(long now, DoubleSupplier r) { return "s" + Long.toString(now, 36) + Long.toString((long) (r.getAsDouble() * 46656), 36); }
    /** Spielstand v3 aus allem, was es gibt (v3, ein einzelnes Haustier, nichts) */
    Map<String, Object> wrap(Map<String, Object> src, long now) {
        Map<String, Object> srcSlots = src != null ? m(src.get("slots")) : null;
        if (src != null && (srcSlots != null || src.get("slots") instanceof List)) {
            Map<String, Object> out = new LinkedHashMap<>(src);
            out.put("v", 3L);
            Map<String, Object> slots = new LinkedHashMap<>();
            if (srcSlots != null) for (Map.Entry<String, Object> e : srcSlots.entrySet()) { Map<String, Object> p = m(e.getValue()); if (p != null) slots.put(e.getKey(), norm(p, now)); }
            out.put("slots", slots);
            if (!PetSync.isNum(out.get("savedAt"))) out.put("savedAt", 0L);
            if (m(out.get("del")) == null) out.put("del", new LinkedHashMap<>());
            if (!(out.get("active") instanceof String) || !slots.containsKey(out.get("active"))) out.put("active", slots.isEmpty() ? null : slots.keySet().iterator().next());
            if (out.get("active") == null) { String id = newId(now, rnd); slots.put(id, fresh(now, null)); out.put("active", id); }
            return out;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        String id = newId(now, rnd);
        Map<String, Object> slots = new LinkedHashMap<>(); slots.put(id, norm(src, now));
        out.put("v", 3L); out.put("active", id); out.put("slots", slots); out.put("savedAt", src != null && PetSync.isNum(src.get("savedAt")) ? src.get("savedAt") : 0L); out.put("del", new LinkedHashMap<>());
        return out;
    }

    // ---------- Zeit vergeht (decay im Web-Spiel) ----------
    void decay(Map<String, Object> p, long now) {
        double h = Math.min(72, Math.max(0, (now - n(p, "last")) / (double) H));
        p.put("last", now);
        if (b(p, "dead")) return;
        if ("egg".equals(stageOf(p, now))) return;
        Map<String, Object> c = cfg(p);
        boolean hc = hc(p);
        if (b(c, "vacation") && !hc) return;
        if ("pause".equals(s(c, "time")) && !hc && h > 2.0 / 60) h = 0;
        int hr = hour(now);
        if (b(c, "autosleep") && !b(p, "sleeping") && (hr >= 23 || hr < 7) && n(p, "energy") < 95) { p.put("sleeping", true); log(p, now, "🌙 Schlafenszeit – " + s(p, "name") + " geht ins Bett."); }
        if (b(c, "autosleep") && b(p, "sleeping") && hr >= 7 && hr < 23 && n(p, "energy") > 60) { p.put("sleeping", false); log(p, now, "☀️ Guten Morgen!"); }
        double f = factor(p);
        put(p, "food", n(p, "food") - 6 * h * mult(p, "food") * f);
        put(p, "fun", n(p, "fun") - 5 * h * mult(p, "fun") * f);
        put(p, "clean", n(p, "clean") - (3 + 2 * n(p, "poops")) * h * mult(p, "clean") * f);
        put(p, "love", n(p, "love") - 1.5 * h * mult(p, "love") * (has(p, "plush") ? 0.5 : 1) * f);
        put(p, "energy", n(p, "energy") + (b(p, "sleeping") ? 22 * h * (has(p, "bed") ? 1.4 : 1) : -4 * h * mult(p, "energy") * f));
        if (b(c, "poop")) {
            int guard = 0;
            while (now > n(p, "nextPoop") && guard++ < 10) { put(p, "poops", Math.min(4, n(p, "poops") + 1)); put(p, "nextPoop", n(p, "nextPoop") + (2.5 + rnd.getAsDouble() * 1.5) * H / Math.max(1, f * 0.8)); }
            if (n(p, "nextPoop") < now) put(p, "nextPoop", now + 2 * H);
        } else { p.put("poops", 0L); put(p, "nextPoop", now + 3 * H); }
        boolean bad = n(p, "food") < 20 || n(p, "clean") < 25 || n(p, "poops") >= 3;
        put(p, "health", n(p, "health") + (bad ? -5 * f : 1.5) * h - (b(p, "sick") ? 2 * h * f : 0));
        for (String k : STATS) put(p, k, clamp(n(p, k), 0, 100));
        if (b(sub(p, "fx"), "immortal")) for (String k : STATS) put(p, k, Math.max(25, n(p, k)));
        if (!hc) put(p, "health", Math.max(5, n(p, "health")));   // ohne Hardcore stirbt niemand
        if (b(c, "sick") && !b(p, "sick") && n(p, "health") < 30) { p.put("sick", true); log(p, now, "🤒 " + s(p, "name") + " ist krank geworden! Medizin hilft."); }
        if (!b(c, "sick")) p.put("sick", false);
        if (b(p, "sleeping") && n(p, "energy") >= 100 && !b(c, "autosleep")) { p.put("sleeping", false); log(p, now, "☀️ " + s(p, "name") + " ist ausgeschlafen!"); }
        if (hc && n(p, "health") <= 0) {
            p.put("dead", true); p.put("diedAt", now); p.put("sleeping", false); p.put("sick", false); p.put("poops", 0L);
            log(p, now, "🌈 " + s(p, "name") + " ist über die Regenbogenbrücke gegangen.");
            return;
        }
        String st = stageOf(p, now);
        if (!st.equals(s(p, "stageSeen"))) {
            if ("egg".equals(s(p, "stageSeen"))) log(p, now, "🐣 " + s(p, "name") + " ist geschlüpft! Hallo Welt!");
            else log(p, now, "🎉 " + s(p, "name") + " ist jetzt " + STAGES.get(st).split(" ")[1] + "!");
            p.put("stageSeen", st);
        }
    }
    static void log(Map<String, Object> p, long now, String t) {
        List<Object> l = list(p, "log");
        l.add(0, new ArrayList<>(Arrays.asList(now, t)));
        while (l.size() > 40) l.remove(l.size() - 1);
    }

    /** Start: Tages-Bonus und Verfall für alle Haustiere (boot im Web-Spiel) */
    String boot(long now) {
        String msg = null, t = today(now);
        for (Map.Entry<String, Object> e : slots().entrySet()) {
            Map<String, Object> p = m(e.getValue());
            if (p == null || t.equals(s(p, "daily"))) continue;
            p.put("daily", t);
            if (!b(p, "dead") && !"egg".equals(stageOf(p, now))) { put(p, "coins", n(p, "coins") + 10); if (e.getKey().equals(activeId())) msg = "🪙 Täglicher Besuchs-Bonus: +10 Münzen!"; }
        }
        tick(now);
        return msg;
    }
    /** Zeit vergehen lassen (alle Haustiere); zählt nicht als Änderung (upd bleibt) */
    void tick(long now) {
        for (Object o : slots().values()) { Map<String, Object> p = m(o); if (p != null) decay(p, now); }
        w.put("savedAt", now);
    }
    /** Änderung des aktiven Haustiers: upd setzen (Abgleich „was neuer ist, gewinnt“) */
    void touch(long now) { Map<String, Object> p = active(); if (p != null) p.put("upd", now); w.put("savedAt", now); }

    private boolean cd(String k, long now) { Long last = cool.get(k); if (last != null && now - last < COOLDOWN.getOrDefault(k, 0L)) return false; cool.put(k, now); return true; }
    private void xp(Map<String, Object> p, int add, long now) {
        put(p, "xp", n(p, "xp") + add);
        while (n(p, "xp") >= n(p, "level") * 50) {
            put(p, "xp", n(p, "xp") - n(p, "level") * 50); put(p, "level", n(p, "level") + 1); put(p, "coins", n(p, "coins") + 10);
            log(p, now, "🎉 Stufe " + (long) n(p, "level") + "! +10 🪙");
        }
    }

    /** Aktion am aktiven Haustier (act im Web-Spiel): boop, pat, hug, feed (arg = Essen), play, sleep → Text für die Sprechblase */
    String act(String a, String arg, long now) {
        Map<String, Object> p = active();
        if (p == null) return null;
        decay(p, now);
        String st = stageOf(p, now), nm = s(p, "name");
        Map<String, Object> c = cfg(p);
        if (b(p, "dead")) return "🌈 " + nm + " ruht in Frieden. Ein neues Ei legst du auf der Webseite.";
        if (b(c, "vacation") && !hc(p) && !"boop".equals(a)) return "🏖️ " + nm + " ist im Urlaub.";
        if ("egg".equals(st)) {
            if ("boop".equals(a) || "pat".equals(a) || "hug".equals(a)) { put(p, "hatchAt", n(p, "hatchAt") - 6000); touch(now); return "*knack* Das Ei wackelt …"; }
            return "Erst muss das Ei schlüpfen! Wärm es mit Boops. 🥚";
        }
        if (b(p, "sleeping") && !"sleep".equals(a) && !"clean".equals(a)) return "boop".equals(a) ? "*schnarch* … 💤" : "Pssst … " + nm + " schläft. 💤";
        Map<String, Object> stat = sub(p, "stat");
        String say;
        switch (a) {
            case "boop": {
                if (now - lastBoop > 250) { put(p, "love", clamp(n(p, "love") + 1, 0, 100)); put(p, "fun", clamp(n(p, "fun") + 1, 0, 100)); }
                lastBoop = now; put(stat, "boops", n(stat, "boops") + 1);
                if ((long) n(stat, "boops") % 25 == 0) put(p, "coins", n(p, "coins") + 1);
                say = "boop! 👃";
                break;
            }
            case "pat":
                if (!cd("pat", now)) return null;
                put(p, "love", clamp(n(p, "love") + 3 * ("cuddly".equals(s(p, "pers")) ? 1.5 : 1), 0, 100)); put(p, "fun", clamp(n(p, "fun") + 4, 0, 100));
                put(stat, "pats", n(stat, "pats") + 1); xp(p, 1, now);
                say = "*lehnt sich in die Hand* 💖";
                break;
            case "hug":
                if (!cd("hug", now)) return null;
                put(p, "love", clamp(n(p, "love") + 5, 0, 100)); put(p, "fun", clamp(n(p, "fun") + 3, 0, 100)); put(stat, "hugs", n(stat, "hugs") + 1); xp(p, 2, now);
                say = "*kuschel* 🫂";
                break;
            case "feed": {
                String k = arg == null || arg.isEmpty() ? "kibble" : arg;
                Object[] f = FOODS.get(k);
                if (f == null) return null;
                Map<String, Object> inv = sub(p, "inv");
                if (!"kibble".equals(k) && !(n(inv, k) > 0)) return "Davon hast du nichts mehr. 🛒";
                if (n(p, "food") > 95) return nm + " ist pappsatt. *bäuerchen*";
                if (!"kibble".equals(k)) put(inv, k, n(inv, k) - 1);
                Object[] eff = (Object[]) f[3];
                for (int i = 0; i < eff.length; i += 2) put(p, (String) eff[i], clamp(n(p, (String) eff[i]) + ((Number) eff[i + 1]).doubleValue(), 0, 100));
                put(stat, "feeds", n(stat, "feeds") + 1); xp(p, 5, now);
                if (k.equals(s(p, "fav"))) { put(p, "fun", clamp(n(p, "fun") + 10, 0, 100)); put(p, "love", clamp(n(p, "love") + 3, 0, 100)); say = f[0] + " Lieblingsessen!! 😍"; log(p, now, say); }
                else say = f[0] + " Mampf!";
                break;
            }
            case "play":
                if (n(p, "energy") < 15) return nm + " ist zu müde zum Spielen. 😴";
                put(p, "fun", clamp(n(p, "fun") + 20 * ("playful".equals(s(p, "pers")) ? 1.3 : 1) * (has(p, "ball") ? 1.25 : 1), 0, 100));
                put(p, "energy", clamp(n(p, "energy") - 12, 0, 100)); put(p, "food", clamp(n(p, "food") - 6, 0, 100)); put(p, "clean", clamp(n(p, "clean") - 6, 0, 100)); xp(p, 8, now);
                put(stat, "games", n(stat, "games") + 1);
                say = (has(p, "ball") ? "⚽" : "🎾") + " *jagt den Ball*";
                break;
            case "sleep":
                p.put("sleeping", !b(p, "sleeping"));
                say = b(p, "sleeping") ? nm + " kuschelt sich ein. Gute Nacht! 🌙" : nm + " wurde geweckt. *gähn*";
                log(p, now, say);
                break;
            default: return null;
        }
        touch(now);
        return say;
    }

    // ---------- Anzeige ----------
    static String emotion(Map<String, Object> p, long now) {
        if (b(p, "dead") || b(p, "sleeping")) return "sleepy";
        if (b(p, "sick") || n(p, "health") < 35) return "sad";
        if (Math.min(n(p, "food"), Math.min(n(p, "fun"), n(p, "clean"))) < 15 || n(p, "love") < 8) return "angry";
        if (n(p, "energy") < 20) return "sleepy";
        double avg = (n(p, "food") + n(p, "fun") + n(p, "clean") + n(p, "energy") + n(p, "health")) / 5;
        return avg > 70 ? "happy" : avg < 35 ? "sad" : "neutral";
    }
    static List<String> needs(Map<String, Object> p, long now) {
        List<String> out = new ArrayList<>();
        if (b(p, "dead")) { out.add("🌈"); return out; }
        if ("egg".equals(stageOf(p, now))) return out;
        if (b(cfg(p), "vacation") && !hc(p)) { out.add("🏖️"); return out; }
        if (n(p, "food") < 25) out.add("🍖"); if (n(p, "fun") < 25) out.add("🎾"); if (n(p, "clean") < 25) out.add("🛁");
        if (n(p, "energy") < 20 && !b(p, "sleeping")) out.add("😴"); if (n(p, "poops") > 0) out.add("💩"); if (b(p, "sick")) out.add("🤒"); if (n(p, "love") < 15) out.add("💔");
        return out;
    }
}
