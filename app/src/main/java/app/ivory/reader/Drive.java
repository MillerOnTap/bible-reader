package app.ivory.reader;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.common.api.Scope;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

final class Drive {

  static final ExecutorService executor = Executors.newSingleThreadExecutor();
  private static final String API = "https://www.googleapis.com/drive/v3/";
  private static final String MEDIA =
    "https://www.googleapis.com/upload/drive/v3/files";

  static SharedPreferences store(Context c) {
    return c.getSharedPreferences("drive", Context.MODE_PRIVATE);
  }

  static AuthorizationRequest authorization() {
    return AuthorizationRequest.builder()
      .setRequestedScopes(
        Collections.singletonList(
          new Scope("https://www.googleapis.com/auth/drive.appdata")
        )
      )
      .build();
  }

  static final class Result {

    final String email;
    final JSONArray files;

    Result(String email, JSONArray files) {
      this.email = email;
      this.files = files;
    }
  }

  private static String request(
    String token,
    String method,
    String url,
    String type,
    String body
  ) throws Exception {
    HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
    try {
      con.setConnectTimeout(15000);
      con.setReadTimeout(25000);
      con.setInstanceFollowRedirects(false);
      con.setRequestMethod(method);
      con.setRequestProperty("Authorization", "Bearer " + token);
      if (body != null) {
        con.setDoOutput(true);
        con.setRequestProperty("Content-Type", type);
        try (OutputStream stream = con.getOutputStream()) {
          stream.write(body.getBytes(StandardCharsets.UTF_8));
        }
      }
      int status = con.getResponseCode();
      if (status == 403) throw new IOException(forbiddenMessage(con.getErrorStream()));
      if (status < 200 || status >= 300)
        throw new IOException("Google Drive returned " + status + ".");
      try (
        BufferedReader in = new BufferedReader(
          new InputStreamReader(con.getInputStream(), StandardCharsets.UTF_8)
        )
      ) {
        StringBuilder text = new StringBuilder();
        char[] buffer = new char[8192];
        int count;
        while ((count = in.read(buffer)) != -1) text.append(buffer, 0, count);
        return text.toString();
      }
    } finally {
      con.disconnect();
    }
  }

  private static String forbiddenMessage(InputStream response) {
    String reason = "";
    if (response != null) {
      try (Reader in = new InputStreamReader(response, StandardCharsets.UTF_8)) {
        StringBuilder body = new StringBuilder();
        char[] buffer = new char[1024];
        int count;
        while (body.length() < 16384 && (count = in.read(buffer)) != -1)
          body.append(buffer, 0, count);
        JSONObject error = new JSONObject(body.toString()).getJSONObject("error");
        JSONArray errors = error.optJSONArray("errors");
        if (errors != null && errors.optJSONObject(0) != null)
          reason = errors.optJSONObject(0).optString("reason");
        JSONArray details = error.optJSONArray("details");
        if (details != null) {
          for (int i = 0; i < details.length(); i++) {
            JSONObject detail = details.optJSONObject(i);
            if (detail == null) continue;
            String googleReason = detail.optString("reason");
            if (googleReason.matches("[A-Z][A-Z0-9_]{0,79}")) {
              reason = googleReason;
              break;
            }
          }
        }
      } catch (IOException | JSONException ignored) {
        // A missing or malformed error body still leaves the HTTP status.
      }
    }
    String message = "Google Drive returned 403";
    if (reason.matches("[A-Za-z][A-Za-z0-9_]{0,79}")) message += " (" + reason + ")";
    if ("SERVICE_DISABLED".equals(reason) || "accessNotConfigured".equals(reason))
      return message + ". Enable the Google Drive API in the OAuth client’s Google Cloud project.";
    if ("storageQuotaExceeded".equals(reason))
      return message + ". Free up space in the connected Google account.";
    if ("ACCESS_TOKEN_SCOPE_INSUFFICIENT".equals(reason) || "insufficientPermissions".equals(reason))
      return message + ". Reconnect Google Drive and grant the requested access.";
    return message + ".";
  }

  static Result exchange(
    Context c,
    String token,
    String snapshot,
    boolean allowConnect
  ) throws Exception {
    SharedPreferences prefs = store(c);
    if (
      !allowConnect && !prefs.getBoolean("enabled", false)
    ) throw new IOException("Drive is disconnected.");
    JSONObject user = new JSONObject(
      request(
        token,
        "GET",
        API + "about?fields=user(permissionId,emailAddress)",
        null,
        null
      )
    ).getJSONObject("user");
    String key = user.getString("permissionId"), email = user.optString(
      "emailAddress",
      "Google Drive"
    ), bound = prefs.getString("account", "");
    if (!bound.isEmpty() && !bound.equals(key)) throw new IOException(
      "Reconnect the original Google account. Its saved passages stay on this device."
    );
    String device = prefs.getString("device", null);
    if (device == null) {
      device = UUID.randomUUID().toString();
      prefs.edit().putString("device", device).commit();
    }
    String name = "bible-reader-" + device + ".json", own = null, next = "";
    JSONArray remote = new JSONArray();
    do {
      String url =
        API +
        "files?spaces=appDataFolder&pageSize=100&fields=nextPageToken,files(id,name)&q=" +
        Uri.encode("trashed = false and name contains 'bible-reader-'");
      if (!next.isEmpty()) url += "&pageToken=" + Uri.encode(next);
      JSONObject page = new JSONObject(request(token, "GET", url, null, null));
      JSONArray files = page.getJSONArray("files");
      for (int i = 0; i < files.length(); i++) {
        JSONObject f = files.getJSONObject(i);
        String n = f.getString("name");
        if (!n.matches("bible-reader-[a-fA-F0-9-]{36}\\.json")) continue;
        String id = Uri.encode(f.getString("id"));
        if (n.equals(name)) {
          own = id;
          continue;
        }
        remote.put(
          new JSONObject(
            request(
              token,
              "GET",
              API + "files/" + id + "?alt=media",
              null,
              null
            )
          )
        );
      }
      next = page.optString("nextPageToken", "");
    } while (!next.isEmpty());
    if (own == null) {
      JSONObject metadata = new JSONObject()
        .put("name", name)
        .put("parents", new JSONArray().put("appDataFolder"));
      String boundary = "reader_" + UUID.randomUUID(), delimiter =
        "--" + boundary;
      String payload =
        delimiter +
        "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
        metadata +
        "\r\n" +
        delimiter +
        "\r\nContent-Type: application/json\r\n\r\n" +
        snapshot +
        "\r\n" +
        delimiter +
        "--\r\n";
      request(
        token,
        "POST",
        MEDIA + "?uploadType=multipart",
        "multipart/related; boundary=" + boundary,
        payload
      );
    } else if (!snapshot.equals(prefs.getString("uploaded", ""))) {
      request(
        token,
        "PATCH",
        MEDIA + "/" + own + "?uploadType=media",
        "application/json",
        snapshot
      );
    }
    prefs
      .edit()
      .putString("account", key)
      .putString("email", email)
      .putString("uploaded", snapshot)
      .putBoolean("enabled", true)
      .commit();
    return new Result(email, remote);
  }
}
