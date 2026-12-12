package de.ghostnode.vrcnexus;

import android.annotation.TargetApi;
import android.service.quicksettings.Tile;

/** 9.9: zweite Kachel „Panik“ – öffnet die App und löst dort die Panik aus (nur die sichere Richtung: Spielzeug stoppen, 🔞 aus). */
@TargetApi(24)
public class NexusPanicTileService extends NexusTileService {
    @Override String kind() { return "act"; }
    @Override String what() { return "panic"; }

    @Override
    public void onStartListening() {
        Tile t = getQsTile();
        if (t == null) return;
        t.setState(Tile.STATE_INACTIVE);
        t.setLabel(getString(R.string.nexus_tile_panic));
        t.updateTile();
    }
}
