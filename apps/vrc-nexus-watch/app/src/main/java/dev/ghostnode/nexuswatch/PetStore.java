package dev.ghostnode.nexuswatch;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;

import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * 🐾 Fluffogotchi auf der Uhr – lokale Ablage (eigene Umsetzung):
 *  - Spielstand als JSON-Datei „pet.json“, atomar geschrieben (android.util.AtomicFile: neue Datei, dann Umbenennen) –
 *    ein Absturz hinterlässt nie eine halbe Datei. Unbekannte Felder bleiben erhalten (Json-Map).
 *  - GhostNode-Zugang (Geräte-Token, nur für das Haustier) und die laufende Anmeldung (poll_id) verschlüsselt mit einem
 *    AES-256-GCM-Schlüssel im Android Keystore (verlässt die Uhr nie, nicht exportierbar). In den Einstellungen liegt nur „v1:IV:Chiffrat“.
 *  - Abgleich-Status (Uhrzeit-Versatz, letzter Abgleich, Fehler) in den Einstellungen „pet“.
 */
final class PetStore {
    private static final String KEY_ALIAS = "gn_pet_token_v1";
    private static final Object LOCK = new Object();

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("pet", Context.MODE_PRIVATE); }
    private static AtomicFile file(Context c) { return new AtomicFile(new java.io.File(c.getFilesDir(), "pet.json")); }

    /** gespeicherter Spielstand oder null (noch keiner) */
    static Map<String, Object> load(Context c) {
        synchronized (LOCK) {
            try { return Json.obj(new String(file(c).readFully(), StandardCharsets.UTF_8)); }
            catch (FileNotFoundException e) { return null; }
            catch (Exception e) { return null; }   // beschädigt: AtomicFile hat ggf. die Sicherung schon zurückgeholt
        }
    }
    static boolean exists(Context c) { return file(c).getBaseFile().exists(); }
    static void save(Context c, Map<String, Object> w) {
        synchronized (LOCK) {
            AtomicFile f = file(c);
            FileOutputStream o = null;
            try {
                o = f.startWrite();
                o.write(Json.str(w).getBytes(StandardCharsets.UTF_8));
                f.finishWrite(o);
            } catch (Exception e) { if (o != null) f.failWrite(o); }
        }
    }

    // ---------- Abgleich-Status ----------
    /** gemessener Versatz Server − Uhr in ms (0, wenn |Versatz| ≤ 60 s) */
    static long offset(Context c) { return prefs(c).getLong("offset", 0); }
    static void setOffset(Context c, long off) { prefs(c).edit().putLong("offset", Math.abs(off) > 60000 ? off : 0).apply(); }
    static boolean dirty(Context c) { return prefs(c).getBoolean("dirty", false); }
    static void setDirty(Context c, boolean d) { prefs(c).edit().putBoolean("dirty", d).apply(); }

    // ---------- Zugang (verschlüsselt) ----------
    static boolean connected(Context c) { return !prefs(c).getString("tok", "").isEmpty(); }
    static String token(Context c) { return open(prefs(c).getString("tok", "")); }
    static void setToken(Context c, String token, String user) {
        prefs(c).edit().putString("tok", seal(token)).putString("user", user).remove("poll").remove("code").remove("code_exp").putBoolean("lost", false).apply();
    }
    static void clearToken(Context c, boolean lost) {
        prefs(c).edit().remove("tok").remove("user").remove("poll").remove("code").remove("code_exp").putBoolean("lost", lost).apply();
    }
    static String pollId(Context c) { return open(prefs(c).getString("poll", "")); }
    static void setPairing(Context c, String code, String poll, long expiresMs) { prefs(c).edit().putString("code", code).putString("poll", seal(poll)).putLong("code_exp", expiresMs).apply(); }
    static void clearPairing(Context c) { prefs(c).edit().remove("code").remove("poll").remove("code_exp").apply(); }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }
    private static String seal(String plain) {
        if (plain == null || plain.isEmpty()) return "";
        try {
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.ENCRYPT_MODE, key());   // zufälliger IV vom Keystore
            byte[] ct = ci.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return "v1:" + Base64.encodeToString(ci.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
        } catch (Exception e) { throw new IllegalStateException("Schlüsselspeicher der Uhr nicht verfügbar."); }
    }
    private static String open(String box) {
        if (box == null || !box.startsWith("v1:")) return "";
        try {
            String[] p = box.split(":");
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(p[1], Base64.NO_WRAP)));
            return new String(ci.doFinal(Base64.decode(p[2], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }   // Schlüssel weg (z. B. Werksreset der Sperre) → neu verbinden
    }
}
