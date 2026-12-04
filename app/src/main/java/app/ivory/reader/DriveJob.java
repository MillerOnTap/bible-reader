package app.ivory.reader;

import android.app.job.*;
import android.content.*;
import com.google.android.gms.auth.api.identity.*;

public class DriveJob extends JobService {

  static final int ID = 12431;

  static void schedule(Context c) {
    JobScheduler jobs = (JobScheduler) c.getSystemService(
      Context.JOB_SCHEDULER_SERVICE
    );
    jobs.schedule(
      new JobInfo.Builder(ID, new ComponentName(c, DriveJob.class))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setMinimumLatency(6000)
        .build()
    );
  }

  @Override
  public boolean onStartJob(JobParameters p) {
    String staged = Drive.store(this).getString("pending", null);
    if (
      staged == null || !Drive.store(this).getBoolean("enabled", false)
    ) return false;
    Identity.getAuthorizationClient(this)
      .authorize(Drive.authorization())
      .addOnSuccessListener(result -> {
        if (result.hasResolution() || result.getAccessToken() == null) {
          jobFinished(p, false);
          return;
        }
        Drive.executor.execute(() -> {
          boolean retry = false;
          try {
            String latest = Drive.store(this).getString("pending", staged);
            Drive.exchange(this, result.getAccessToken(), latest, false);
          } catch (Exception e) {
            retry = true;
          }
          jobFinished(p, retry);
        });
      })
      .addOnFailureListener(e -> jobFinished(p, true));
    return true;
  }

  @Override
  public boolean onStopJob(JobParameters p) {
    return true;
  }
}
