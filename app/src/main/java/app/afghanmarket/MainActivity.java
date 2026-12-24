package app.afghanmarket;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import java.util.Locale;

public class MainActivity extends Activity {
 private static final String HOME="https://afghan-market-qwap.vercel.app/";
 private static final int REQUEST_INSTALL_PERMISSION=7102;
 private static final int REQUEST_INSTALL_RESULT=7103;
 private static final int REQUEST_FILE_CHOOSER=7104;
 private static final String APK_MIME="application/vnd.android.package-archive";
 private WebView web;
 private DownloadManager dm;
 private long active=-1;
 private Handler handler=new Handler(Looper.getMainLooper());
 private LinearLayout downloadPanel;
 private ProgressBar progress;
 private TextView progressText;
 private Button cancelButton;
 private boolean polling=false;
 private Uri pendingInstallUri;
 private boolean installerLaunched=false;
 private ValueCallback<Uri[]> filePathCallback;
 private String lastQueuedUrl="";
 private long lastQueuedAt=0;

 private final Runnable progressPoll=new Runnable(){
  @Override public void run(){
   if(active<0||!polling)return;
   try( android.database.Cursor cur=dm.query(new DownloadManager.Query().setFilterById(active)) ){
    if(cur!=null&&cur.moveToFirst()){
     int status=cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
     long total=cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
     long done=cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
     if(total>0){
      int percent=(int)Math.min(100,(done*100L)/total);
      progress.setIndeterminate(false);progress.setMax(100);progress.setProgress(percent);
      progressText.setText("در حال دریافت: "+percent+"٪");setPageDownloadState("downloading",percent);
     }else{
      progress.setIndeterminate(true);
      progressText.setText("در حال دریافت برنامه…");setPageDownloadState("downloading",0);
     }
     if(status==DownloadManager.STATUS_SUCCESSFUL){
      polling=false;progress.setIndeterminate(false);progress.setProgress(100);
      progressText.setText("در حال آماده‌سازی نصب…");setPageDownloadState("preparing",100);
      openDownloadedPackage();return;
     }
     if(status==DownloadManager.STATUS_FAILED){
      polling=false;progressText.setText("دریافت ناموفق بود.");setPageDownloadState("failed",0);
      cancelButton.setText("بستن");return;
     }
    }
   }catch(Exception e){polling=false;progressText.setText("خطا در بررسی دانلود.");setPageDownloadState("failed",0);cancelButton.setText("بستن");}
   if(polling)handler.postDelayed(this,350);
  }
 };

 private String format(long bytes){
  if(bytes<0)return "نامشخص";
  if(bytes<1024)return bytes+" بایت";
  if(bytes<1024*1024)return String.format(Locale.US,"%.0f کیلوبایت",bytes/1024.0);
  return String.format(Locale.US,"%.1f مگابایت",bytes/(1024.0*1024.0));
 }
 private void setPageDownloadState(String state,int percent){
  if(web==null)return;
  String script="if(window.AfghanMarketDownloadState){window.AfghanMarketDownloadState('"+state+"',"+percent+");}";
  web.post(()->web.evaluateJavascript(script,null));
 }
 private void showDownloadPanel(){
  downloadPanel.setVisibility(View.VISIBLE);
  progress.setIndeterminate(true);progress.setProgress(0);
  progressText.setText("در حال آغاز دریافت از افغان مارکت…");
  cancelButton.setText("لغو دانلود");
  setPageDownloadState("downloading",0);
 }
 private void startDownload(String url,String userAgent,String contentDisposition,String mimeType){
  long now=System.currentTimeMillis();
  if(url.equals(lastQueuedUrl)&&now-lastQueuedAt<1800)return;
  lastQueuedUrl=url;lastQueuedAt=now;
  installerLaunched=false;pendingInstallUri=null;
  Uri uri=Uri.parse(url);
  if(!"https".equalsIgnoreCase(uri.getScheme())||!HOME.startsWith(uri.getScheme()+"://"+uri.getHost()+"/")||
     !"/api/apps".equals(uri.getPath())||uri.getQueryParameter("download_id")==null){
   Toast.makeText(this,"فقط فایل‌های منتشرشده در افغان مارکت قابل دریافت است.",Toast.LENGTH_LONG).show();return;
  }
  if(active>=0)dm.remove(active);
  DownloadManager.Request request=new DownloadManager.Request(uri);
  request.setMimeType(APK_MIME);
  String cookie=CookieManager.getInstance().getCookie(url);
  if(cookie!=null)request.addRequestHeader("Cookie",cookie);
  if(userAgent!=null)request.addRequestHeader("User-Agent",userAgent);
  request.setTitle("دریافت برنامه از افغان مارکت");
  request.setDescription("درصد دریافت در داخل افغان مارکت نمایش داده می‌شود");
  request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_HIDDEN);
  request.setAllowedOverMetered(true);request.setAllowedOverRoaming(true);
  request.setDestinationInExternalFilesDir(this,Environment.DIRECTORY_DOWNLOADS,"afghan-market-app-"+now+".apk");
  active=dm.enqueue(request);
  showDownloadPanel();polling=true;handler.removeCallbacks(progressPoll);handler.post(progressPoll);
 }
 private void openDownloadedPackage(){
  Uri uri=dm.getUriForDownloadedFile(active);
  if(uri==null){progressText.setText("دانلود انجام شد، اما فایل قابل بازکردن نیست.");cancelButton.setText("بستن");return;}
  pendingInstallUri=uri;
  if(Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){
   progressText.setText("برای نصب، اجازهٔ نصب را فعال کنید.");setPageDownloadState("permission",100);
   cancelButton.setText("فعال‌کردن اجازهٔ نصب");
   cancelButton.setOnClickListener(v->{
    Intent settings=new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName()));
    startActivityForResult(settings,REQUEST_INSTALL_PERMISSION);
   });
   return;
  }
  launchInstaller();
 }
 private void launchInstaller(){
  if(pendingInstallUri==null||installerLaunched)return;
  try{
   installerLaunched=true;
   setPageDownloadState("installing",100);
   Intent install=new Intent(Intent.ACTION_INSTALL_PACKAGE);
   install.setDataAndType(pendingInstallUri,APK_MIME);
   install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
   install.putExtra(Intent.EXTRA_RETURN_RESULT,true);
   startActivityForResult(install,REQUEST_INSTALL_RESULT);
   progressText.setText("لطفاً نصب را در پنجرهٔ اندروید تأیید کنید.");setPageDownloadState("awaiting",100);
   cancelButton.setText("بستن");
   cancelButton.setOnClickListener(v->hideDownloadPanel());
  }catch(Exception e){
   installerLaunched=false;
   progressText.setText("بازکردن نصب‌کننده ناموفق بود.");setPageDownloadState("failed",100);
   cancelButton.setText("بستن");
  }
 }
 private void hideDownloadPanel(){polling=false;downloadPanel.setVisibility(View.GONE);}
 private final BroadcastReceiver receiver=new BroadcastReceiver(){
  @Override public void onReceive(Context c,Intent i){
   if(i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID,-1)!=active)return;
   handler.removeCallbacks(progressPoll);polling=true;progressPoll.run();
  }
 };
 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  dm=(DownloadManager)getSystemService(DOWNLOAD_SERVICE);
  IntentFilter filter=new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
  if(Build.VERSION.SDK_INT>=33)registerReceiver(receiver,filter,Context.RECEIVER_EXPORTED);else registerReceiver(receiver,filter);
  web=new WebView(this);
  web.getSettings().setJavaScriptEnabled(true);web.getSettings().setDomStorageEnabled(true);web.getSettings().setAllowFileAccess(false);web.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail){
    if(view!=web)return true;
    recoverWebView();
    Toast.makeText(MainActivity.this,"نمایش سایت دوباره راه‌اندازی شد.",Toast.LENGTH_LONG).show();
    return true;
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
    Uri uri=request.getUrl();
    if("https".equalsIgnoreCase(uri.getScheme())&&HOME.startsWith(uri.getScheme()+"://"+uri.getHost()+"/")&&
       "/api/apps".equals(uri.getPath())&&uri.getQueryParameter("download_id")!=null){
     startDownload(uri.toString(),null,null,null);return true;
    }
    return false;
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,String url){
    Uri uri=Uri.parse(url);
    if("https".equalsIgnoreCase(uri.getScheme())&&HOME.startsWith(uri.getScheme()+"://"+uri.getHost()+"/")&&
       "/api/apps".equals(uri.getPath())&&uri.getQueryParameter("download_id")!=null){
     startDownload(url,null,null,null);return true;
    }
    return false;
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(filePathCallback!=null)filePathCallback.onReceiveValue(null);
    filePathCallback=callback;
    Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT);
    pick.addCategory(Intent.CATEGORY_OPENABLE);
    pick.setType(APK_MIME);
    try{startActivityForResult(pick,REQUEST_FILE_CHOOSER);return true;}
    catch(Exception e){filePathCallback=null;callback.onReceiveValue(null);Toast.makeText(MainActivity.this,"بازکردن انتخاب فایل ممکن نشد.",Toast.LENGTH_LONG).show();return false;}
   }
  });
  web.setDownloadListener((url,ua,cd,mime,len)->startDownload(url,ua,cd,mime));
  downloadPanel=new LinearLayout(this);downloadPanel.setOrientation(LinearLayout.VERTICAL);
  downloadPanel.setPadding(18,14,18,14);downloadPanel.setBackgroundColor(0xFF082B69);downloadPanel.setElevation(18);
  progressText=new TextView(this);progressText.setTextColor(0xFFFFFFFF);progressText.setTextSize(14);progressText.setGravity(Gravity.CENTER);
  progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(100);
  if(Build.VERSION.SDK_INT>=21)progress.setProgressTintList(android.content.res.ColorStateList.valueOf(0xFF18A957));
  cancelButton=new Button(this);cancelButton.setText("لغو دانلود");
  downloadPanel.addView(progressText,new LinearLayout.LayoutParams(-1,-2));
  LinearLayout.LayoutParams pp=new LinearLayout.LayoutParams(-1,18);pp.topMargin=10;pp.bottomMargin=8;downloadPanel.addView(progress,pp);
  downloadPanel.addView(cancelButton,new LinearLayout.LayoutParams(-1,-2));downloadPanel.setVisibility(View.GONE);
  cancelButton.setOnClickListener(v->{if(active>=0&&polling){dm.remove(active);polling=false;progressText.setText("دانلود لغو شد.");cancelButton.setText("بستن");}else hideDownloadPanel();});
  FrameLayout root=new FrameLayout(this);root.addView(web,new FrameLayout.LayoutParams(-1,-1));
  FrameLayout.LayoutParams panelParams=new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM);
  panelParams.setMargins(12,0,12,16);
  root.addView(downloadPanel,panelParams);
  setContentView(root);
  if(b==null){web.loadUrl(HOME);}else{
   android.webkit.WebBackForwardList restored=web.restoreState(b);
   if(restored==null||restored.getSize()==0)web.loadUrl(HOME);
  }
 }
 private void recoverWebView(){
  if(web==null)return;
  WebView old=web;
  if(old.getParent() instanceof FrameLayout)((FrameLayout)old.getParent()).removeView(old);
  old.stopLoading();
  old.destroy();
  web=new WebView(this);
  web.getSettings().setJavaScriptEnabled(true);
  web.getSettings().setDomStorageEnabled(true);
  web.getSettings().setAllowFileAccess(false);
  web.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){
    if(view!=web)return true;
    handler.post(()->recoverWebView());
    return true;
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
    Uri uri=request.getUrl();
    if(isMarketDownload(uri)){startDownload(uri.toString(),null,null,null);return true;}
    return false;
   }
   @Override public boolean shouldOverrideUrlLoading(WebView view,String url){
    Uri uri=Uri.parse(url);
    if(isMarketDownload(uri)){startDownload(url,null,null,null);return true;}
    return false;
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(filePathCallback!=null)filePathCallback.onReceiveValue(null);
    filePathCallback=callback;
    Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT);
    pick.addCategory(Intent.CATEGORY_OPENABLE);pick.setType(APK_MIME);
    try{startActivityForResult(pick,REQUEST_FILE_CHOOSER);return true;}
    catch(Exception e){filePathCallback=null;callback.onReceiveValue(null);return false;}
   }
  });
  web.setDownloadListener((url,ua,cd,mime,len)->startDownload(url,ua,cd,mime));
  FrameLayout content=(FrameLayout)findViewById(android.R.id.content);
  FrameLayout root=(FrameLayout)content.getChildAt(0);
  root.addView(web,0,new FrameLayout.LayoutParams(-1,-1));
  web.loadUrl(HOME);
 }
 private boolean isMarketDownload(Uri uri){
  return "https".equalsIgnoreCase(uri.getScheme())&&
   HOME.startsWith(uri.getScheme()+"://"+uri.getHost()+"/")&&
   "/api/apps".equals(uri.getPath())&&uri.getQueryParameter("download_id")!=null;
 }
 @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
  super.onActivityResult(requestCode,resultCode,data);
  if(requestCode==REQUEST_FILE_CHOOSER){
   if(filePathCallback!=null){Uri selected=(resultCode==RESULT_OK&&data!=null)?data.getData():null;filePathCallback.onReceiveValue(selected==null?null:new Uri[]{selected});filePathCallback=null;}
   return;
  }
  if(requestCode==REQUEST_INSTALL_PERMISSION){
   if(Build.VERSION.SDK_INT<26||getPackageManager().canRequestPackageInstalls())launchInstaller();
   else{installerLaunched=false;progressText.setText("اجازهٔ نصب فعال نشد.");setPageDownloadState("permission",100);cancelButton.setText("تلاش دوباره");cancelButton.setOnClickListener(v->openDownloadedPackage());}
   return;
  }
  if(requestCode==REQUEST_INSTALL_RESULT){
   installerLaunched=false;pendingInstallUri=null;
   if(resultCode==RESULT_OK){progressText.setText("برنامه نصب شد.");setPageDownloadState("installed",100);}
   else{progressText.setText("نصب تکمیل نشد.");setPageDownloadState("install_cancelled",100);}
   cancelButton.setText("بستن");cancelButton.setOnClickListener(v->hideDownloadPanel());
  }
 }
 @Override protected void onResume(){super.onResume();if(pendingInstallUri!=null&&Build.VERSION.SDK_INT>=26&&getPackageManager().canRequestPackageInstalls())launchInstaller();}
 @Override protected void onSaveInstanceState(Bundle b){super.onSaveInstanceState(b);if(web!=null)web.saveState(b);}
 @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onDestroy(){polling=false;handler.removeCallbacks(progressPoll);if(filePathCallback!=null){filePathCallback.onReceiveValue(null);filePathCallback=null;}try{unregisterReceiver(receiver);}catch(Exception ignored){}if(web!=null)web.destroy();super.onDestroy();}
}