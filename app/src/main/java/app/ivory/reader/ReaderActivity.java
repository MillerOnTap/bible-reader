package app.ivory.reader;

import android.app.Activity;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.webkit.*;
import android.widget.Toast;
import com.google.android.gms.auth.api.identity.*;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import org.json.*;

public class ReaderActivity extends Activity {

  private static final int PICK = 1, EXPORT = 2, VOICE = 3, AUTH = 4, NOTE_VOICE = 5;
  private int noteVoiceId;
  private WebView web;
  private ValueCallback<Uri[]> picker;
  private String upload;
  private volatile Uri incoming;
  private String incomingName;
  private boolean interactive;
  private static final String ORIGIN = "https://reader.invalid/";

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    receive(getIntent());
    getWindow().setStatusBarColor(Color.rgb(73, 50, 37));
    getWindow().setNavigationBarColor(Color.rgb(73, 50, 37));
    if (
      (getApplicationInfo().flags &
        android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) !=
      0
    ) WebView.setWebContentsDebuggingEnabled(true);
    web = new WebView(this);
    WebSettings options = web.getSettings();
    options.setSupportZoom(false);
    options.setJavaScriptEnabled(true);
    options.setDomStorageEnabled(true);
    options.setAllowFileAccess(false);
    options.setAllowContentAccess(true);
    options.setTextZoom(
      Math.round(100 * getResources().getConfiguration().fontScale)
    );
    web.setWebViewClient(
      new WebViewClient() {
        @Override
        public boolean shouldOverrideUrlLoading(
          WebView view,
          WebResourceRequest request
        ) {
          return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(
          WebView view,
          WebResourceRequest request
        ) {
          Uri uri = request.getUrl();
          if (
            (ORIGIN + "incoming.json").equals(uri.toString()) &&
            incoming != null
          ) {
            try {
              return new WebResourceResponse(
                "application/json",
                "UTF-8",
                getContentResolver().openInputStream(incoming)
              );
            } catch (Exception ignored) {}
          }
          String asset = uri.getPath() == null
            ? ""
            : uri.getPath().substring(1);
          if (
            "https".equals(uri.getScheme()) &&
            "reader.invalid".equals(uri.getHost()) &&
            (asset.matches("words-(ult|ust|bsb)-([0-9]{1,2}|examples)\\.json") || Arrays.asList(
              "index.html",
              "reader.css",
              "model.js",
              "speech.js", "speech-god.json", "speech-jesus.json", "speech-credits.txt",
              "reader.js",
              "importer.js",
              "study.js",
              "help.js", "help-reader.png", "help-demo.mp4", "help-demo-poster.png",
              "verse-maps.json", "revision-maps.json", "section-headings.json", "berean-headings.json", "study-credits.txt",
              "lexicon.json",
              "greek-source.json", "lexicon-notices.txt", "library-index.json",
              "library-kjv.json", "library-cpdv.json", "library-lsv.json", "library-oshb.json",
              "library-bsb.json", "library-web.json", "library-ult.json", "library-ust.json"
            ).contains(asset))
          ) {
            try {
              String type = asset.endsWith("css")
                ? "text/css"
                : asset.endsWith("js")
                  ? "application/javascript"
                  : asset.endsWith("json")
                    ? "application/json"
                    : asset.endsWith("txt") ? "text/plain"
                      : asset.endsWith("png") ? "image/png"
                        : asset.endsWith("mp4") ? "video/mp4" : "text/html";
              return new WebResourceResponse(
                type,
                asset.endsWith("png") || asset.endsWith("mp4") ? null : "UTF-8",
                getAssets().open(asset)
              );
            } catch (IOException ignored) {}
          }
          return new WebResourceResponse(
            "text/plain",
            "UTF-8",
            403,
            "Forbidden",
            null,
            null
          );
        }
      }
    );
    web.setWebChromeClient(
      new WebChromeClient() {
        @Override
        public boolean onShowFileChooser(
          WebView w,
          ValueCallback<Uri[]> callback,
          FileChooserParams params
        ) {
          if (picker != null) picker.onReceiveValue(null);
          picker = callback;
          Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
              params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
          startActivityForResult(intent, PICK);
          return true;
        }
      }
    );
    web.addJavascriptInterface(new Bridge(), "Reader");

    setContentView(web);
    web.loadUrl(ORIGIN + "index.html");
  }

  private void receive(Intent intent) {
    Uri source = Intent.ACTION_SEND.equals(intent.getAction())
      ? intent.getParcelableExtra(Intent.EXTRA_STREAM)
      : Intent.ACTION_VIEW.equals(intent.getAction()) ? intent.getData() : null;
    if (source == null || !"content".equals(source.getScheme())) return;
    if (
      checkUriPermission(
        source,
        android.os.Binder.getCallingPid(),
        getApplicationInfo().uid,
        Intent.FLAG_GRANT_READ_URI_PERMISSION
      ) !=
      android.content.pm.PackageManager.PERMISSION_GRANTED
    ) return;
    incoming = source;
    incomingName = "Bible.json";
    try (
      android.database.Cursor c = getContentResolver()
        .query(
          source,
          new String[] { android.provider.OpenableColumns.DISPLAY_NAME },
          null,
          null,
          null
        )
    ) {
      if (c != null && c.moveToFirst() && c.getString(0) != null) incomingName =
        c.getString(0);
    } catch (Exception ignored) {}
  }

  @Override
  public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    receive(intent);
    js("window.openIncoming && window.openIncoming()");
  }

  private void js(String code) {
    runOnUiThread(() -> {
      if (!isDestroyed()) web.evaluateJavascript(code, null);
    });
  }

  private void toast(String text) {
    runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
  }

  @Override
  public void onBackPressed() {
    web.evaluateJavascript(
      "window.readerBack && window.readerBack()",
      result -> {
        if (!"true".equals(result)) super.onBackPressed();
      }
    );
  }

  private void report(String account, JSONArray snapshots, String message) {
    js(
      "window.driveResult(" +
      JSONObject.quote(account) +
      "," +
      snapshots.toString() +
      "," +
      JSONObject.quote(message) +
      ")"
    );
  }

  public class Bridge {

    @JavascriptInterface
    public String incomingName() {
      return incoming == null ? "" : incomingName;
    }

    @JavascriptInterface
    public void finishIncoming() {
      incoming = null;
      runOnUiThread(() -> setIntent(new Intent(Intent.ACTION_MAIN)));
    }

    @JavascriptInterface
    public void sendText(String text, boolean share) {
      runOnUiThread(() -> {
        if (share) startActivity(
          Intent.createChooser(
            new Intent(Intent.ACTION_SEND)
              .setType("text/plain")
              .putExtra(Intent.EXTRA_TEXT, text),
            "Share passage"
          )
        );
        else ((android.content.ClipboardManager) getSystemService(
            CLIPBOARD_SERVICE
          )).setPrimaryClip(ClipData.newPlainText("Bible passage", text));
      });
    }

    @JavascriptInterface
    public void voice() {
      recognizeSpeech(VOICE, 0);
    }

    @JavascriptInterface
    public void dictateNote(int id) {
      recognizeSpeech(NOTE_VOICE, id);
    }

    private void recognizeSpeech(int requestCode, int id) {
      runOnUiThread(() -> {
        if (requestCode == NOTE_VOICE) noteVoiceId = id;
        try {
          startActivityForResult(
            new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(
              RecognizerIntent.EXTRA_LANGUAGE_MODEL,
              RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
            ),
            requestCode
          );
        } catch (ActivityNotFoundException e) {
          toast("Voice input is unavailable. You can still type.");
        }
      });
    }

    @JavascriptInterface
    public void exportBackup(String json) {
      runOnUiThread(() -> {
        Drive.store(ReaderActivity.this)
          .edit()
          .putString("export", json)
          .apply();
        startActivityForResult(
          new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, "Bible Reader backup.json"),
          EXPORT
        );
      });
    }

    @JavascriptInterface
    public void stage(String json) {
      Drive.store(ReaderActivity.this)
        .edit()
        .putString("pending", json)
        .apply();
      if (
        Drive.store(ReaderActivity.this).getBoolean("enabled", false)
      ) DriveJob.schedule(ReaderActivity.this);
    }

    @JavascriptInterface
    public void sync(String json, boolean requested) {
      runOnUiThread(() -> {
        upload = json;
        interactive = requested;
        Identity.getAuthorizationClient(ReaderActivity.this)
          .authorize(Drive.authorization())
          .addOnSuccessListener(result -> {
            if (result.hasResolution()) {
              if (!requested) {
                report(
                  "",
                  new JSONArray(),
                  "Open Backup and sync to reconnect Google Drive."
                );
                return;
              }
              try {
                startIntentSenderForResult(
                  result.getPendingIntent().getIntentSender(),
                  AUTH,
                  null,
                  0,
                  0,
                  0
                );
              } catch (Exception e) {
                report(
                  "",
                  new JSONArray(),
                  "Google authorization could not open."
                );
              }
            } else transfer(result);
          })
          .addOnFailureListener(ReaderActivity.this::reportAuthorizationFailure);
      });
    }

    @JavascriptInterface
    public void disconnect() {
      runOnUiThread(() -> {
        Drive.store(ReaderActivity.this)
          .edit()
          .putBoolean("enabled", false)
          .apply();
        ((JobScheduler) getSystemService(JOB_SCHEDULER_SERVICE)).cancel(
            DriveJob.ID
          );
        js("window.driveDisconnected()");
      });
    }
  }

  private void reportAuthorizationFailure(Exception error) {
    String message = "Google Drive authorization failed. Try connecting again.";
    if (error instanceof ApiException) {
      int status = ((ApiException) error).getStatusCode();
      if (status == CommonStatusCodes.DEVELOPER_ERROR) {
        message = "Google Drive authorization failed (10). Check the Android OAuth client’s package name and signing SHA-1.";
      } else if (status == CommonStatusCodes.NETWORK_ERROR) {
        message = "Google Drive authorization could not reach Google. Check your connection and try again.";
      } else if (status == CommonStatusCodes.CANCELED) {
        message = "Google returned a cancellation status (16). If it happens after you choose an account, verify OAuth setup and test-user access.";
      } else {
        message = "Google Drive authorization failed (Google status " + status + ").";
      }
    }
    report("", new JSONArray(), message);
  }

  private void transfer(AuthorizationResult auth) {
    final String token = auth.getAccessToken(), snapshot = upload;
    if (token == null || snapshot == null) {
      report("", new JSONArray(), "Reconnect Google Drive to sync.");
      return;
    }
    final boolean allow = interactive;
    Drive.executor.execute(() -> {
      try {
        Drive.Result data = Drive.exchange(this, token, snapshot, allow);
        report(data.email, data.files, "Synced · " + data.email);
      } catch (Exception e) {
        report("", new JSONArray(), "Saved on this device. " + e.getMessage());
      }
    });
  }

  @Override
  protected void onActivityResult(int code, int result, Intent data) {
    super.onActivityResult(code, result, data);
    if (code == PICK) {
      if (picker != null) {
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
          ClipData clip = data.getClipData();
          if (clip != null && clip.getItemCount() > 0) {
            files = new Uri[clip.getItemCount()];
            for (int i = 0; i < files.length; i++) {
              files[i] = clip.getItemAt(i).getUri();
            }
          } else if (data.getData() != null) {
            files = new Uri[] { data.getData() };
          }
        }
        picker.onReceiveValue(files);
        picker = null;
      }
      return;
    }
    if (code == AUTH) {
      if (data == null) {
        report("", new JSONArray(),
          "Google returned no authorization details. If this happens after you choose an account, verify OAuth setup and test-user access.");
        return;
      }
      try {
        AuthorizationResult authorization = Identity.getAuthorizationClient(this)
          .getAuthorizationResultFromIntent(data);
        if (result == RESULT_OK) transfer(authorization);
        else report("", new JSONArray(), "Google Drive authorization did not complete.");
      } catch (Exception e) {
        reportAuthorizationFailure(e);
      }
      return;
    }
    if (result != RESULT_OK || data == null) return;
    if (code == VOICE || code == NOTE_VOICE) {
      ArrayList<String> words = data.getStringArrayListExtra(
        RecognizerIntent.EXTRA_RESULTS
      );
      if (words != null && !words.isEmpty()) {
        String text = JSONObject.quote(words.get(0));
        js(code == NOTE_VOICE
          ? "window.noteVoiceResult(" + noteVoiceId + "," + text + ")"
          : "window.voiceResult(" + text + ")");
      }
    }
    if (code == EXPORT && data.getData() != null) {
      final String out = Drive.store(this).getString("export", null);
      if (out == null) {
        toast("Please start the export again.");
        return;
      }
      Drive.store(this).edit().remove("export").apply();
      final Uri uri = data.getData();
      new Thread(() -> {
        try (
          OutputStream stream = getContentResolver().openOutputStream(uri, "wt")
        ) {
          stream.write(out.getBytes(StandardCharsets.UTF_8));
          toast("Backup exported");
        } catch (Exception e) {
          toast("Could not save backup: " + e.getMessage());
        }
      }).start();
    }
  }
}
