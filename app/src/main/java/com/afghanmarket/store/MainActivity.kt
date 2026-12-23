package com.afghanmarket.store

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import android.app.AlertDialog
import android.provider.Settings
import android.graphics.Color
import androidx.activity.ComponentActivity

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var downloads: DownloadManager
    private val handler = Handler(Looper.getMainLooper())
    private var activeDownload = -1L
    private var pendingInstall: Uri? = null
    private var progressDialog: AlertDialog? = null
    private var progressBar: ProgressBar? = null
    private var progressText: TextView? = null
    private var progressTitle: TextView? = null
    private var receiverRegistered = false

    private val completedReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val id = intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) ?: -1L
            if (id != activeDownload || id == -1L) return
            val uri = downloads.getUriForDownloadedFile(id)
            if (uri == null) {
                closeProgress()
                Toast.makeText(this@MainActivity, "دریافت فایل ناموفق بود؛ دوباره تلاش کنید.", Toast.LENGTH_LONG).show()
                return
            }
            progressBar?.progress = 100
            progressText?.text = "دریافت کامل شد؛ آماده‌سازی نصب…"
            handler.postDelayed({
                closeProgress()
                beginInstall(uri)
            }, 350)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(7, 21, 47)
        window.navigationBarColor = Color.rgb(7, 21, 47)
        downloads = getSystemService(DOWNLOAD_SERVICE) as DownloadManager

        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(245, 247, 252))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.loadsImagesAutomatically = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            CookieManager.getInstance().setAcceptCookie(true)
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val host = request.url.host ?: return true
                    return if (host == "afghan-market-qwap.vercel.app") false else {
                        Toast.makeText(this@MainActivity, "این پیوند خارج از افغان مارکت است.", Toast.LENGTH_SHORT).show()
                        true
                    }
                }
            }
            setDownloadListener(DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
                startApkDownload(url, userAgent, contentDisposition, mimeType)
            })
        }
        setContentView(webView)
        registerDownloadReceiver()
        webView.loadUrl("https://afghan-market-qwap.vercel.app/")
    }

    private fun registerDownloadReceiver() {
        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(completedReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(completedReceiver, filter)
        }
        receiverRegistered = true
    }

    private fun startApkDownload(url: String, userAgent: String?, disposition: String?, mimeType: String?) {
        if (!url.startsWith("https://afghan-market-qwap.vercel.app/")) {
            Toast.makeText(this, "فقط فایل‌های داخل افغان مارکت دریافت می‌شوند.", Toast.LENGTH_LONG).show()
            return
        }
        try {
            activeDownload = -1L
            val request = DownloadManager.Request(Uri.parse(url))
                .setTitle("دریافت برنامه از افغان مارکت")
                .setDescription("فایل نصب به‌صورت امن دریافت می‌شود.")
                .setMimeType("application/vnd.android.package-archive")
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, "afghan-market-${System.currentTimeMillis()}.apk")
            val cookie = CookieManager.getInstance().getCookie(url)
            if (!cookie.isNullOrBlank()) request.addRequestHeader("Cookie", cookie)
            if (!userAgent.isNullOrBlank()) request.addRequestHeader("User-Agent", userAgent)
            activeDownload = downloads.enqueue(request)
            showProgress()
            handler.post(progressPoll)
        } catch (_: Exception) {
            Toast.makeText(this, "شروع دریافت فایل ممکن نشد.", Toast.LENGTH_LONG).show()
        }
    }

    private val progressPoll = object : Runnable {
        override fun run() {
            if (activeDownload == -1L || progressDialog == null) return
            val query = DownloadManager.Query().setFilterById(activeDownload)
            downloads.query(query)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                    val total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                    val done = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                    if (total > 0) {
                        val percent = ((done * 100L) / total).toInt().coerceIn(0, 100)
                        progressBar?.progress = percent
                        progressText?.text = "${percent}٪  •  ${formatBytes(done)} از ${formatBytes(total)}"
                    } else {
                        progressText?.text = "در حال دریافت…  ${formatBytes(done)}"
                    }
                    if (status == DownloadManager.STATUS_FAILED) {
                        closeProgress()
                        Toast.makeText(this@MainActivity, "دریافت ناموفق بود. اتصال اینترنت را بررسی کنید.", Toast.LENGTH_LONG).show()
                        activeDownload = -1L
                        return
                    }
                }
            }
            handler.postDelayed(this, 450)
        }
    }

    private fun showProgress() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 22, 28, 18)
        }
        progressTitle = TextView(this).apply {
            text = "در حال دریافت از افغان مارکت"
            textSize = 17f
            setTextColor(Color.rgb(12, 35, 75))
        }
        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
        }
        progressText = TextView(this).apply {
            text = "در حال آماده‌سازی…"
            textSize = 13f
            setTextColor(Color.rgb(75, 91, 115))
            setPadding(0, 12, 0, 0)
        }
        box.addView(progressTitle)
        box.addView(progressBar, LinearLayout.LayoutParams(-1, 14).apply { topMargin = 20 })
        box.addView(progressText)
        progressDialog = AlertDialog.Builder(this)
            .setView(box)
            .setNegativeButton("لغو دریافت") { _, _ ->
                if (activeDownload != -1L) downloads.remove(activeDownload)
                activeDownload = -1L
                handler.removeCallbacks(progressPoll)
            }
            .setCancelable(false)
            .create()
        progressDialog?.show()
    }

    private fun closeProgress() {
        handler.removeCallbacks(progressPoll)
        progressDialog?.dismiss()
        progressDialog = null
        progressBar = null
        progressText = null
        progressTitle = null
    }

    private fun beginInstall(uri: Uri) {
        if (Build.VERSION.SDK_INT >= 26 && !packageManager.canRequestPackageInstalls()) {
            pendingInstall = uri
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))
            startActivity(intent)
            Toast.makeText(this, "اجازهٔ نصب برنامه برای افغان مارکت را فعال کنید؛ سپس نصب ادامه می‌یابد.", Toast.LENGTH_LONG).show()
            return
        }
        launchInstaller(uri)
    }

    private fun launchInstaller(uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(this, "بازکردن نصب‌کنندهٔ اندروید ممکن نشد.", Toast.LENGTH_LONG).show()
        }
    }

    override fun onResume() {
        super.onResume()
        pendingInstall?.let { uri ->
            if (Build.VERSION.SDK_INT < 26 || packageManager.canRequestPackageInstalls()) {
                pendingInstall = null
                launchInstaller(uri)
            }
        }
    }

    private fun formatBytes(bytes: Long): String {
        if (bytes < 1024) return "$bytes B"
        val mb = bytes / 1024.0 / 1024.0
        return String.format(java.util.Locale.US, "%.1f MB", mb)
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        closeProgress()
        if (receiverRegistered) unregisterReceiver(completedReceiver)
        webView.destroy()
        super.onDestroy()
    }
}
