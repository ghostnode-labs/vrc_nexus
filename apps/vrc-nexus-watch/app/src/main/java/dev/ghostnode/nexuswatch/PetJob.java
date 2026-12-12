package dev.ghostnode.nexuswatch;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/**
 * 🐾 Fluffogotchi-Abgleich im Hintergrund (JobScheduler, Bedingung: irgendein Netz – NETWORK_TYPE_ANY):
 *  - ID_PERIODIC: etwa stündlich, solange die Uhr mit GhostNode verbunden ist (holt Änderungen aus dem Browser).
 *  - ID_ONCE: sobald Netz da ist, wenn auf der Uhr offline gespielt wurde (lokale Änderungen warten).
 * Kein Netz / Server nicht erreichbar → der Job meldet „erneut versuchen“ (Backoff des Systems).
 */
public class PetJob extends JobService {
    static final int ID_PERIODIC = 4712, ID_ONCE = 4713;

    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (!PetStore.connected(c)) { js.cancel(ID_PERIODIC); js.cancel(ID_ONCE); return; }
        if (js.getPendingJob(ID_PERIODIC) == null)
            js.schedule(new JobInfo.Builder(ID_PERIODIC, new ComponentName(c, PetJob.class)).setPeriodic(60 * 60 * 1000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }
    /** nach Offline-Aktionen: einmal abgleichen, sobald Netz da ist */
    static void soon(Context c) {
        if (!PetStore.connected(c)) return;
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(ID_ONCE, new ComponentName(c, PetJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(10000).setPersisted(true)
            .setBackoffCriteria(60000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }

    @Override public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            boolean retry = false;
            try { PetNet.sync(this); }
            catch (PetNet.Offline e) { retry = params.getJobId() == ID_ONCE; }
            catch (Exception ignored) { /* nächster Lauf */ }
            jobFinished(params, retry);
        }, "pet-sync").start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { return true; }
}
