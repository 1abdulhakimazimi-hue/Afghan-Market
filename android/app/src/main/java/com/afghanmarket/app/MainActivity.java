package com.afghanmarket.app;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import android.graphics.Color;
import android.app.DownloadManager;
import android.database.Cursor;
import java.io.InputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
  private static final String SITE_URL = "https://afghan-market-qwap.vercel.app";
  private WebView webView;
  private ProgressBar progress;
  private DownloadManager downloadManager;
  private long lastDownloadId = -1;
  private BroadcastReceiver downloadReceiver;
  private ValueCallback<Uri[]> fileChooserCallback;
  private static final int FILE_CHOOSER_REQUEST = 4102;

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().setStatusBarColor(Color.rgb(5,16,29));
    getWindow().setNavigationBarColor(Color.rgb(5,16,29));
    downloadManager = (DownloadManager)getSystemService(DOWNLOAD_SERVICE);
    buildScreen();
    registerDownloadReceiver();
    if (state == null) webView.loadUrl(SITE_URL);
    else webView.restoreState(state);
  }

  private void buildScreen() {
    LinearLayout shell = new LinearLayout(this);
    shell.setOrientation(LinearLayout.VERTICAL);
    shell.setBackgroundColor(Color.rgb(5,16,29));

    progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    progress.setMax(100);
    progress.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.rgb(205,166,91)));
    progress.setBackgroundColor(Color.rgb(12,29,46));
    shell.addView(progress, new LinearLayout.LayoutParams(-1, 3));

    webView = new WebView(this);
    webView.setBackgroundColor(Color.WHITE);
    WebSettings settings = webView.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(true);
    settings.setLoadsImagesAutomatically(true);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setSupportMultipleWindows(false);
    settings.setMediaPlaybackRequiresUserGesture(true);
    settings.setCacheMode(WebSettings.LOAD_DEFAULT);
    if (Build.VERSION.SDK_INT >= 21) {
      settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
      CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
    }
    CookieManager.getInstance().setAcceptCookie(true);

    webView.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return routeUrl(request.getUrl().toString());
      }
      @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return routeUrl(url);
      }
      @Override public void onPageFinished(WebView view, String url) {
        super.onPageFinished(view, url);
        progress.setVisibility(View.GONE);
        CookieManager.getInstance().flush();
      }
      @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        super.onReceivedError(view, request, error);
        if (request.isForMainFrame()) showConnectionError();
      }
    });

    webView.setWebChromeClient(new WebChromeClient() {
      @Override public void onProgressChanged(WebView view, int value) {
        progress.setProgress(value);
        progress.setVisibility(value >= 100 ? View.GONE : View.VISIBLE);
      }
      @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (fileChooserCallback != null) fileChooserCallback.onReceiveValue(null);
        fileChooserCallback = callback;
        try {
          Intent intent = params.createIntent();
          startActivityForResult(intent, FILE_CHOOSER_REQUEST);
          return true;
        } catch (Exception e) {
          fileChooserCallback = null;
          Toast.makeText(MainActivity.this, "بازکردن انتخاب‌گر فایل ممکن نشد", Toast.LENGTH_SHORT).show();
          return false;
        }
      }
    });

    webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> startDownload(url, userAgent, contentDisposition, mimeType));
    shell.addView(webView, new LinearLayout.LayoutParams(-1, 0, 1));
    setContentView(shell);
  }

  private boolean routeUrl(String raw) {
    try {
      Uri uri = Uri.parse(raw);
      String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
      if ("https".equals(scheme) || "http".equals(scheme)) {
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
        if (host.equals("afghan-market-qwap.vercel.app") || host.endsWith(".vercel.app")) return false;
        Intent browser = new Intent(Intent.ACTION_VIEW, uri);
        startActivity(browser);
        return true;
      }
      if ("tel".equals(scheme) || "mailto".equals(scheme) || "geo".equals(scheme) || "market".equals(scheme)) {
        startActivity(new Intent(Intent.ACTION_VIEW, uri));
        return true;
      }
      if ("intent".equals(scheme)) {
        Intent intent = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME);
        startActivity(intent);
        return true;
      }
    } catch (Exception ignored) {
      Toast.makeText(this, "این پیوند قابل بازشدن نیست", Toast.LENGTH_SHORT).show();
      return true;
    }
    return true;
  }

  private void startDownload(String url, String userAgent, String disposition, String mimeType) {
    try {
      DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
      String fileName = URLUtil.guessFileName(url, disposition, mimeType);
      request.setTitle(fileName == null ? "دانلود از افغان مارکت" : fileName);
      request.setDescription("دریافت فایل از افغان مارکت");
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      request.setAllowedOverMetered(true);
      request.setAllowedOverRoaming(false);
      if (mimeType != null && !mimeType.isEmpty()) request.setMimeType(mimeType);
      if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
      String cookies = CookieManager.getInstance().getCookie(url);
      if (cookies != null) request.addRequestHeader("Cookie", cookies);
      lastDownloadId = downloadManager.enqueue(request);
      Toast.makeText(this, "دانلود آغاز شد؛ پس از دریافت، نصب را تأیید کن.", Toast.LENGTH_LONG).show();
    } catch (Exception e) {
      Toast.makeText(this, "دانلود آغاز نشد. دوباره تلاش کن.", Toast.LENGTH_LONG).show();
    }
  }

  private void registerDownloadReceiver() {
    downloadReceiver = new BroadcastReceiver() {
      @Override public void onReceive(Context context, Intent intent) {
        if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
        long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
        if (id != lastDownloadId) return;
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
        Cursor cursor = downloadManager.query(query);
        if (cursor == null) return;
        try {
          if (cursor.moveToFirst()) {
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status == DownloadManager.STATUS_SUCCESSFUL) {
              Uri file = downloadManager.getUriForDownloadedFile(id);
              if (file != null && (file.toString().toLowerCase().endsWith(".apk") || "application/vnd.android.package-archive".equalsIgnoreCase(cursor.getString(cursor.getColumnIndex(DownloadManager.COLUMN_MEDIA_TYPE))))) {
                installApk(file);
              }
            } else {
              Toast.makeText(MainActivity.this, "دانلود کامل نشد؛ اتصال اینترنت را بررسی کن.", Toast.LENGTH_LONG).show();
            }
          }
        } finally { cursor.close(); }
      }
    };
    IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(downloadReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
    else registerReceiver(downloadReceiver, filter);
  }

  private void installApk(Uri uri) {
    if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
      new AlertDialog.Builder(this)
        .setTitle("اجازه نصب برنامه")
        .setMessage("برای نصب فایل دریافت‌شده، اجازه نصب برنامه از افغان مارکت را فعال کن.")
        .setPositiveButton("تنظیمات", (d, w) -> startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))))
        .setNegativeButton("بعداً", null).show();
      return;
    }
    try {
      PackageInstaller installer = getPackageManager().getPackageInstaller();
      PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
      int sessionId = installer.createSession(params);
      PackageInstaller.Session session = installer.openSession(sessionId);
      try (InputStream input = getContentResolver().openInputStream(uri);
           OutputStream output = session.openWrite("base.apk", 0, -1)) {
        byte[] buffer = new byte[65536];
        int count;
        while ((count = input.read(buffer)) > 0) output.write(buffer, 0, count);
        session.fsync(output);
      }
      Intent callback = new Intent(this, InstallStatusReceiver.class);
      callback.setAction("com.afghanmarket.app.INSTALL_STATUS");
      PendingIntent pending = PendingIntent.getBroadcast(this, sessionId, callback, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
      session.commit(pending.getIntentSender());
      session.close();
    } catch (Exception e) {
      Toast.makeText(this, "بازکردن نصب‌کننده اندروید ممکن نشد.", Toast.LENGTH_LONG).show();
    }
  }

  private void showConnectionError() {
    new AlertDialog.Builder(this)
      .setTitle("اتصال به افغان مارکت برقرار نشد")
      .setMessage("اینترنت را بررسی کن و دوباره تلاش کن.")
      .setPositiveButton("تلاش دوباره", (d, w) -> webView.loadUrl(SITE_URL))
      .setNegativeButton("بستن", null).show();
  }

  @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode == FILE_CHOOSER_REQUEST && fileChooserCallback != null) {
      Uri[] result = null;
      if (resultCode == RESULT_OK && data != null) {
        if (data.getClipData() != null) {
          int count = data.getClipData().getItemCount();
          result = new Uri[count];
          for (int i = 0; i < count; i++) result[i] = data.getClipData().getItemAt(i).getUri();
        } else if (data.getData() != null) result = new Uri[]{data.getData()};
      }
      fileChooserCallback.onReceiveValue(result);
      fileChooserCallback = null;
    }
  }

  @Override protected void onSaveInstanceState(Bundle out) {
    if (webView != null) webView.saveState(out);
    super.onSaveInstanceState(out);
  }

  @Override public void onBackPressed() {
    if (webView != null && webView.canGoBack()) webView.goBack();
    else super.onBackPressed();
  }

  @Override protected void onDestroy() {
    if (downloadReceiver != null) try { unregisterReceiver(downloadReceiver); } catch (Exception ignored) {}
    if (fileChooserCallback != null) { fileChooserCallback.onReceiveValue(null); fileChooserCallback = null; }
    if (webView != null) { webView.stopLoading(); webView.destroy(); }
    super.onDestroy();
  }
}
