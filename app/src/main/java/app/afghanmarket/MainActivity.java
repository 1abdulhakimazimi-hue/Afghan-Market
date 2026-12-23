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
 private SharedPreferences downloadState;
 private long active=-1;
 private long lastProgressBytes=0;
 private long lastProgressAt=0;
 private long currentSpeedBytesPerSecond=0;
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
 private void saveActiveDownload(){if(downloadState!=null)downloadState.edit().putLong("active_download_id",active).apply();}

 private final Runnable progressPoll=new Runnable(){
  @Override public void run(){
   if(active<0||!polling)return;
   try( android.database.Cursor cur=dm.query(new DownloadManager.Query().setFilterById(active)) ){
    if(cur!=null&&cur.moveToFirst()){
     int status=cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
     long total=cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
     long done=cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
     long sampleTime=SystemClock.elapsedRealtime();
     currentSpeedBytesPerSecond=lastProgressAt>0&&sampleTime>lastProgressAt&&done>=lastProgressBytes?((done-lastProgressBytes)*1000L)/(sampleTime-lastProgressAt):0;
     lastProgressBytes=done;lastProgressAt=sampleTime;
     if(total>0){
      int percent=(int)Math.min(100,(done*100L)/total);
      progress.setIndeterminate(false);progress.setMax(100);progress.setProgress(percent);
      progressText.setText("در حال دریافت: "+percent+"٪");setPageDownloadState("downloading",percent,done,total,currentSpeedBytesPerSecond);
     }else{
      progress.setIndeterminate(true);
      progressText.setText("در حال دریافت برنامه…");setPageDownloadState("downloading",0,done,total,currentSpeedBytesPerSecond);
     }
     if(status==DownloadManager.STATUS_PAUSED){
      int reason=cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
      String pauseMessage=reason==DownloadManager.PAUSED_WAITING_FOR_NETWORK
       ?"اینترنت قطع شده؛ دانلود پس از اتصال دوباره ادامه می‌یابد."
       :reason==DownloadManager.PAUSED_QUEUED_FOR_WIFI
       ?"دانلود منتظر اتصال وای‌فای است."
       :"دانلود موقتاً متوقف شده و دوباره تلاش می‌کند.";
      progressText.setText(pauseMessage);
      int pausedPercent=total>0?(int)Math.min(100,(done*100L)/total):0;
      setPageDownloadState("paused",pausedPercent,done,total,0);
     }
     if(status==DownloadManager.STATUS_SUCCESSFUL){
      polling=false;progress.setIndeterminate(false);progress.setProgress(100);
      progressText.setText("در حال آماده‌سازی نصب…");setPageDownloadState("preparing",100);
      openDownloadedPackage();return;
     }
     if(status==DownloadManager.STATUS_FAILED){
      polling=false;progressText.setText("دریافت ناموفق بود.");setPageDownloadState("failed",0);
      active=-1;saveActiveDownload();cancelButton.setText("بستن");return;
     }
    }else{
     polling=false;progressText.setText("فایل دریافت در دستگاه پیدا نشد.");setPageDownloadState("failed",0);
     active=-1;saveActiveDownload();cancelButton.setText("بستن");return;
    }
   }catch(Exception e){polling=false;progressText.setText("خطا در بررسی دانلود.");setPageDownloadState("failed",0);active=-1;saveActiveDownload();cancelButton.setText("بستن");}
   if(polling)handler.postDelayed(this,350);
  }
 };

 private String format(long bytes){
  if(bytes<0)return "نامشخص";
  if(bytes<1024)return bytes+" بایت";
  if(bytes<1024*1024)return String.format(Locale.US,"%.0f کیلوبایت",bytes/1024.0);
  return String.format(Locale.US,"%.1f مگابایت",bytes/(1024.0*1024.0));
 }
 private void setPageDownloadState(String state,int percent){setPageDownloadState(state,percent,0,0,0);}
 private void setPageDownloadState(String state,int percent,long downloaded,long total,long speed){
  if(web==null)return;
  String script="if(window.AfghanMarketDownloadState){window.AfghanMarketDownloadState('"+state+"',"+percent+","+downloaded+","+total+","+speed+");}";
  web.post(()->web.evaluateJavascript(script,null));
 }
 private void showDownloadPanel(){
  downloadPanel.setVisibility(View.GONE);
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
  request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
  request.setAllowedOverMetered(true);request.setAllowedOverRoaming(true);
  request.setDestinationInExternalFilesDir(this,Environment.DIRECTORY_DOWNLOADS,"afghan-market-app-"+now+".apk");
  lastProgressBytes=0;lastProgressAt=SystemClock.elapsedRealtime();currentSpeedBytesPerSecond=0;
  active=dm.enqueue(request);
  saveActiveDownload();
  showDownloadPanel();polling=true;handler.removeCallbacks(progressPoll);handler.post(progressPoll);
 }
 private void openDownloadedPackage(){
  Uri uri=dm.getUriForDownloadedFile(active);
  if(uri==null){progressText.setText("دانلود انجام شد، اما فایل قابل بازکردن نیست.");active=-1;saveActiveDownload();cancelButton.setText("بستن");return;}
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
  downloadState=getSharedPreferences("download_state",MODE_PRIVATE);
  active=downloadState.getLong("active_download_id",-1);
  IntentFilter filter=new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
  if(Build.VERSION.SDK_INT>=33)registerReceiver(receiver,filter,Context.RECEIVER_EXPORTED);else registerReceiver(receiver,filter);
  web=new WebView(this);
  web.getSettings().setJavaScriptEnabled(true);web.getSettings().setDomStorageEnabled(true);web.getSettings().setAllowFileAccess(false);
  web.setWebViewClient(new WebViewClient(){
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
  downloadPanel.setPadding(18,14,18,14);downloadPanel.setBackgroundColor(0xFF062B1B);downloadPanel.setElevation(18);
  progressText=new TextView(this);progressText.setTextColor(0xFFFFFFFF);progressText.setTextSize(14);progressText.setGravity(Gravity.CENTER);
  progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(100);
  if(Build.VERSION.SDK_INT>=21)progress.setProgressTintList(android.content.res.ColorStateList.valueOf(0xFF18A957));
  cancelButton=new Button(this);cancelButton.setText("لغو دانلود");
  downloadPanel.addView(progressText,new LinearLayout.LayoutParams(-1,-2));
  LinearLayout.LayoutParams pp=new LinearLayout.LayoutParams(-1,18);pp.topMargin=10;pp.bottomMargin=8;downloadPanel.addView(progress,pp);
  downloadPanel.addView(cancelButton,new LinearLayout.LayoutParams(-1,-2));downloadPanel.setVisibility(View.GONE);
  cancelButton.setOnClickListener(v->{if(active>=0&&polling){dm.remove(active);polling=false;active=-1;saveActiveDownload();progressText.setText("دانلود لغو شد.");cancelButton.setText("بستن");}else hideDownloadPanel();});
  FrameLayout root=new FrameLayout(this);root.addView(web,new FrameLayout.LayoutParams(-1,-1));
  // وضعیت دریافت اکنون داخل دکمهٔ سبز صفحه نمایش داده می‌شود؛ پنل بزرگ پایین حذف شد.
  setContentView(root);
  if(b==null)web.loadUrl(HOME);else web.restoreState(b);
  if(active>=0){polling=true;handler.postDelayed(progressPoll,500);}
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
   installerLaunched=false;pendingInstallUri=null;active=-1;saveActiveDownload();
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