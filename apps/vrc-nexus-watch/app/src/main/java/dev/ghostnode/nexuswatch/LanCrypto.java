package dev.ghostnode.nexuswatch;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 9.4: Sichere Verbindung zum PC („NXL1“) – Gegenstück zu apps/vrc-nexus/backend/lanlink.js (eigene Umsetzung, nur Java-Standard-Krypto).
 * Kopplung: ECDH P-256 + Code → Schlüssel K (wird nie übertragen). Danach jede Anfrage mit HMAC-SHA256 signiert, Rumpf und Antwort
 * mit AES-256-GCM versiegelt. Gleiche Testvektoren wie in Node (tests/lanlink.test.js → LanCryptoCheck.java).
 * Ohne Android-Abhängigkeiten, damit es auch am PC mit javac geprüft werden kann.
 */
final class LanCrypto {
    private static final SecureRandom RNG = new SecureRandom();
    private static final byte[] ZERO = new byte[32];
    private LanCrypto() {}

    static String b64(byte[] b) { return Base64.getEncoder().encodeToString(b); }
    static byte[] unb64(String s) { return Base64.getDecoder().decode(s); }
    static byte[] utf8(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    static String hex(byte[] b) { StringBuilder sb = new StringBuilder(); for (byte x : b) sb.append(String.format("%02x", x & 0xff)); return sb.toString(); }
    static byte[] random(int n) { byte[] b = new byte[n]; RNG.nextBytes(b); return b; }

    static byte[] sha256(byte[] b) throws Exception { return MessageDigest.getInstance("SHA-256").digest(b); }
    static byte[] hmac(byte[] key, byte[] data) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(key.length == 0 ? ZERO : key, "HmacSHA256"));   // leerer Schlüssel = 32 Nullbytes (gleich nach RFC 2104)
        return m.doFinal(data);
    }
    /** HKDF-SHA256 (RFC 5869), Länge ≤ 32 reicht hier */
    static byte[] hkdf(byte[] ikm, byte[] salt, String info, int len) throws Exception {
        byte[] prk = hmac(salt, ikm);
        byte[] in = new byte[utf8(info).length + 1];
        System.arraycopy(utf8(info), 0, in, 0, in.length - 1);
        in[in.length - 1] = 1;
        byte[] t = hmac(prk, in), out = new byte[len];
        System.arraycopy(t, 0, out, 0, len);
        return out;
    }
    static byte[] encKey(byte[] k) throws Exception { return hkdf(k, ZERO, "nxl1-enc", 32); }
    static byte[] macKey(byte[] k) throws Exception { return hkdf(k, ZERO, "nxl1-mac", 32); }

    /** AES-256-GCM: base64(iv12 | Chiffretext | Tag16) */
    static String seal(byte[] key, String aad, byte[] data, byte[] iv) throws Exception {
        if (iv == null) iv = random(12);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        c.updateAAD(utf8(aad));
        byte[] ct = c.doFinal(data), out = new byte[12 + ct.length];
        System.arraycopy(iv, 0, out, 0, 12);
        System.arraycopy(ct, 0, out, 12, ct.length);
        return b64(out);
    }
    static byte[] open(byte[] key, String aad, String s) throws Exception {
        byte[] b = unb64(s.trim());
        if (b.length < 28) throw new Exception("Antwort nicht lesbar.");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, b, 0, 12));
        c.updateAAD(utf8(aad));
        return c.doFinal(b, 12, b.length - 12);
    }

    // ---------- Kopplung ----------
    static final class Pairing {
        final KeyPair kp; final String epub; final String code;
        Pairing(String code) throws Exception {
            KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
            g.initialize(new ECGenParameterSpec("secp256r1"));
            this.kp = g.generateKeyPair(); this.code = code;
            this.epub = b64(point((ECPublicKey) kp.getPublic()));
        }
        String proof() throws Exception { return proofOf(code, "nxl1-pair|", epub); }
        /** Schlüssel K aus der Antwort des PCs */
        byte[] key(String serverPub) throws Exception {
            KeyAgreement ka = KeyAgreement.getInstance("ECDH");
            ka.init(kp.getPrivate());
            ka.doPhase(fromPoint(unb64(serverPub), (ECPublicKey) kp.getPublic()), true);
            byte[] shared = ka.generateSecret();
            return pairKey(shared, code, "nxl1", "nxl1-key|" + epub + "|" + serverPub);
        }
    }
    static String proofOf(String code, String label, String epub) throws Exception { return hex(hmac(utf8(code), utf8(label + epub))); }
    static byte[] pairKey(byte[] shared, String code, String prefix, String info) throws Exception { return hkdf(shared, sha256(utf8(prefix + "|" + code)), info, 32); }

    static byte[] point(ECPublicKey k) {
        byte[] out = new byte[65]; out[0] = 4;
        put(k.getW().getAffineX(), out, 1); put(k.getW().getAffineY(), out, 33);
        return out;
    }
    private static void put(BigInteger v, byte[] out, int off) {
        byte[] b = v.toByteArray();
        int n = Math.min(b.length, 32);
        System.arraycopy(b, b.length - n, out, off + 32 - n, n);
    }
    static PublicKey fromPoint(byte[] p, ECPublicKey ref) throws Exception {
        if (p.length != 65 || p[0] != 4) throw new Exception("Ungültiger Schlüssel.");
        byte[] x = new byte[32], y = new byte[32];
        System.arraycopy(p, 1, x, 0, 32); System.arraycopy(p, 33, y, 0, 32);
        ECPublicKeySpec spec = new ECPublicKeySpec(new ECPoint(new BigInteger(1, x), new BigInteger(1, y)), ref.getParams());
        return KeyFactory.getInstance("EC").generatePublic(spec);
    }

    // ---------- Anfragen ----------
    static final class Signed {
        String ts, nonce, sig, raw; byte[] enc;
        String openResponse(String body) throws Exception { return new String(open(enc, "res|" + nonce, body), StandardCharsets.UTF_8); }
    }
    static String sigBase(String method, String path, String ts, String nonce, String id, String raw) throws Exception {
        return "nxl1|" + method + "|" + path + "|" + ts + "|" + nonce + "|" + id + "|" + hex(sha256(utf8(raw == null ? "" : raw)));
    }
    /** body == null → GET ohne Rumpf */
    static Signed sign(byte[] key, String id, String method, String path, String body, String ts, String nonce, byte[] iv) throws Exception {
        Signed s = new Signed();
        s.enc = encKey(key);
        s.ts = ts != null ? ts : String.valueOf(System.currentTimeMillis());
        s.nonce = nonce != null ? nonce : hex(random(16));
        s.raw = body == null ? "" : seal(s.enc, "req|" + s.nonce, utf8(body), iv);
        s.sig = hex(hmac(macKey(key), utf8(sigBase(method, path, s.ts, s.nonce, id, s.raw))));
        return s;
    }
}
