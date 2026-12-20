package com.azimi.afghanmarket

import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.LinearGradient
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.*
import android.graphics.drawable.GradientDrawable

// Account entry points use the live storefront authentication modal.
class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var root: LinearLayout
    private lateinit var content: FrameLayout
    private lateinit var topBar: LinearLayout
    private val prefs by lazy { getSharedPreferences("afghan_market_settings", Context.MODE_PRIVATE) }
    private val homeUrl = "https://afghan-market-qwap.vercel.app/"
    private var settingsOpen = false
    private var accountOpen = false
    private var darkMode = true

    private val navy = Color.rgb(7, 20, 38)
    private val panel = Color.rgb(15, 35, 59)
    private val blue = Color.rgb(42, 133, 255)
    private val gold = Color.rgb(226, 180, 83)
    private val white = Color.rgb(241, 246, 255)
    private val muted = Color.rgb(159, 177, 201)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        darkMode = prefs.getBoolean("dark_mode", true)
        window.statusBarColor = if (darkMode) navy else Color.rgb(238, 243, 250)
        window.navigationBarColor = if (darkMode) navy else Color.rgb(238, 243, 250)
        buildApp()
        if (savedInstanceState == null) webView.loadUrl(homeUrl) else webView.restoreState(savedInstanceState)
    }

    private fun buildApp() {
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(pageBg()) }
        topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(8))
            setBackgroundColor(if (darkMode) navy else Color.WHITE)
        }
        val brand = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL }
        brand.addView(label("افغان مارکت", 19f, textColor(), true))
        brand.addView(label("بازار هوشمند افغانستان", 10f, muted, false))
        topBar.addView(brand, LinearLayout.LayoutParams(0, dp(52), 1f))
        val settings = TextView(this).apply {
            text = "⚙  تنظیمات"
            textSize = 14f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(dp(14), dp(11), dp(14), dp(11))
            background = rounded(blue, 14)
            setOnClickListener { showSettings() }
        }
        topBar.addView(accountButton())
        topBar.addView(settings)
        content = FrameLayout(this)
        root.addView(topBar)
        root.addView(content, LinearLayout.LayoutParams(-1, 0, 1f))

        webView = WebView(this).apply {
            setBackgroundColor(pageBg())
            this.settings.javaScriptEnabled = true
            this.settings.domStorageEnabled = true
            this.settings.allowFileAccess = false
            this.settings.allowContentAccess = false
            this.settings.javaScriptCanOpenWindowsAutomatically = false
            this.settings.setSupportMultipleWindows(false)
            this.settings.textZoom = prefs.getInt("text_zoom", 100)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                    val uri = Uri.parse(url)
                    return if (uri.scheme == "https" && (uri.host == "afghan-market-qwap.vercel.app" || uri.host?.endsWith(".vercel.app") == true)) false
                    else { try { startActivity(Intent(Intent.ACTION_VIEW, uri)) } catch (_: Exception) { toast("این پیوند باز نمی‌شود") }; true }
                }
            }
            webChromeClient = WebChromeClient()
            setDownloadListener(DownloadListener { url, userAgent, _, mimeType, _ ->
                try {
                    val request = DownloadManager.Request(Uri.parse(url)).setMimeType(mimeType)
                        .addRequestHeader("User-Agent", userAgent)
                        .setNotificationVisibility(if (prefs.getBoolean("download_notice", true)) DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED else DownloadManager.Request.VISIBILITY_VISIBLE)
                        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "AfghanMarket-" + System.currentTimeMillis() + ".apk")
                    CookieManager.getInstance().getCookie(url)?.takeIf { it.isNotEmpty() }?.let { request.addRequestHeader("Cookie", it) }
                    (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
                    toast("دانلود آغاز شد")
                } catch (_: Exception) { toast("دانلود انجام نشد") }
            })
        }
        content.addView(webView)
        setContentView(root)
    }

    private fun accountButton(): TextView = TextView(this).apply {
        text = "👤 حساب"; textSize = 13f
        setTextColor(if (darkMode) white else Color.rgb(20,35,55))
        gravity = Gravity.CENTER; setPadding(dp(10), dp(10), dp(10), dp(10))
        setOnClickListener { showAccount() }
    }

    private fun showAccount() {
        accountOpen = true
        topBar.removeAllViews()
        val back = TextView(this).apply {
            text = "‹  برگشت"; textSize = 15f; setTextColor(blue); gravity = Gravity.CENTER
            setPadding(0, dp(12), dp(16), dp(12)); setOnClickListener { closeAccount() }
        }
        topBar.addView(back)
        topBar.addView(label("حساب کاربری", 18f, textColor(), true), LinearLayout.LayoutParams(0, dp(52), 1f))
        content.removeAllViews()
        val scroll = ScrollView(this).apply { isFillViewport = true; setBackgroundColor(pageBg()) }
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18), dp(24), dp(18), dp(30)) }
        val hero = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(22), dp(28), dp(22), dp(28)); background = rounded(if (darkMode) Color.rgb(18,54,91) else Color.rgb(224,238,255), 22) }
        hero.addView(label("👤", 42f, gold, true).apply { gravity = Gravity.CENTER })
        hero.addView(label("به افغان مارکت خوش آمدید", 20f, textColor(), true).apply { gravity = Gravity.CENTER })
        hero.addView(label("برای مدیریت حساب و دسترسی به امکانات بیشتر، وارد شوید یا حساب تازه بسازید.", 12f, muted, false).apply { gravity = Gravity.CENTER; textAlignment = View.TEXT_ALIGNMENT_CENTER })
        body.addView(hero, matchWrap())
        body.addView(sectionTitle("حساب کاربری"))
        body.addView(actionRow("ورود به حساب", "برای کاربران دارای حساب", "↪") { closeAccount(); webView.evaluateJavascript("document.getElementById('accountOpen')?.click()", null) }, matchWrap())
        body.addView(actionRow("ثبت‌نام حساب جدید", "ساخت حساب کاربری تازه", "＋") { closeAccount(); webView.evaluateJavascript("document.getElementById('accountOpen')?.click();document.querySelector('[data-auth-tab=register]')?.click()", null) }, matchWrap())
        val note = card()
        note.addView(label("اطلاعیه", 14f, gold, true))
        note.addView(label("این بخش فعلاً جایگاه ورود و ثبت‌نام را در برنامه آماده کرده است؛ برای فعال‌شدن واقعی حساب‌ها، باید سرویس امن ثبت‌نام، ورود و پایگاه داده کاربران به سرور افغان مارکت اضافه شود. اطلاعات ورود خود را در این نسخه وارد نکنید.", 12f, muted, false))
        body.addView(note, matchWrap())
        scroll.addView(body); content.addView(scroll)
    }

    private fun closeAccount() {
        accountOpen = false; topBar.removeAllViews()
        val brand = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL }
        brand.addView(label("افغان مارکت", 19f, textColor(), true)); brand.addView(label("بازار هوشمند افغانستان", 10f, muted, false))
        topBar.addView(brand, LinearLayout.LayoutParams(0, dp(52), 1f))
        topBar.addView(accountButton())
        val settings = TextView(this).apply { text = "⚙  تنظیمات"; textSize = 14f; setTextColor(Color.WHITE); gravity = Gravity.CENTER; setPadding(dp(14), dp(11), dp(14), dp(11)); background = rounded(blue, 14); setOnClickListener { showSettings() } }
        topBar.addView(settings); content.removeAllViews(); content.addView(webView)
    }
    private fun showSettings() {
        settingsOpen = true
        topBar.removeAllViews()
        val back = TextView(this).apply {
            text = "‹  برگشت"; textSize = 15f; setTextColor(blue); gravity = Gravity.CENTER
            setPadding(0, dp(12), dp(16), dp(12)); setOnClickListener { closeSettings() }
        }
        topBar.addView(back)
        topBar.addView(label("تنظیمات برنامه", 18f, textColor(), true), LinearLayout.LayoutParams(0, dp(52), 1f))
        content.removeAllViews()
        val scroll = ScrollView(this).apply { isFillViewport = true; setBackgroundColor(pageBg()) }
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(18), dp(16), dp(28)) }
        val hero = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(18), dp(16), dp(18))
            background = rounded(if (darkMode) Color.rgb(18, 54, 91) else Color.rgb(224, 238, 255), 22)
        }
        hero.addView(afghanistanMark(), LinearLayout.LayoutParams(dp(94), dp(106)))
        val heroText = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(14), 0, 0, 0) }
        heroText.addView(label("مرکز تنظیمات", 19f, textColor(), true))
        heroText.addView(label("افغان مارکت", 16f, gold, true))
        heroText.addView(label("هویت افغانستان؛ تجربه‌ای مدرن و هوشمند.", 11f, muted, false))
        hero.addView(heroText, LinearLayout.LayoutParams(0, -2, 1f))
        body.addView(hero, matchWrap())
        body.addView(sectionTitle("ظاهر و نمایش"))
        val themeRow = settingRow("حالت نمایش", "تغییر میان حالت تاریک و روشن", "◐")
        val themeSwitch = Switch(this).apply { isChecked = darkMode; buttonTintList = android.content.res.ColorStateList.valueOf(blue) }
        themeRow.addView(themeSwitch)
        themeSwitch.setOnCheckedChangeListener { _, checked ->
            darkMode = checked; prefs.edit().putBoolean("dark_mode", checked).apply()
            window.statusBarColor = pageBg(); window.navigationBarColor = pageBg()
            toast(if (checked) "حالت تاریک فعال شد" else "حالت روشن فعال شد")
            showSettings()
        }
        body.addView(themeRow, matchWrap())
        val zoomLabel = label("اندازه نوشته‌ها", 14f, textColor(), true)
        zoomLabel.setPadding(dp(4), dp(16), dp(4), dp(4)); body.addView(zoomLabel)
        val zoomCard = card()
        val currentZoom = prefs.getInt("text_zoom", 100)
        val zoomValue = label("$currentZoom٪", 13f, blue, true)
        val zoomLine = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        zoomLine.addView(label("کوچک", 11f, muted, false))
        val seek = SeekBar(this).apply { max = 60; progress = (currentZoom - 80).coerceIn(0, 60); progressTintList = android.content.res.ColorStateList.valueOf(blue); thumbTintList = android.content.res.ColorStateList.valueOf(blue) }
        zoomLine.addView(seek, LinearLayout.LayoutParams(0, dp(42), 1f))
        zoomLine.addView(label("بزرگ", 11f, muted, false))
        zoomValue.setPadding(0, dp(8), 0, 0)
        zoomCard.addView(zoomValue); zoomCard.addView(zoomLine)
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(s: SeekBar?, p: Int, user: Boolean) { val z=80+p; zoomValue.text="$z٪"; if(user) { prefs.edit().putInt("text_zoom", z).apply(); webView.settings.textZoom=z } }
            override fun onStartTrackingTouch(s: SeekBar?) {}
            override fun onStopTrackingTouch(s: SeekBar?) {}
        })
        body.addView(zoomCard, matchWrap())

        body.addView(sectionTitle("دانلودها"))
        val noticeRow = settingRow("اعلان پایان دانلود", "نمایش اعلان هنگام تکمیل دانلود APK", "↓")
        val notice = Switch(this).apply { isChecked = prefs.getBoolean("download_notice", true) }
        noticeRow.addView(notice); notice.setOnCheckedChangeListener { _, checked -> prefs.edit().putBoolean("download_notice", checked).apply() }
        body.addView(noticeRow, matchWrap())

        body.addView(sectionTitle("مدیریت برنامه"))
        body.addView(actionRow("بارگذاری دوباره فروشگاه", "تازه‌سازی محتوای افغان مارکت", "↻") { closeSettings(); webView.reload() }, matchWrap())
        body.addView(actionRow("پاک‌سازی حافظه موقت", "حذف فایل‌های موقت مرورگر برنامه", "⌫") {
            webView.clearCache(true); webView.clearFormData(); toast("حافظه موقت پاک شد")
        }, matchWrap())
        body.addView(actionRow("حریم خصوصی", "باز کردن صفحه فروشگاه برای بررسی اطلاعات", "◇") {
            closeSettings(); webView.loadUrl(homeUrl)
        }, matchWrap())

        body.addView(sectionTitle("درباره برنامه"))
        val about = card()
        about.addView(label("افغان مارکت 🇦🇫", 17f, textColor(), true))
        about.addView(label("نسخه ۱.۰.۱  •  ساخته‌شده برای کاربران افغانستان", 12f, muted, false))
        about.addView(label("تیم توسعه: عظیمی و جوانان مزار شریف", 12f, muted, false))
        body.addView(about, matchWrap())
        body.addView(label("تنظیمات این صفحه روی همین دستگاه ذخیره می‌شود.", 11f, muted, false).apply { gravity = Gravity.CENTER; setPadding(0, dp(18), 0, 0) })
        scroll.addView(body); content.addView(scroll)
    }

    private fun closeSettings() {
        settingsOpen = false
        topBar.removeAllViews()
        val brand = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL }
        brand.addView(label("افغان مارکت", 19f, textColor(), true)); brand.addView(label("بازار هوشمند افغانستان", 10f, muted, false))
        topBar.addView(brand, LinearLayout.LayoutParams(0, dp(52), 1f))
        val settings = TextView(this).apply { text="⚙  تنظیمات"; textSize=14f; setTextColor(Color.WHITE); gravity=Gravity.CENTER; setPadding(dp(14),dp(11),dp(14),dp(11)); background=rounded(blue,14); setOnClickListener { showSettings() } }
        topBar.addView(accountButton())
        topBar.addView(settings)
        content.removeAllViews(); content.addView(webView)
    }


    // Premium Afghan identity crest: tricolour shield, golden frame and mosque motif.
    private fun afghanistanMark(): View = object : View(this) {
        private val p = Paint(Paint.ANTI_ALIAS_FLAG)
        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val cx = width / 2f
            val scale = minOf(width / 112f, height / 124f)
            canvas.save()
            canvas.translate(cx - 56f * scale, (height - 124f * scale) / 2f)
            canvas.scale(scale, scale)
            p.style = Paint.Style.FILL
            p.shader = LinearGradient(12f, 4f, 100f, 116f, intArrayOf(Color.rgb(27,65,112), Color.rgb(7,22,42)), null, Shader.TileMode.CLAMP)
            canvas.drawRoundRect(RectF(3f,3f,109f,121f),28f,28f,p)
            p.shader = null
            p.style = Paint.Style.STROKE; p.strokeWidth = 2.2f; p.color = gold
            canvas.drawRoundRect(RectF(7f,7f,105f,117f),25f,25f,p)
            val shield = Path().apply {
                moveTo(20f,23f); lineTo(92f,23f); lineTo(88f,78f)
                quadTo(56f,111f,24f,78f); close()
            }
            canvas.save(); canvas.clipPath(shield)
            p.style = Paint.Style.FILL
            p.color = Color.rgb(20,25,31); canvas.drawRect(16f,20f,40f,105f,p)
            p.color = Color.rgb(183,48,54); canvas.drawRect(40f,20f,64f,105f,p)
            p.color = Color.rgb(28,125,75); canvas.drawRect(64f,20f,98f,105f,p)
            canvas.restore()
            p.style = Paint.Style.STROKE; p.strokeWidth = 2.4f; p.color = gold
            canvas.drawPath(shield,p)
            p.style = Paint.Style.FILL; p.color = Color.WHITE
            // Mosque arch and dome.
            canvas.drawArc(RectF(39f,43f,73f,77f),180f,180f,false,p)
            canvas.drawRect(39f,60f,73f,79f,p)
            canvas.drawRect(34f,77f,78f,81f,p)
            canvas.drawRect(45f,53f,49f,78f,p); canvas.drawRect(63f,53f,67f,78f,p)
            canvas.drawRect(53f,63f,59f,80f,p)
            canvas.drawCircle(56f,39f,5f,p)
            canvas.drawRect(54.5f,31f,57.5f,36f,p)
            // Minarets.
            canvas.drawRect(28f,54f,34f,80f,p); canvas.drawRect(78f,54f,84f,80f,p)
            canvas.drawRect(26f,51f,36f,55f,p); canvas.drawRect(76f,51f,86f,55f,p)
            p.style = Paint.Style.STROKE; p.strokeWidth = 1.4f; p.color = gold
            canvas.drawLine(56f,14f,56f,19f,p)
            p.style = Paint.Style.FILL; p.color = gold
            canvas.drawCircle(56f,13f,2.4f,p)
            canvas.restore()
        }
    }.apply { contentDescription = "نماد هنری افغانستان" }

    private fun sectionTitle(s: String): TextView = label(s,15f,gold,true).apply { setPadding(dp(4),dp(22),dp(4),dp(9)) }
    private fun settingRow(title:String, sub:String, symbol:String): LinearLayout {
        val row=card(); val icon=TextView(this).apply { text=symbol; textSize=20f; setTextColor(blue); gravity=Gravity.CENTER; background=rounded(if(darkMode) Color.rgb(24,52,82) else Color.rgb(230,240,252),14) }
        row.addView(icon, LinearLayout.LayoutParams(dp(42),dp(42)))
        val texts=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL; setPadding(dp(12),0,dp(8),0); gravity=Gravity.CENTER_VERTICAL }
        texts.addView(label(title,14f,textColor(),true)); texts.addView(label(sub,11f,muted,false))
        row.addView(texts,LinearLayout.LayoutParams(0,-2,1f)); row.gravity=Gravity.CENTER_VERTICAL; return row
    }
    private fun actionRow(title:String,sub:String,symbol:String,action:()->Unit): LinearLayout {
        val row=settingRow(title,sub,symbol); val arrow=label("‹",25f,muted,true); row.addView(arrow); row.isClickable=true; row.setOnClickListener { action() }; return row
    }
    private fun card(): LinearLayout = LinearLayout(this).apply { orientation=LinearLayout.VERTICAL; setPadding(dp(15),dp(13),dp(15),dp(13)); background=rounded(cardBg(),18) }
    private fun label(s:String,size:Float,color:Int,bold:Boolean)=TextView(this).apply { text=s; textSize=size; setTextColor(color); if(bold) setTypeface(typeface,Typeface.BOLD); gravity=Gravity.CENTER_VERTICAL }
    private fun rounded(color:Int,radius:Int)=GradientDrawable().apply { setColor(color); cornerRadius=dp(radius).toFloat(); setStroke(dp(1),if(darkMode) Color.rgb(34,58,83) else Color.rgb(220,229,240)) }
    private fun pageBg()=if(darkMode) navy else Color.rgb(241,245,250)
    private fun cardBg()=if(darkMode) panel else Color.WHITE
    private fun textColor()=if(darkMode) white else Color.rgb(20,35,55)
    private fun matchWrap()=LinearLayout.LayoutParams(-1,-2).apply { bottomMargin=dp(9) }
    private fun dp(v:Int)=(v*resources.displayMetrics.density).toInt()
    private fun toast(s:String)=Toast.makeText(this,s,Toast.LENGTH_SHORT).show()

    @Deprecated("Deprecated in Android API; retained for broad device compatibility")
    override fun onBackPressed() { if(accountOpen) closeAccount() else if(settingsOpen) closeSettings() else if(webView.canGoBack()) webView.goBack() else super.onBackPressed() }
    override fun onSaveInstanceState(outState:Bundle) { webView.saveState(outState); super.onSaveInstanceState(outState) }
    override fun onDestroy() { webView.destroy(); super.onDestroy() }
}