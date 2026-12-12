package dev.ghostnode.nexuswatch;

import android.app.PendingIntent;
import android.content.Intent;

import androidx.wear.watchface.complications.data.ComplicationData;
import androidx.wear.watchface.complications.data.ComplicationType;
import androidx.wear.watchface.complications.data.NoDataComplicationData;
import androidx.wear.watchface.complications.datasource.ComplicationRequest;

import java.util.Map;

/**
 * 🐾 Komplikation „Fluffogotchi – Hunger/Laune“: der niedrigere der beiden Werte (Satt, Spaß) des aktiven Haustiers.
 * Rechnet nur lokal (Verfall bis jetzt auf einer Kopie, ohne zu speichern) – kein Netz, kein PC nötig. Antippen öffnet das Spiel.
 */
public class PetComplication extends Comp {
    @Override public void onComplicationRequest(ComplicationRequest req, ComplicationRequestListener listener) {
        ComplicationData d = null;
        try { d = build(req.getComplicationType(), false); } catch (Exception ignored) { }
        try { listener.onComplicationData(d != null ? d : new NoDataComplicationData()); } catch (Exception ignored) { }
    }
    @Override ComplicationData build(ComplicationType type, boolean preview) {
        int food = 72, fun = 64;
        if (!preview) {
            long now = System.currentTimeMillis();
            Pet pet = PetNet.loadPet(this, now);
            Map<String, Object> p = pet != null ? pet.active() : null;
            if (p == null || Pet.b(p, "dead")) return null;
            pet.decay(p, now);
            food = (int) Math.round(Pet.n(p, "food")); fun = (int) Math.round(Pet.n(p, "fun"));
        }
        int low = Math.min(food, fun);
        String text = (food <= fun ? "🍖" : "🎾") + low, desc = "Fluffogotchi: satt " + food + " %, Spaß " + fun + " %";
        PendingIntent tap = PendingIntent.getActivity(this, 35, new Intent(this, PetActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (type == ComplicationType.RANGED_VALUE) return ranged(low, 0, 100, String.valueOf(low), desc, R.drawable.ic_paw, tap);
        if (type == ComplicationType.SHORT_TEXT) return shortText(text, "🐾", desc, R.drawable.ic_paw, tap);
        return null;
    }
}
