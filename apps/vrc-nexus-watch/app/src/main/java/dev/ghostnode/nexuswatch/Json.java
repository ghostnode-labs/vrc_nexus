package dev.ghostnode.nexuswatch;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Kleiner JSON-Leser/-Schreiber für das Fluffogotchi (eigene Umsetzung, ohne Bibliotheken – läuft auf der Uhr und im
 * Prüfprogramm am PC). Objekte → LinkedHashMap (Reihenfolge bleibt), Listen → ArrayList, Zahlen → Long (ganzzahlig) oder Double.
 * Unbekannte Felder bleiben damit beim Speichern einfach erhalten.
 */
final class Json {
    private final String s;
    private int i;
    private Json(String s) { this.s = s; }

    static Object parse(String text) {
        Json j = new Json(text);
        j.ws();
        Object v = j.value(0);
        j.ws();
        if (j.i != j.s.length()) throw new IllegalArgumentException("JSON: Rest nach Position " + j.i);
        return v;
    }
    @SuppressWarnings("unchecked")
    static Map<String, Object> obj(String text) {
        Object v = parse(text);
        if (!(v instanceof Map)) throw new IllegalArgumentException("JSON: Objekt erwartet");
        return (Map<String, Object>) v;
    }

    private void ws() { while (i < s.length() && " \t\r\n".indexOf(s.charAt(i)) >= 0) i++; }
    private char peek() { if (i >= s.length()) throw new IllegalArgumentException("JSON: unerwartetes Ende"); return s.charAt(i); }
    private void expect(char c) { if (peek() != c) throw new IllegalArgumentException("JSON: '" + c + "' erwartet bei " + i); i++; }

    private Object value(int depth) {
        if (depth > 64) throw new IllegalArgumentException("JSON: zu tief verschachtelt");
        char c = peek();
        switch (c) {
            case '{': {
                i++; Map<String, Object> m = new LinkedHashMap<>(); ws();
                if (peek() == '}') { i++; return m; }
                while (true) {
                    ws(); String k = string(); ws(); expect(':'); ws();
                    m.put(k, value(depth + 1)); ws();
                    if (peek() == ',') { i++; continue; }
                    expect('}'); return m;
                }
            }
            case '[': {
                i++; List<Object> l = new ArrayList<>(); ws();
                if (peek() == ']') { i++; return l; }
                while (true) {
                    ws(); l.add(value(depth + 1)); ws();
                    if (peek() == ',') { i++; continue; }
                    expect(']'); return l;
                }
            }
            case '"': return string();
            case 't': lit("true"); return Boolean.TRUE;
            case 'f': lit("false"); return Boolean.FALSE;
            case 'n': lit("null"); return null;
            default: return number();
        }
    }
    private void lit(String w) { if (!s.startsWith(w, i)) throw new IllegalArgumentException("JSON: ungültig bei " + i); i += w.length(); }
    private String string() {
        expect('"');
        StringBuilder b = new StringBuilder();
        while (true) {
            char c = peek(); i++;
            if (c == '"') return b.toString();
            if (c < 0x20) throw new IllegalArgumentException("JSON: Steuerzeichen in Text");
            if (c != '\\') { b.append(c); continue; }
            char e = peek(); i++;
            switch (e) {
                case '"': b.append('"'); break;
                case '\\': b.append('\\'); break;
                case '/': b.append('/'); break;
                case 'b': b.append('\b'); break;
                case 'f': b.append('\f'); break;
                case 'n': b.append('\n'); break;
                case 'r': b.append('\r'); break;
                case 't': b.append('\t'); break;
                case 'u':
                    if (i + 4 > s.length()) throw new IllegalArgumentException("JSON: \\u unvollständig");
                    b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
                default: throw new IllegalArgumentException("JSON: ungültiges Escape");
            }
        }
    }
    private Object number() {
        int st = i;
        if (peek() == '-') i++;
        boolean frac = false;
        while (i < s.length()) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') { i++; continue; }
            if (c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-') { frac = true; i++; continue; }
            break;
        }
        String t = s.substring(st, i);
        if (t.isEmpty() || t.equals("-")) throw new IllegalArgumentException("JSON: Zahl erwartet bei " + st);
        if (!frac) { try { return Long.parseLong(t); } catch (NumberFormatException e) { /* zu groß → Double */ } }
        double d = Double.parseDouble(t);
        if (Double.isNaN(d) || Double.isInfinite(d)) throw new IllegalArgumentException("JSON: Zahl ungültig");
        return d;
    }

    // ---------- Schreiben ----------
    static String str(Object v) { StringBuilder b = new StringBuilder(); write(b, v); return b.toString(); }
    @SuppressWarnings("unchecked")
    private static void write(StringBuilder b, Object v) {
        if (v == null) { b.append("null"); return; }
        if (v instanceof String) { quote(b, (String) v); return; }
        if (v instanceof Boolean) { b.append(((Boolean) v) ? "true" : "false"); return; }
        if (v instanceof Double || v instanceof Float) {
            double d = ((Number) v).doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d)) b.append("null");
            else if (d == Math.rint(d) && Math.abs(d) < 9007199254740992d) b.append((long) d);
            else b.append(d);
            return;
        }
        if (v instanceof Number) { b.append(((Number) v).longValue()); return; }
        if (v instanceof Map) {
            b.append('{'); boolean first = true;
            for (Map.Entry<String, Object> e : ((Map<String, Object>) v).entrySet()) {
                if (!first) b.append(','); first = false;
                quote(b, e.getKey()); b.append(':'); write(b, e.getValue());
            }
            b.append('}'); return;
        }
        if (v instanceof List) {
            b.append('['); boolean first = true;
            for (Object o : (List<Object>) v) { if (!first) b.append(','); first = false; write(b, o); }
            b.append(']'); return;
        }
        quote(b, String.valueOf(v));
    }
    private static void quote(StringBuilder b, String t) {
        b.append('"');
        for (int k = 0; k < t.length(); k++) {
            char c = t.charAt(k);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20 || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
    }

    /** tiefe Kopie (Maps/Listen) */
    @SuppressWarnings("unchecked")
    static Object copy(Object v) {
        if (v instanceof Map) { Map<String, Object> m = new LinkedHashMap<>(); for (Map.Entry<String, Object> e : ((Map<String, Object>) v).entrySet()) m.put(e.getKey(), copy(e.getValue())); return m; }
        if (v instanceof List) { List<Object> l = new ArrayList<>(); for (Object o : (List<Object>) v) l.add(copy(o)); return l; }
        return v;
    }
    /** Zahl in der knappsten Form (ganzzahlig → Long) */
    static Object num(double d) { return d == Math.rint(d) && Math.abs(d) < 9007199254740992d ? (Object) (long) d : (Object) d; }
}
