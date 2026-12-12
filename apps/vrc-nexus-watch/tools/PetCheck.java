package dev.ghostnode.nexuswatch;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/**
 * Prüfprogramm für das Fluffogotchi der Uhr am PC (javac + java, ohne Android) – wird von apps/vrc-nexus/tests/watchpet.test.js aufgerufen.
 * Gleiche Testfälle wie die Webseite (Kopien aus ghostnode-labs/ghostenode tools/tests/fixtures/):
 *   tools/fixtures/watchpet_merge.json – Abgleich (PHP wp_merge = JS FluffoMerge = Java PetSync)
 *   tools/fixtures/fluffo_rules.json   – Spielregeln (erzeugt aus dem Web-Spiel furhub-tama.js; Java Pet muss gleich rechnen)
 *   java … PetCheck <Ordner mit den Fixtures>   → je Fall „ok …“ / „FAIL …“, am Ende „pass=N fail=M“, Exit-Code 1 bei Fehlern
 */
final class PetCheck {
    static int pass = 0, fail = 0;
    static void t(boolean ok, String name, String why) { if (ok) pass++; else fail++; System.out.println((ok ? "ok   " : "FAIL ") + name + (ok || why == null ? "" : "  → " + why)); }

    /** gleich bis auf Schlüssel-Reihenfolge, leere Liste = leeres Objekt, Zahlen auf 1e-6 */
    @SuppressWarnings("unchecked")
    static String diff(Object a, Object b, String path) {
        boolean ea = (a instanceof Map && ((Map<?, ?>) a).isEmpty()) || (a instanceof List && ((List<?>) a).isEmpty());
        boolean eb = (b instanceof Map && ((Map<?, ?>) b).isEmpty()) || (b instanceof List && ((List<?>) b).isEmpty());
        if (ea && eb) return null;
        if (a instanceof Number && b instanceof Number) return Math.abs(((Number) a).doubleValue() - ((Number) b).doubleValue()) < 1e-6 ? null : path + ": " + a + " ≠ " + b;
        if (a instanceof Map && b instanceof Map) {
            Map<String, Object> x = (Map<String, Object>) a, y = (Map<String, Object>) b;
            if (!x.keySet().equals(y.keySet())) return path + ": Schlüssel " + x.keySet() + " ≠ " + y.keySet();
            for (String k : x.keySet()) { String d = diff(x.get(k), y.get(k), path + "." + k); if (d != null) return d; }
            return null;
        }
        if (a instanceof List && b instanceof List) {
            List<Object> x = (List<Object>) a, y = (List<Object>) b;
            if (x.size() != y.size()) return path + ": Länge " + x.size() + " ≠ " + y.size();
            for (int i = 0; i < x.size(); i++) { String d = diff(x.get(i), y.get(i), path + "[" + i + "]"); if (d != null) return d; }
            return null;
        }
        return (a == null ? b == null : a.equals(b)) ? null : path + ": " + a + " ≠ " + b;
    }

    @SuppressWarnings("unchecked")
    public static void main(String[] args) throws Exception {
        String dir = args.length > 0 ? args[0] : "tools/fixtures";
        Map<String, Object> mf = Json.obj(new String(Files.readAllBytes(Paths.get(dir, "watchpet_merge.json")), StandardCharsets.UTF_8));
        for (Object o : (List<Object>) mf.get("merge")) {
            Map<String, Object> c = (Map<String, Object>) o;
            String before = Json.str(c.get("a"));
            PetSync.Result r = PetSync.merge((Map<String, Object>) c.get("a"), (Map<String, Object>) c.get("b"));
            List<Object> conf = new ArrayList<>();
            for (PetSync.Conflict x : r.conflicts) { Map<String, Object> m = new java.util.LinkedHashMap<>(); m.put("id", x.id); m.put("side", x.side); m.put("name", x.slot.get("name") == null ? "" : x.slot.get("name")); conf.add(m); }
            String d = diff(r.state, c.get("state"), "state");
            if (d == null) d = diff(conf, c.get("conflicts"), "conflicts");
            if (d == null && !before.equals(Json.str(c.get("a")))) d = "Eingabe verändert";
            t(d == null, "Merge (Java): " + c.get("name"), d);
        }
        for (Object o : (List<Object>) mf.get("shift")) {
            Map<String, Object> c = (Map<String, Object>) o;
            String d = diff(PetSync.shift((Map<String, Object>) c.get("in"), ((Number) c.get("delta")).longValue()), c.get("out"), "out");
            t(d == null, "Uhrzeit-Versatz (Java): " + c.get("delta") + " ms", d);
        }
        Map<String, Object> rf = Json.obj(new String(Files.readAllBytes(Paths.get(dir, "fluffo_rules.json")), StandardCharsets.UTF_8));
        long t0 = ((Number) rf.get("t0")).longValue();
        for (Object o : (List<Object>) rf.get("cases")) {
            Map<String, Object> c = (Map<String, Object>) o;
            long clock = t0;
            Pet pet = new Pet((Map<String, Object>) Json.copy(c.get("start")), TimeZone.getTimeZone("UTC"), () -> 0.5, clock);
            pet.boot(clock);
            for (Object so : (List<Object>) c.get("steps")) {
                Map<String, Object> st = (Map<String, Object>) so;
                clock += ((Number) st.get("dt")).longValue();
                String a = (String) st.get("do");
                if ("tick".equals(a)) pet.tick(clock); else pet.act(a, (String) st.get("arg"), clock);
            }
            Map<String, Object> got = (Map<String, Object>) Json.copy(pet.slots().get("s1"));
            got.remove("log");
            String d = clock == ((Number) c.get("end")).longValue() ? diff(got, c.get("expect"), "slot") : "Uhrzeit am Ende";
            t(d == null, "Regeln (Java): " + c.get("name"), d);
        }
        // Json: Rundreise mit Sonderzeichen und großen Zahlen
        String js = "{\"a\":\"ä\\\"\\n🐾\",\"b\":[1,2.5,-3,1797045429000,true,null],\"c\":{}}";
        t(Json.str(Json.parse(js)).equals(js), "Json: Rundreise", Json.str(Json.parse(js)));
        System.out.println("pass=" + pass + " fail=" + fail);
        System.exit(fail > 0 ? 1 : 0);
    }
}
