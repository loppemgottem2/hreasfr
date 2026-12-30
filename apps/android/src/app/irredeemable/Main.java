package app.irredeemable;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;

/** The game full screen. With a connection it runs the newest version from the site; without one, the copy packed in the app. */
public class Main extends Activity {
  static final String SITE = "https://loppemgottem2.github.io/hreasfr/";
  private WebView web;
  private volatile boolean local; // the site could not be reached although the phone says it is connected

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    if (Build.VERSION.SDK_INT >= 28) try { // draw beside the camera notch too
      WindowManager.LayoutParams p = getWindow().getAttributes(); WindowManager.LayoutParams.class.getField("layoutInDisplayCutoutMode").setInt(p, 1); getWindow().setAttributes(p);
    } catch (Exception e) { /* older or unusual phone: black bar beside the notch */ }
    setVolumeControlStream(AudioManager.STREAM_MUSIC);
    ServiceWorkerController.getInstance().setServiceWorkerClient(new Worker());
    open();
  }

  private void open() {
    web = new WebView(this);
    web.setBackgroundColor(0xff2a1c1f);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setTextZoom(100);
    s.setUserAgentString(s.getUserAgentString() + " IrredeemableApp/1");
    web.setWebViewClient(new Client());
    setContentView(web);
    hideBars();
    web.loadUrl(SITE);
  }

  private boolean online() {
    if (local) return false;
    NetworkInfo n = ((ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).getActiveNetworkInfo();
    return n != null && n.isConnected();
  }

  private WebResourceResponse packed(Uri u) {
    String url = u.toString().split("[?#]")[0];
    if (!url.startsWith(SITE)) return null;
    String f = url.substring(SITE.length()); if (f.isEmpty() || f.endsWith("/")) f += "index.html";
    try { return new WebResourceResponse(type(f), f.endsWith(".png") ? null : "utf-8", getAssets().open("www/" + f)); } catch (IOException e) { return null; }
  }

  static String type(String f) {
    return f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : f.endsWith(".json") ? "application/json" : f.endsWith(".webmanifest") ? "application/manifest+json" : "text/plain";
  }

  private class Client extends WebViewClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return online() ? null : packed(r.getUrl()); }
    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if (r.getUrl().toString().startsWith(SITE)) return false;
      try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* nothing can open it */ }
      return true;
    }
    @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
      if (r.isForMainFrame() && !local) { local = true; v.loadUrl(r.getUrl().toString()); }
    }
    public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { v.destroy(); open(); return true; }
  }

  /** The site keeps its own offline copy of the newest version, which wins; older versions come from the app. */
  private class Worker extends ServiceWorkerClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return online() || !r.getUrl().toString().startsWith(SITE + "versions/") ? null : packed(r.getUrl()); }
  }

  private void hideBars() {
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
  @Override public void onWindowFocusChanged(boolean on) { super.onWindowFocusChanged(on); if (on) hideBars(); }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
