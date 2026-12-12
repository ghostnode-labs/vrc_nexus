package de.ghostnode.vrcnexus;

import android.annotation.TargetApi;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/**
 * 9.9: Kachel in den Schnelleinstellungen – öffnet die Nexus-Knöpfe (Seite „buttons“). Eigene Umsetzung nach der
 * Android-Beschreibung zu TileService; es werden keine Daten gelesen oder gesendet, die Kachel öffnet nur die App
 * (dieselbe Adresse nexus://open/buttons wie das Widget, die App prüft das Ziel gegen ihre feste Liste in WidgetKit).
 */
@TargetApi(24)
public class NexusTileService extends TileService {
    /** Ziel dieser Kachel: Bereich in der App */
    String kind() { return "open"; }
    String what() { return "buttons"; }

    @Override
    public void onStartListening() {
        Tile t = getQsTile();
        if (t == null) return;
        t.setState(Tile.STATE_INACTIVE);   // reiner Starter, kein Schalter
        t.setLabel(getString(R.string.nexus_tile_buttons));
        t.updateTile();
    }

    @Override
    public void onClick() {
        Intent i = new Intent(this, MainActivity.class);
        i.setAction(Intent.ACTION_VIEW);
        i.setData(Uri.parse("nexus://" + kind() + "/" + what()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, (kind() + what()).hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        } else {
            startActivityAndCollapse(i);
        }
    }
}
