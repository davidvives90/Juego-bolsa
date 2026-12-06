package com.davidvives.bolsa;

// Plugin de Google Play Games (v2) para La Bolsa: iniciar sesión y guardar/cargar el progreso en la nube.
// NO se compila todavía: se activa cuando exista el juego en Play Console (ver LEEME.md de esta carpeta).

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;
import com.google.android.gms.games.SnapshotsClient;
import com.google.android.gms.games.snapshot.Snapshot;
import com.google.android.gms.games.snapshot.SnapshotMetadataChange;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {
    private static final String SLOT = "progreso";

    @Override
    public void load() {
        PlayGamesSdk.initialize(getContext());
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        GamesSignInClient c = PlayGames.getGamesSignInClient(getActivity());
        c.isAuthenticated().addOnCompleteListener(t -> {
            if (t.isSuccessful() && t.getResult().isAuthenticated()) { player(call); return; }
            if (call.getBoolean("silent", false)) { JSObject r = new JSObject(); r.put("ok", false); call.resolve(r); return; }
            c.signIn().addOnCompleteListener(t2 -> {
                if (t2.isSuccessful() && t2.getResult().isAuthenticated()) player(call);
                else { JSObject r = new JSObject(); r.put("ok", false); call.resolve(r); }
            });
        });
    }

    private void player(PluginCall call) {
        PlayGames.getPlayersClient(getActivity()).getCurrentPlayer()
            .addOnSuccessListener(p -> { JSObject r = new JSObject(); r.put("ok", true); r.put("name", p.getDisplayName()); r.put("id", p.getPlayerId()); call.resolve(r); })
            .addOnFailureListener(e -> call.reject(e.getMessage()));
    }

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data", "");
        SnapshotsClient snaps = PlayGames.getSnapshotsClient(getActivity());
        snaps.open(SLOT, true, SnapshotsClient.RESOLUTION_POLICY_MOST_RECENTLY_MODIFIED)
            .addOnSuccessListener(dc -> {
                Snapshot s = dc.getData();
                if (s == null) { call.reject("conflicto"); return; }
                s.getSnapshotContents().writeBytes(data.getBytes(StandardCharsets.UTF_8));
                snaps.commitAndClose(s, new SnapshotMetadataChange.Builder().setDescription("La Bolsa: récords, liga y retos").build())
                    .addOnSuccessListener(m -> call.resolve())
                    .addOnFailureListener(e -> call.reject(e.getMessage()));
            })
            .addOnFailureListener(e -> call.reject(e.getMessage()));
    }

    @PluginMethod
    public void load(PluginCall call) {
        SnapshotsClient snaps = PlayGames.getSnapshotsClient(getActivity());
        snaps.open(SLOT, true, SnapshotsClient.RESOLUTION_POLICY_MOST_RECENTLY_MODIFIED)
            .addOnSuccessListener(dc -> {
                Snapshot s = dc.getData();
                JSObject r = new JSObject();
                try { r.put("data", s == null ? "" : new String(s.getSnapshotContents().readFully(), StandardCharsets.UTF_8)); }
                catch (Exception e) { r.put("data", ""); }
                if (s != null) snaps.discardAndClose(s);
                call.resolve(r);
            })
            .addOnFailureListener(e -> call.reject(e.getMessage()));
    }
}
