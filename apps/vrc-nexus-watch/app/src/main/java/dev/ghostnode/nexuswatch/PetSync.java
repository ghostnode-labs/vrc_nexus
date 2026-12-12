package dev.ghostnode.nexuswatch;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Fluffogotchi-Abgleich „was neuer ist, gewinnt“ je Haustier (Slot). Portierung aus assets/js/fluffo-merge.js bzw.
 * inc/modules/watchpet.php der Webseite (GhostNode, eigener Code) – gleiche Regel, gleiche Testfälle (tools/fixtures/watchpet_merge.json):
 *  - merge(A, B): B gewinnt einen Slot nur, wenn er echt neuer ist (upd, sonst savedAt des Stands); Slots nur einer Seite werden übernommen;
 *    Grabsteine „del“ {id: ms} entfernen Slots, die danach nicht mehr geändert wurden; „active“ vom insgesamt neueren Stand;
 *    höchstens 6 Slots; Konflikte über „bas“ (upd des zuletzt abgeglichenen Stands).
 *  - shift(W, delta): Zeitfelder um delta ms verschieben (Uhrzeit-Versatz der Uhr gegenüber dem Server).
 * Reines Java (ohne Android) – geprüft am PC mit tools/PetCheck.java.
 */
final class PetSync {
    static final int MAX_SLOTS = 6;
    /** nie als Slot-Kennung (JS-Prototyp-Namen; gleiche Liste wie Webseite) */
    static final java.util.Set<String> BAD_IDS = new java.util.HashSet<>(java.util.Arrays.asList("__proto__", "constructor", "prototype"));
    static final String[] SHIFT_KEYS = { "upd", "bas", "last", "hatchAt", "nextPoop", "born", "created", "diedAt" };

    static final class Conflict {
        final String id, side; final Map<String, Object> slot;
        Conflict(String id, String side, Map<String, Object> slot) { this.id = id; this.side = side; this.slot = slot; }
    }
    static final class Result {
        final Map<String, Object> state; final List<Conflict> conflicts;
        Result(Map<String, Object> s, List<Conflict> c) { state = s; conflicts = c; }
    }

    static boolean isNum(Object v) { return v instanceof Number && !Double.isNaN(((Number) v).doubleValue()) && !Double.isInfinite(((Number) v).doubleValue()); }
    static double d(Object v) { return ((Number) v).doubleValue(); }
    @SuppressWarnings("unchecked")
    static Map<String, Object> asObj(Object v) { return v instanceof Map ? (Map<String, Object>) v : null; }
    static double eff(Map<String, Object> p, double t) { return p != null && isNum(p.get("upd")) ? d(p.get("upd")) : t; }

    @SuppressWarnings("unchecked")
    static Result merge(Map<String, Object> a, Map<String, Object> b) {
        if (a == null) a = new LinkedHashMap<>();
        if (b == null) b = new LinkedHashMap<>();
        double ta = isNum(a.get("savedAt")) ? d(a.get("savedAt")) : 0, tb = isNum(b.get("savedAt")) ? d(b.get("savedAt")) : 0;
        Map<String, Object> sa = asObj(a.get("slots")), sb = asObj(b.get("slots"));
        if (sa == null) sa = new LinkedHashMap<>();
        if (sb == null) sb = new LinkedHashMap<>();
        Map<String, Double> del = new LinkedHashMap<>();
        for (Object dd : new Object[]{ a.get("del"), b.get("del") }) {
            Map<String, Object> m = asObj(dd);
            if (m == null) continue;
            for (Map.Entry<String, Object> e : m.entrySet()) if (!BAD_IDS.contains(e.getKey()) && isNum(e.getValue()) && (!del.containsKey(e.getKey()) || d(e.getValue()) > del.get(e.getKey()))) del.put(e.getKey(), d(e.getValue()));
        }
        Map<String, Object> out = (Map<String, Object>) Json.copy(tb > ta ? b : a);
        Map<String, Object> slots = new LinkedHashMap<>();
        Map<String, Object[]> from = new LinkedHashMap<>();
        List<Conflict> conf = new ArrayList<>();
        List<String> ids = new ArrayList<>(sa.keySet());
        for (String id : sb.keySet()) if (!sa.containsKey(id)) ids.add(id);
        for (String id : ids) {
            if (BAD_IDS.contains(id)) continue;
            Map<String, Object> x = asObj(sa.get(id)), y = asObj(sb.get(id));
            if (x == null && y == null) continue;
            double ux = x != null ? eff(x, ta) : -1, uy = y != null ? eff(y, tb) : -1, u;
            Map<String, Object> win; String side;
            if (x != null && y != null) {
                double bas = isNum(y.get("bas")) ? d(y.get("bas")) : -1;
                if (uy > ux) { win = y; side = "b"; if (bas < ux) conf.add(new Conflict(id, "a", (Map<String, Object>) Json.copy(x))); }
                else { win = x; side = "a"; if (uy < ux && uy > bas) conf.add(new Conflict(id, "b", (Map<String, Object>) Json.copy(y))); }
                u = "a".equals(side) ? ux : uy;
            } else if (x != null) { win = x; side = "a"; u = ux; }
            else { win = y; side = "b"; u = uy; }
            if (del.containsKey(id) && del.get(id) >= u) continue;   // gelöscht und danach nicht mehr geändert
            slots.put(id, Json.copy(win)); from.put(id, new Object[]{ side, u });
        }
        if (slots.size() > MAX_SLOTS) {
            List<String> order = new ArrayList<>(slots.keySet());
            order.sort((p, q) -> { int c = Double.compare((Double) from.get(q)[1], (Double) from.get(p)[1]); return c != 0 ? c : p.compareTo(q); });
            for (String id : order.subList(MAX_SLOTS, order.size())) { conf.add(new Conflict(id, (String) from.get(id)[0], (Map<String, Object>) slots.get(id))); slots.remove(id); }
        }
        if (del.size() > 30) {
            List<String> dk = new ArrayList<>(del.keySet());
            final Map<String, Double> dm = del;
            dk.sort((p, q) -> Double.compare(dm.get(q), dm.get(p)));
            java.util.Set<String> keep = new java.util.HashSet<>(dk.subList(0, 30));
            del.keySet().removeIf(k -> !keep.contains(k));
        }
        Object act = tb > ta ? b.get("active") : a.get("active");
        Object oth = tb > ta ? a.get("active") : b.get("active");
        if (!(act instanceof String) || !slots.containsKey(act)) act = oth instanceof String && slots.containsKey(oth) ? oth : (slots.isEmpty() ? null : slots.keySet().iterator().next());
        Map<String, Object> delOut = new LinkedHashMap<>();
        for (Map.Entry<String, Double> e : del.entrySet()) delOut.put(e.getKey(), Json.num(e.getValue()));
        out.put("v", 3L); out.put("slots", slots); out.put("active", act); out.put("savedAt", Json.num(Math.max(ta, tb))); out.put("del", delOut);
        return new Result(out, conf);
    }

    /** Zeitfelder um delta ms verschieben (Kopie) */
    @SuppressWarnings("unchecked")
    static Map<String, Object> shift(Map<String, Object> w0, long delta) {
        Map<String, Object> w = (Map<String, Object>) Json.copy(w0);
        if (delta == 0) return w;
        if (isNum(w.get("savedAt")) && d(w.get("savedAt")) > 0) w.put("savedAt", Json.num(d(w.get("savedAt")) + delta));
        Map<String, Object> del = asObj(w.get("del"));
        if (del != null) for (Map.Entry<String, Object> e : del.entrySet()) if (isNum(e.getValue())) e.setValue(Json.num(d(e.getValue()) + delta));
        Map<String, Object> slots = asObj(w.get("slots"));
        if (slots != null) for (Object o : slots.values()) {
            Map<String, Object> p = asObj(o);
            if (p == null) continue;
            for (String k : SHIFT_KEYS) if (isNum(p.get(k)) && d(p.get(k)) > 0) p.put(k, Json.num(d(p.get(k)) + delta));
        }
        return w;
    }
}
