package dev.ghostnode.nexuswatch;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 🐾 Fluffogotchi auf der Uhr: aktives Haustier (Emoji mit Stimmung, Name, Stufe), Werte wie im Web-Spiel, Füttern, Streicheln,
 * Spielen, Schlafen, Antippen = Boop. Läuft ohne Internet und ohne PC; Abgleich mit ghostnode-labs.dev, sobald verbunden und online
 * (beim Öffnen, 10 s nach der letzten Aktion, im Hintergrund per PetJob). Eigene Umsetzung.
 */
public class PetActivity extends Activity {
    private static final int CYAN = 0xFF38D5E6, GOLD = 0xFFF3C262, RED = 0xFFFF6B6B, GREEN = 0xFF3DDC84, BG = 0xFF0B1016, MUTED = 0xFF9AA3B5;
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private LinearLayout root;
    private Pet pet;
    private String say = "", status = "";
    private boolean resumed, busy, unpairArmed;
    private long lastSave;
    private final Runnable syncLater = () -> sync(false);
    private final Runnable ticker = new Runnable() { @Override public void run() {
        if (resumed && pet != null) { long now = System.currentTimeMillis(); pet.tick(now); if (now - lastSave > 30000) save(false); render(); }
        ui.postDelayed(this, 5000);
    } };
    private final Runnable poll = new Runnable() { @Override public void run() { pollPairing(); } };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG); sv.setFillViewport(true);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL); root.setGravity(Gravity.CENTER_HORIZONTAL);
        int side = (int) (getResources().getDisplayMetrics().widthPixels * 0.12);   // runde Displays: Rand
        root.setPadding(side, dp(24), side, dp(40));
        sv.addView(root);
        setContentView(sv);
        long now = System.currentTimeMillis();
        pet = PetNet.loadPet(this, now);
        if (pet != null) { String m = pet.boot(now); if (m != null) say = m; save(false); }
        PetJob.schedule(this);
        render();
    }
    @Override protected void onResume() {
        super.onResume(); resumed = true;
        ui.removeCallbacks(ticker); ui.postDelayed(ticker, 5000);
        if (!PetStore.prefs(this).getString("code", "").isEmpty()) { ui.removeCallbacks(poll); ui.post(poll); }
        sync(false);   // beim Öffnen abgleichen
    }
    @Override protected void onPause() {
        super.onPause(); resumed = false;
        ui.removeCallbacks(ticker); ui.removeCallbacks(poll);
        if (pet != null) save(false);
        if (PetStore.dirty(this)) PetJob.soon(this);
    }
    @Override protected void onDestroy() { ui.removeCallbacksAndMessages(null); net.shutdownNow(); super.onDestroy(); }

    // ---------- Bausteine ----------
    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }
    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color); t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(2), 0, dp(2));
        root.addView(t);
        return t;
    }
    private Button button(String s, int color, View.OnClickListener l) { return button(root, s, color, l, true); }
    private Button button(LinearLayout parent, String s, int color, View.OnClickListener l, boolean full) {
        Button btn = new Button(this);
        btn.setText(s); btn.setAllCaps(false); btn.setTextSize(14); btn.setTextColor(color == GOLD ? BG : Color.WHITE);
        GradientDrawable g = new GradientDrawable(); g.setCornerRadius(dp(22)); g.setColor(color == GOLD ? GOLD : 0xD016202B); g.setStroke(dp(1), color);
        btn.setBackground(g);
        btn.setMinHeight(dp(48)); btn.setMinimumHeight(dp(48));
        LinearLayout.LayoutParams lp = full ? new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
                                            : new LinearLayout.LayoutParams(0, dp(48), 1);
        lp.topMargin = dp(6); if (!full) { lp.leftMargin = dp(3); lp.rightMargin = dp(3); }
        btn.setLayoutParams(lp);
        btn.setOnClickListener(v -> { buzz(15); l.onClick(v); });
        parent.addView(btn);
        return btn;
    }
    private LinearLayout row() {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(r);
        return r;
    }
    private void bar(String label, double v) {
        int pct = (int) Math.round(Math.max(0, Math.min(100, v)));
        int c = pct < 25 ? RED : pct < 55 ? GOLD : GREEN;
        TextView t = text(label + " · " + pct, 12, pct < 25 ? RED : Color.WHITE, false);
        t.setGravity(Gravity.START);
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        GradientDrawable track = new GradientDrawable(); track.setCornerRadius(dp(4)); track.setColor(0xD016202B); track.setStroke(dp(1), MUTED);
        bar.setBackground(track);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(8)); bp.bottomMargin = dp(4);
        bar.setLayoutParams(bp);
        View fill = new View(this);
        GradientDrawable fg = new GradientDrawable(); fg.setCornerRadius(dp(4)); fg.setColor(c);
        fill.setBackground(fg);
        bar.addView(fill, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, Math.max(2, pct)));
        bar.addView(new View(this), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 100 - Math.max(2, pct)));
        bar.setContentDescription(label + " " + pct + " Prozent");
        root.addView(bar);
    }
    private void buzz(long ms) {
        if (!Nexus.prefs(this).getBoolean("vibrate", true)) return;
        try { getSystemService(Vibrator.class).vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)); } catch (Exception ignored) { }
    }
    static String speciesIcon(Map<String, Object> p) {
        Map<String, Object> l = Pet.m(p.get("randomLook"));
        String sp = l != null ? Pet.s(l, "species") : "";
        switch (sp) {
            case "fox": return "🦊"; case "wolf": case "husky": return "🐺"; case "cat": return "🐱"; case "dog": return "🐶"; case "rabbit": return "🐰";
            case "dragon": return "🐉"; case "otter": return "🦦"; case "raccoon": return "🦝"; case "redpanda": return "🐼"; case "bird": return "🐦";
            case "bat": return "🦇"; case "lion": return "🦁"; case "tiger": return "🐯"; case "deer": return "🦌"; case "mouse": return "🐭"; case "skunk": return "🦨";
            default: return "🐾";
        }
    }
    static String poopIcons(Map<String, Object> p) { StringBuilder b = new StringBuilder(); for (int i = 0; i < Math.min(4, Pet.n(p, "poops")); i++) b.append(i == 0 ? " 💩" : "💩"); return b.toString(); }
    static String moodIcon(String e) {
        switch (e) { case "happy": return "😊"; case "sad": return "🥺"; case "angry": return "😠"; case "sleepy": return "😴"; default: return "🙂"; }
    }

    // ---------- Anzeige ----------
    private void render() {
        root.removeAllViews();
        long now = System.currentTimeMillis();
        text("🐾 Fluffogotchi", 16, GOLD, true);
        Map<String, Object> p = pet != null ? pet.active() : null;
        if (p == null) {
            text(PetStore.connected(this) ? "Noch kein Haustier auf der Uhr – es wird von GhostNode geholt, sobald Internet da ist." : "Noch kein Haustier. Lege ein Ei – oder verbinde die Uhr mit GhostNode, um dein Haustier von der Webseite zu holen.", 12, MUTED, false);
            button("🥚 Neues Ei legen", GOLD, v -> newEgg());
            renderSync();
            button("← Zurück", MUTED, v -> finish());
            return;
        }
        String st = Pet.stageOf(p, now), emo = Pet.emotion(p, now);
        boolean dead = Pet.b(p, "dead"), egg = "egg".equals(st);
        // Haustier: Antippen = Boop
        TextView face = text(dead ? "🪦" : egg ? "🥚" : speciesIcon(p), 56, Color.WHITE, false);
        face.setMinHeight(dp(72));
        face.setContentDescription("Haustier antippen: Boop");
        face.setClickable(true);
        face.setOnClickListener(v -> act("boop", null));
        if (!dead && !egg) text(moodIcon(emo) + (Pet.b(p, "sleeping") ? " 💤" : "") + (Pet.b(p, "sick") ? " 🤒" : "") + poopIcons(p), 18, Color.WHITE, false);
        text((dead ? "🌈 " : "") + Pet.s(p, "name"), 16, Color.WHITE, true);
        text(Pet.STAGES.get(st) + " · Stufe " + (long) Pet.n(p, "level") + " · 🪙 " + (long) Pet.n(p, "coins") + (Pet.hc(p) ? " · 💀" : ""), 12, MUTED, false);
        if (egg) text("schlüpft in " + Math.max(0, (long) Math.ceil((Pet.n(p, "hatchAt") - now) / 1000)) + " s · Boops wärmen!", 12, CYAN, false);
        if (!say.isEmpty()) text(say, 13, CYAN, false);
        if (!dead && !egg) {
            bar("🍖 Satt", Pet.n(p, "food"));
            bar("🎾 Spaß", Pet.n(p, "fun"));
            bar("⚡ Energie", Pet.n(p, "energy"));
            text("🛁 " + Math.round(Pet.n(p, "clean")) + " · ❤️‍🩹 " + Math.round(Pet.n(p, "health")) + " · 💞 " + Math.round(Pet.n(p, "love")) + " · ⭐ " + (long) Pet.n(p, "xp") + "/" + (long) (Pet.n(p, "level") * 50) + " XP", 12, MUTED, false);
            List<String> nd = Pet.needs(p, now);
            if (!nd.isEmpty()) text("Braucht: " + String.join(" ", nd), 12, GOLD, false);
            LinearLayout r1 = row();
            button(r1, "🍽️ Füttern", CYAN, v -> act("feed", null), false);
            button(r1, "🤚 Streicheln", CYAN, v -> act("pat", null), false);
            LinearLayout r2 = row();
            button(r2, "🎾 Spielen", CYAN, v -> act("play", null), false);
            button(r2, Pet.b(p, "sleeping") ? "☀️ Wecken" : "💡 Schlafen", MUTED, v -> act("sleep", null), false);
            // Essen aus dem Inventar (vom Shop auf der Webseite)
            Map<String, Object> inv = Pet.m(p.get("inv"));
            List<String> foods = new ArrayList<>();
            if (inv != null) for (String k : Pet.FOODS.keySet()) if (!"kibble".equals(k) && Pet.n(inv, k) > 0) foods.add(k);
            if (!foods.isEmpty()) {
                text("Aus dem Rucksack:", 12, MUTED, false);
                LinearLayout fr = null;
                for (int i = 0; i < foods.size(); i++) {
                    if (i % 3 == 0) fr = row();
                    String k = foods.get(i);
                    button(fr, Pet.FOODS.get(k)[0] + " " + (long) Pet.n(inv, k) + (k.equals(Pet.s(p, "fav")) ? "❤" : ""), k.equals(Pet.s(p, "fav")) ? GOLD : MUTED, v -> act("feed", k), false);
                }
            }
        }
        Map<String, Object> slots = pet.slots();
        if (slots.size() > 1) button("⇄ Nächstes Haustier (" + slots.size() + ")", MUTED, v -> nextSlot());
        renderSync();
        button("← Zurück", MUTED, v -> finish());
    }
    private void renderSync() {
        text("☁ GhostNode", 13, CYAN, true);
        String code = PetStore.prefs(this).getString("code", "");
        long exp = PetStore.prefs(this).getLong("code_exp", 0);
        if (!code.isEmpty() && exp > System.currentTimeMillis()) {
            text(code.substring(0, 4) + "-" + code.substring(4), 26, GOLD, true).setTextIsSelectable(false);
            text("Code eingeben auf\n" + PetNet.PAIR_HINT + "\n(" + PetNet.PAIR_URL + ")", 12, Color.WHITE, false);
            text("gilt noch " + Math.max(0, (exp - System.currentTimeMillis()) / 60000) + " min · wartet auf Bestätigung …", 12, MUTED, false);
            button("Abbrechen", MUTED, v -> { PetStore.clearPairing(this); ui.removeCallbacks(poll); render(); });
        } else if (PetStore.connected(this)) {
            long at = PetStore.prefs(this).getLong("synced", 0);
            String err = PetStore.prefs(this).getString("err", "");
            text("verbunden · " + PetStore.prefs(this).getString("user", "") + (at > 0 ? "\nabgeglichen vor " + ago(at) : "") + (PetStore.dirty(this) ? "\n⏳ Änderungen warten auf Internet" : ""), 12, MUTED, false);
            if (!status.isEmpty()) text(status, 12, GOLD, false);
            else if (!err.isEmpty()) text("⚠ " + err, 12, GOLD, false);
            button(busy ? "⟳ …" : "⟳ Jetzt abgleichen", CYAN, v -> sync(true));
            button(unpairArmed ? "✂ Wirklich trennen?" : "✂ Trennen", unpairArmed ? RED : MUTED, v -> {
                if (!unpairArmed) { unpairArmed = true; render(); ui.postDelayed(() -> { unpairArmed = false; render(); }, 4000); return; }
                unpairArmed = false;
                net.execute(() -> { PetNet.unpair(this); PetJob.schedule(this); ui.post(() -> { status = "Getrennt – das Haustier bleibt auf der Uhr."; render(); }); });
            });
        } else {
            if (PetStore.prefs(this).getBoolean("lost", false)) text("Die Verbindung wurde auf der Webseite getrennt.", 12, GOLD, false);
            if (!status.isEmpty()) text(status, 12, GOLD, false);
            text("Optional: mit deinem GhostNode-Konto abgleichen (Browser ↔ Uhr, was neuer ist, gewinnt).", 12, MUTED, false);
            button("🔗 Mit GhostNode verbinden", GOLD, v -> startPairing());
        }
    }
    private static String ago(long at) {
        long s = Math.max(0, (System.currentTimeMillis() - at) / 1000);
        return s < 90 ? s + " s" : s < 5400 ? (s / 60) + " min" : (s / 3600) + " h";
    }

    // ---------- Spiel ----------
    private void save(boolean changed) {
        if (pet == null) return;
        PetStore.save(this, pet.w);
        lastSave = System.currentTimeMillis();
        if (changed && PetStore.connected(this)) { PetStore.setDirty(this, true); ui.removeCallbacks(syncLater); ui.postDelayed(syncLater, 10000); }   // entprellt 10 s
    }
    private void act(String a, String arg) {
        if (pet == null) return;
        long now = System.currentTimeMillis();
        Map<String, Object> p = pet.active();
        Object before = p != null ? p.get("upd") : null;
        String m = pet.act(a, arg, now);
        if (m != null) say = m;
        Object after = p != null ? p.get("upd") : null;
        boolean changed = after != null && !after.equals(before);
        buzz(changed ? ("boop".equals(a) ? 25 : 50) : 10);
        save(changed);
        render();
    }
    private void newEgg() {
        long now = System.currentTimeMillis();
        pet = new Pet(null, java.util.TimeZone.getDefault(), Math::random, now);
        pet.touch(now);
        say = "Ein neues Ei! Boop es, damit es schneller schlüpft. 🥚";
        save(true);
        render();
    }
    private void nextSlot() {
        List<String> ids = new ArrayList<>(pet.slots().keySet());
        int i = ids.indexOf(pet.activeId());
        pet.w.put("active", ids.get((i + 1) % ids.size()));
        pet.tick(System.currentTimeMillis());
        say = "Hallo " + Pet.s(pet.active(), "name") + "! 👋";
        save(false);
        render();
    }

    // ---------- GhostNode ----------
    private void sync(boolean manual) {
        if (!PetStore.connected(this) || busy) return;
        if (pet != null) save(false);
        busy = true; if (manual) { status = ""; render(); }
        net.execute(() -> {
            String msg;
            try { msg = PetNet.sync(this); }
            catch (PetNet.Offline e) { msg = e.getMessage(); PetJob.soon(this); }
            catch (Exception e) { msg = String.valueOf(e.getMessage()); }
            final String fm = msg;
            ui.post(() -> {
                busy = false;
                status = fm == null ? "" : fm;
                Pet np = PetNet.loadPet(this, System.currentTimeMillis());
                if (np != null) { np.tick(System.currentTimeMillis()); pet = np; }
                if (manual && fm == null) { buzz(30); status = "✔ abgeglichen"; }
                render();
            });
        });
    }
    private void startPairing() {
        status = "Code wird angefordert …"; render();
        net.execute(() -> {
            try { PetNet.pairStart(this); ui.post(() -> { status = ""; render(); ui.removeCallbacks(poll); ui.postDelayed(poll, 5000); }); }
            catch (Exception e) { ui.post(() -> { status = "⚠ " + e.getMessage(); render(); }); }
        });
    }
    private void pollPairing() {
        if (!resumed) return;
        if (PetStore.prefs(this).getLong("code_exp", 0) < System.currentTimeMillis()) { PetStore.clearPairing(this); status = "Code abgelaufen – bitte neu verbinden."; render(); return; }
        net.execute(() -> {
            String r;
            try { r = PetNet.pairPoll(this); } catch (PetNet.Offline e) { r = "wait"; } catch (Exception e) { r = "⚠ " + e.getMessage(); }
            final String fr = r;
            ui.post(() -> {
                if ("ok".equals(fr)) { buzz(80); status = "✔ Verbunden"; PetJob.schedule(this); render(); sync(false); return; }
                if ("wait".equals(fr)) { render(); ui.postDelayed(poll, 5000); return; }
                status = fr; render();
            });
        });
    }
}
