package dev.ghostnode.nexuswatch;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * 9.4: Prüfprogramm für LanCrypto am PC (javac + java, ohne Android) – wird von apps/vrc-nexus/tests/lanlink.test.js aufgerufen.
 *   sign <keyB64> <id> <method> <path> <body|-> <ts> <nonce> <ivHex>  → sig=… raw=…
 *   open <keyB64> <aad> <sealed>                                       → plain=…
 *   pair <code>   → epub=… proof=… ; liest dann „<serverEpub> <id> <box>“ von stdin → key=… info=…
 * Ausgabe: eine Zeile je Wert (name=wert).
 */
final class LanCryptoCheck {
    private static byte[] unhex(String s) { byte[] b = new byte[s.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16); return b; }
    public static void main(String[] a) throws Exception {
        switch (a[0]) {
            case "sign": {
                byte[] key = LanCrypto.unb64(a[1]);
                LanCrypto.Signed s = LanCrypto.sign(key, a[2], a[3], a[4], "-".equals(a[5]) ? null : a[5], a[6], a[7], unhex(a[8]));
                System.out.println("sig=" + s.sig);
                System.out.println("raw=" + s.raw);
                System.out.println("enc=" + LanCrypto.b64(LanCrypto.encKey(key)));
                break;
            }
            case "open": {
                byte[] enc = LanCrypto.encKey(LanCrypto.unb64(a[1]));
                System.out.println("plain=" + new String(LanCrypto.open(enc, a[2], a[3]), StandardCharsets.UTF_8));
                break;
            }
            case "pair": {
                LanCrypto.Pairing p = new LanCrypto.Pairing(a[1]);
                System.out.println("epub=" + p.epub);
                System.out.println("proof=" + p.proof());
                System.out.flush();
                String[] r = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8)).readLine().trim().split(" ");
                byte[] key = p.key(r[0]);
                System.out.println("key=" + LanCrypto.b64(key));
                System.out.println("info=" + new String(LanCrypto.open(LanCrypto.encKey(key), "pair|" + r[1], r[2]), StandardCharsets.UTF_8));
                break;
            }
            default: throw new IllegalArgumentException(a[0]);
        }
    }
}
