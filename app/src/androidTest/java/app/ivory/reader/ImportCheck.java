package app.ivory.reader;

import android.app.*;
import android.content.Intent;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import android.webkit.WebView;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

/** Emulator integration test. Stage NASB.json in Downloads before running. */
public class ImportCheck extends Instrumentation {

  @Override
  public void onCreate(Bundle args) {
    super.onCreate(args);
    start();
  }

  @Override
  public void onStart() {
    Bundle report = new Bundle();
    try {
      Activity activity = startActivitySync(
        new Intent(Intent.ACTION_MAIN)
          .setClass(getTargetContext(), ReaderActivity.class)
          .addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK
          )
      );
      WebView view = (WebView) ((android.view.ViewGroup) activity.findViewById(
          android.R.id.content
        )).getChildAt(0);
      waitFor(
        () ->
          "true".equals(evaluate(view, "typeof pickFile==='function' && !!db")),
        8000
      );
      evaluate(view, "editions()");
      String point = evaluate(
        view,
        "JSON.stringify((()=>{const r=Array.from(content.querySelectorAll('button')).pop().getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})())"
      );
      org.json.JSONArray xy = new org.json.JSONArray(
        new org.json.JSONTokener(point).nextValue().toString()
      );
      int[] loc = new int[2];
      runOnMainSync(() -> view.getLocationOnScreen(loc));
      float scale = getTargetContext()
        .getResources()
        .getDisplayMetrics()
        .density;
      float x = loc[0] + (float) xy.getDouble(0) * scale, y =
        loc[1] + (float) xy.getDouble(1) * scale;
      long now = SystemClock.uptimeMillis();
      sendPointerSync(android.view.MotionEvent.obtain(now, now, 0, x, y, 0));
      sendPointerSync(
        android.view.MotionEvent.obtain(now, now + 80, 1, x, y, 0)
      );
      waitFor(
        () -> {
          AccessibilityNodeInfo root = getUiAutomation()
            .getRootInActiveWindow();
          return (
            root != null &&
            root.getPackageName().toString().contains("documentsui")
          );
        },
        6000
      );
      AccessibilityNodeInfo row = findText("NASB.json");
      if (row == null) {
        AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
        List<AccessibilityNodeInfo> buttons =
          root.findAccessibilityNodeInfosByViewId(
            "com.google.android.documentsui:id/toolbar"
          );
        if (buttons.isEmpty()) throw new AssertionError(
          "No recent NASB.json or toolbar in Android picker."
        );
        AccessibilityNodeInfo nav = buttons.get(0).getChild(0);
        tapNode(nav);
        SystemClock.sleep(500);
        tapNode(findText("Downloads"));
        SystemClock.sleep(800);
        row = findText("NASB.json");
      }
      if (row == null) throw new AssertionError(
        "NASB.json not visible in Downloads"
      );
      click(row);
      try {
        waitFor(
          () ->
            evaluate(
              view,
              "document.querySelector('#heading').textContent"
            ).equals("\"Import Bible\""),
          8000
        );
      } catch (AssertionError e) {
        AccessibilityNodeInfo active = getUiAutomation()
          .getRootInActiveWindow();
        throw new AssertionError(
          "Picker result: " +
          (active == null ? "none" : active.getPackageName()) +
          "; reader: " +
          evaluate(view, "document.body.innerText.slice(-260)")
        );
      }
      runOnMainSync(() ->
        view.evaluateJavascript(
          "document.querySelector('#content button').click()",
          null
        )
      );
      waitFor(
        () ->
          "true".equals(
              evaluate(view, "!sheet.open && !!bible && ref.edition==='NASB'")
            ),
        8000
      );
      report.putString(
        "result",
        "Android document picker returned NASB.json and the reader imported it."
      );
      finish(Activity.RESULT_OK, report);
    } catch (Throwable e) {
      report.putString("failure", e.toString());
      finish(Activity.RESULT_CANCELED, report);
    }
  }

  private AccessibilityNodeInfo findText(String label) {
    AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
    if (root == null) return null;
    for (AccessibilityNodeInfo n : root.findAccessibilityNodeInfosByText(
      label
    )) if (
      label.contentEquals(n.getText() == null ? "" : n.getText())
    ) return n;
    return null;
  }

  private void click(AccessibilityNodeInfo node) {
    for (AccessibilityNodeInfo n = node; n != null; n = n.getParent()) {
      if (
        n.isClickable() && n.performAction(AccessibilityNodeInfo.ACTION_CLICK)
      ) return;
    }
    tapNode(node);
  }

  private void tapNode(AccessibilityNodeInfo n) {
    if (n == null) throw new AssertionError("Missing picker node");
    Rect r = new Rect();
    n.getBoundsInScreen(r);
    long t = SystemClock.uptimeMillis();
    for (int a = 0; a < 2; a++) {
      android.view.MotionEvent e = android.view.MotionEvent.obtain(
        t,
        t + a * 95,
        a,
        r.centerX(),
        r.centerY(),
        0
      );
      e.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
      getUiAutomation().injectInputEvent(e, true);
      e.recycle();
    }
  }

  private String evaluate(WebView view, String js) throws Exception {
    java.util.concurrent.CountDownLatch latch =
      new java.util.concurrent.CountDownLatch(1);
    AtomicReference<String> value = new AtomicReference<>("");
    runOnMainSync(() ->
      view.evaluateJavascript(js, r -> {
        value.set(r);
        latch.countDown();
      })
    );
    latch.await(1, java.util.concurrent.TimeUnit.SECONDS);
    return value.get();
  }

  private interface Check {
    boolean ready() throws Exception;
  }

  private void waitFor(Check check, long timeout) throws Exception {
    long end = SystemClock.elapsedRealtime() + timeout;
    while (SystemClock.elapsedRealtime() < end) {
      if (check.ready()) return;
      SystemClock.sleep(150);
    }
    throw new AssertionError(
      "Timed out at " + Thread.currentThread().getStackTrace()[3]
    );
  }
}
