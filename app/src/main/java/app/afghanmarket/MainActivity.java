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
import androidx.core.content.FileProvider;
import java.io.*;
import java.net.*;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
 private static final String HOME="https://afghan-market-qwap.vercel.app/";
 private static final int REQUEST_INSTALL_PERMISSION=7102;
 private static final int REQUEST_INSTALL_RESULT=7103;
 private static final int REQUEST_FILE_CHOOSER=7104;
 private static final String APK_MIME="application/vnd.android.package-archive";
 private static final int BUFFER_SIZE=64*1024;
 private static final int MAX_RETRIES=10;
 private WebView web;
 private SharedPreferences downloadState;
 private Handler handler=new Handler(Looper.getMainLooper());
 private ExecutorService downloadExecutor=Executors.newSingleThreadExecutor();
 private volatile boolean pauseRequested=false;
 private volatile boolean cancelRequested=false;
 private volatile boolean isDownloading=false;
 private volatile HttpURLConnection activeConnection;
 private volatile long downloadedBytes=0;
 private volatile long totalBytes=-1;
 private volatile long currentSpeedBytesPerSecond=0;
 private volatile long lastProgressBytes=0;
 private volatile long lastProgressAt=0;
 private String activeUrl="";
 private String expectedSha256="";
 private File partialFile;
 private File completedFile;
 private LinearLayout downloadPanel;
 private ProgressBar progress;
 private TextView progressText;
 private Button pauseButton;
 private Button cancelButton;
 private Uri pendingInstallUri;
 private boolean installerLaunched=false;
 private ValueCallback<Uri[]> filePathCallback;
 private String lastQueuedUrl="";
 private long lastQueuedAt=0;

 private File getDownloadDir(){File dir=getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);return dir!=null?dir:getFilesDir();}
 private void saveDownloadState(){
  if(downloadState!=null)downloadState.edit().putString("download_url",activeUrl).apply();
 }
 private void clearDownloadState(){
  activeUrl="";expectedSha256="";
  if(downloadState!=null)downloadState.edit().remove("download_url").remove("download_etag").remove("download_sha256").apply();
 }
 private String format(long bytes){
  if(bytes<0)return "نامشخص";
  if(bytes<1024)return bytes+" بایت";
  if(bytes<1024*1024)return String.format(Locale.US,"%.0f کیلوبایت",bytes/1024.0);
  return String.format(Locale.US,"%.1f مگابایت",bytes/(1024.0*1024.0));
 }
 private void setPageDownloadState(String state,int percent){setPageDownloadState(state,percent,downloadedBytes,totalBytes,currentSpeedBytesPerSecond);}
 private void setPageDownloadState(String state,int percent,long done,long total,long speed){
  if(web==null)return;
  String script="if(window.AfghanMarketDownloadState){window.AfghanMarketDownloadState('"+state+"',"+percent+","+done+","+total+","+speed+");}";
  web.post(()->web.evaluateJavascript(script,null));
 }
 private void updateProgressUi(String state,String message,long done,long total,long speed){
  handler.post(()->{
   if(progressText==null)return;
   downloadedBytes=done;totalBytes=total;currentSpeedBytesPerSecond=speed;
   if(total>0){
    int percent=(int)Math.min(100,(done*100L)/total);
    progress.setIndeterminate(false);progress.setProgress(percent);
    progressText.setText(message+"  "+percent+"٪  •  "+format(done)+" / "+format(total)+"  •  "+format(speed)+"/ثانیه");
    setPageDownloadState(state,percent,done,total,speed);
   }else{
    progress.setIndeterminate(true);
    progressText.setText(message+"  "+format(done)+"  •  "+format(speed)+"/ثانیه");
    setPageDownloadState(state,0,done,total,speed);
   }
  });
 }
 private void setPausedUi(String message){
  long done=partialFile!=null&&partialFile.exists()?partialFile.length():0;
  updateProgressUi("paused",message,done,totalBytes,0);
  handler.post(()->{pauseButton.setText("ادامه دانلود");pauseButton.setEnabled(true);cancelButton.setText("لغو دانلود");});
 }
 private void showDownloadPanel(String message){
  downloadPanel.setVisibility(View.VISIBLE);
  progress.setIndeterminate(true);progress.setProgress(0);
  progressText.setText(message);
  pauseButton.setText("توقف موقت");
  cancelButton.setText("لغو دانلود");
  setPageDownloadState("downloading",0,downloadedBytes,totalBytes,0);
 }
 private boolean validDownloadUrl(String value){
  return DownloadSecurity.isAllowedDownloadUrl(value,HOME);
 }
 private void startDownload(String url,String userAgent,String contentDisposition,String mimeType){
  long now=System.currentTimeMillis();
  if(url.equals(lastQueuedUrl)&&now-lastQueuedAt<1800)return;
  lastQueuedUrl=url;lastQueuedAt=now;
  if(!validDownloadUrl(url)){
   Toast.makeText(this,"فقط فایل‌های منتشرشده در افغان مارکت قابل دریافت است.",Toast.LENGTH_LONG).show();return;
  }
  if(isDownloading){
   Toast.makeText(this,"یک دانلود دیگر در حال اجرا است.",Toast.LENGTH_SHORT).show();return;
  }
  String previous=downloadState.getString("download_url","");
  activeUrl=url;
  partialFile=new File(getDownloadDir(),"afghan-market-resume.apk.part");
  completedFile=new File(getDownloadDir(),"afghan-market-resume.apk");
  if(!url.equals(previous)){
   if(partialFile.exists())partialFile.delete();
   if(completedFile.exists())completedFile.delete();
  }
  saveDownloadState();
  installerLaunched=false;pendingInstallUri=null;
  resumeDownload();
 }
 private void resumeDownload(){
  if(isDownloading)return;
  if(activeUrl==null||activeUrl.isEmpty()||!validDownloadUrl(activeUrl)){
   setPausedUi("نشانی دانلود معتبر نیست.");return;
  }
  pauseRequested=false;cancelRequested=false;isDownloading=true;
  lastProgressBytes=partialFile!=null&&partialFile.exists()?partialFile.length():0;
  lastProgressAt=SystemClock.elapsedRealtime();
  showDownloadPanel(lastProgressBytes>0?"ادامه دریافت فایل…":"در حال آغاز دریافت از افغان مارکت…");
  downloadExecutor.execute(this::downloadLoop);
 }
 private void pauseDownload(){
  if(!isDownloading)return;
  pauseRequested=true;
  HttpURLConnection connection=activeConnection;
  if(connection!=null)connection.disconnect();
  handler.post(()->{pauseButton.setEnabled(false);progressText.setText("در حال توقف امن و نگهداری بخش دریافت‌شده…");});
 }
 private void cancelDownload(){
  cancelRequested=true;pauseRequested=true;
  HttpURLConnection connection=activeConnection;
  if(connection!=null)connection.disconnect();
  if(!isDownloading){
   if(partialFile!=null&&partialFile.exists())partialFile.delete();
   if(completedFile!=null&&completedFile.exists())completedFile.delete();
   clearDownloadState();downloadedBytes=0;totalBytes=-1;
   setPageDownloadState("cancelled",0,0,0,0);
   progressText.setText("دانلود لغو شد.");pauseButton.setText("بستن");cancelButton.setText("بستن");
  }
 }
 private long parseContentLength(HttpURLConnection connection){
  try{String value=connection.getHeaderField("Content-Length");return value==null?-1:Long.parseLong(value.trim());}catch(Exception e){return -1;}
 }
 private long parseTotal(String contentRange){
  if(contentRange==null)return -1;
  Matcher m=Pattern.compile("bytes\\s+(?:\\d+-\\d+|\\*)/(\\d+)",Pattern.CASE_INSENSITIVE).matcher(contentRange.trim());
  if(!m.matches())return -1;
  try{return Long.parseLong(m.group(1));}catch(Exception e){return -1;}
 }
 private long parseRangeStart(String contentRange){
  if(contentRange==null)return -1;
  Matcher m=Pattern.compile("bytes\\s+(\\d+)-(\\d+)/(?:\\d+|\\*)",Pattern.CASE_INSENSITIVE).matcher(contentRange.trim());
  if(!m.matches())return -1;
  try{return Long.parseLong(m.group(1));}catch(Exception e){return -1;}
 }
 private void downloadLoop(){
  int retries=0;
  while(!cancelRequested&&!pauseRequested&&retries<=MAX_RETRIES){
   HttpURLConnection connection=null;
   try{
    long offset=partialFile.exists()?partialFile.length():0;
    String savedEtag=downloadState.getString("download_etag","");
    if(offset>0&&(savedEtag.isEmpty()||savedEtag.startsWith("W/"))){
     partialFile.delete();offset=0;downloadState.edit().remove("download_etag").apply();
    }
    URL requestUrl=new URL(activeUrl);
    connection=(HttpURLConnection)requestUrl.openConnection();
    activeConnection=connection;
    connection.setConnectTimeout(20000);connection.setReadTimeout(30000);
    connection.setInstanceFollowRedirects(false);
    connection.setRequestProperty("Accept","application/vnd.android.package-archive");
    connection.setRequestProperty("User-Agent","Afghan-Market-Android-Store");
    if(offset>0){connection.setRequestProperty("Range","bytes="+offset+"-");connection.setRequestProperty("If-Range",savedEtag);}
    int status=connection.getResponseCode();
    if(cancelRequested||pauseRequested)break;
    if(status>=300&&status<400)throw new IOException("سرور تلاش کرد دانلود را به نشانی دیگری منتقل کند؛ این انتقال مجاز نیست.");
    String responseSha=connection.getHeaderField("X-APK-SHA256");
    String savedSha=downloadState.getString("download_sha256","");
    if(!DownloadSecurity.isValidSha256(responseSha))throw new IOException("اثر انگشت معتبر SHA-256 از سرور دریافت نشد؛ نصب متوقف شد.");
    if(offset>0&&!savedSha.equalsIgnoreCase(responseSha)){
     partialFile.delete();downloadState.edit().remove("download_etag").remove("download_sha256").apply();retries++;continue;
    }
    expectedSha256=responseSha.toLowerCase(Locale.ROOT);
    downloadState.edit().putString("download_sha256",expectedSha256).apply();
    if(status==416){
     long serverTotal=parseTotal(connection.getHeaderField("Content-Range"));
     if(serverTotal>=0&&serverTotal==offset){finishDownload(serverTotal);return;}
     partialFile.delete();downloadState.edit().remove("download_etag").apply();retries++;continue;
    }
    if(offset>0&&status==200){
     connection.disconnect();activeConnection=null;partialFile.delete();downloadState.edit().remove("download_etag").apply();retries++;continue;
    }
    String responseEtag=connection.getHeaderField("ETag");
    if(offset>0&&status==206&&!DownloadSecurity.isValidPartialResponse(status,offset,connection.getHeaderField("Content-Range"),savedEtag,responseEtag)){
     connection.disconnect();activeConnection=null;partialFile.delete();downloadState.edit().remove("download_etag").remove("download_sha256").apply();retries++;continue;
    }
    if(offset==0&&responseEtag!=null&&!responseEtag.isEmpty()&&!responseEtag.startsWith("W/"))downloadState.edit().putString("download_etag",responseEtag).apply();
    if(status!=200&&status!=206)throw new IOException("سرور پاسخ "+status+" فرستاد.");
    if(status==206){
     long start=parseRangeStart(connection.getHeaderField("Content-Range"));
     if(start!=offset)throw new IOException("محدودهٔ ادامهٔ دانلود با فایل موقت برابر نیست.");
     totalBytes=parseTotal(connection.getHeaderField("Content-Range"));
     if(totalBytes<0)throw new IOException("اندازهٔ کل فایل از سرور معتبر نیست.");
    }else{
     long length=parseContentLength(connection);
     totalBytes=length>0?length:-1;
    }
    downloadedBytes=offset;
    try(InputStream input=new BufferedInputStream(connection.getInputStream());
        OutputStream output=new BufferedOutputStream(new FileOutputStream(partialFile,offset>0))){
     byte[] buffer=new byte[BUFFER_SIZE];int count;
     while(!cancelRequested&&!pauseRequested&&(count=input.read(buffer))!=-1){
      output.write(buffer,0,count);
      downloadedBytes+=count;
      long now=SystemClock.elapsedRealtime();
      long speed=now>lastProgressAt&&downloadedBytes>=lastProgressBytes
       ?((downloadedBytes-lastProgressBytes)*1000L)/(now-lastProgressAt):0;
      if(now-lastProgressAt>=500){
       lastProgressAt=now;lastProgressBytes=downloadedBytes;currentSpeedBytesPerSecond=speed;
       updateProgressUi("downloading","در حال دریافت",downloadedBytes,totalBytes,speed);
      }
     }
     output.flush();
    }
    if(cancelRequested)break;
    if(pauseRequested){isDownloading=false;setPausedUi("دانلود متوقف شد؛ فایل موقت نگهداری شد.");return;}
    long actual=partialFile.length();
    if(totalBytes>0&&actual!=totalBytes)throw new IOException("حجم فایل کامل نیست؛ ادامهٔ دریافت دوباره تلاش می‌شود.");
    finishDownload(totalBytes);return;
   }catch(Exception error){
    if(cancelRequested)break;
    if(pauseRequested){isDownloading=false;setPausedUi("دانلود متوقف شد؛ فایل موقت نگهداری شد.");return;}
    retries++;
    if(retries>MAX_RETRIES){
     isDownloading=false;setPausedUi("اتصال برقرار نشد؛ برای ادامه، دوباره بزنید.");
     return;
    }
    long delay=Math.min(15000L,1000L*(1L<<Math.min(retries-1,4)));
    updateProgressUi("paused","اتصال قطع شد؛ تلاش دوباره تا "+(delay/1000)+" ثانیه دیگر",partialFile.exists()?partialFile.length():0,totalBytes,0);
    try{Thread.sleep(delay);}catch(InterruptedException ignored){Thread.currentThread().interrupt();break;}
   }finally{
    if(connection!=null)connection.disconnect();
    activeConnection=null;
   }
  }
  if(cancelRequested){
   if(partialFile!=null&&partialFile.exists())partialFile.delete();
   if(completedFile!=null&&completedFile.exists())completedFile.delete();
   clearDownloadState();downloadedBytes=0;totalBytes=-1;
   handler.post(()->{progressText.setText("دانلود لغو شد.");pauseButton.setText("بستن");cancelButton.setText("بستن");});
  }else if(pauseRequested)setPausedUi("دانلود متوقف شد؛ فایل موقت نگهداری شد.");
  isDownloading=false;
 }
 private void finishDownload(long expectedSize){
  try{
   long actual=partialFile.length();
   if(expectedSize>0&&actual!=expectedSize)throw new IOException("اندازهٔ فایل نهایی درست نیست.");
   if(actual<4)throw new IOException("فایل دریافت‌شده ناقص است.");
   if(!DownloadSecurity.matchesSha256(partialFile,expectedSha256))throw new IOException("تطبیق SHA-256 فایل APK ناموفق بود؛ فایل قابل نصب نیست.");
   try(InputStream in=new FileInputStream(partialFile)){
    byte[] header=new byte[4];if(in.read(header)!=4||header[0]!='P'||header[1]!='K'||header[2]!=3||header[3]!=4)throw new IOException("سرآغاز ZIP/APK معتبر نیست.");
   }
   if(completedFile.exists())completedFile.delete();
   if(!partialFile.renameTo(completedFile))throw new IOException("ذخیرهٔ فایل نهایی ممکن نشد.");
   downloadedBytes=completedFile.length();totalBytes=downloadedBytes;isDownloading=false;
   clearDownloadState();
   handler.post(()->{
    progress.setIndeterminate(false);progress.setProgress(100);
    progressText.setText("دریافت کامل شد؛ بررسی اولیهٔ فایل موفق بود.");
    setPageDownloadState("preparing",100,downloadedBytes,totalBytes,0);
    openDownloadedPackage();
   });
  }catch(Exception error){
   isDownloading=false;
   if(partialFile!=null&&partialFile.exists())partialFile.delete();
   downloadState.edit().remove("download_etag").remove("download_sha256").apply();
   expectedSha256="";
   handler.post(()->{progressText.setText("صحت فایل تأیید نشد؛ فایل پاک شد و باید دوباره دریافت شود.");setPageDownloadState("failed",0);pauseButton.setText("بستن");cancelButton.setText("بستن");});
  }
 }
 private void openDownloadedPackage(){
  try{
   pendingInstallUri=FileProvider.getUriForFile(this,getPackageName()+".files",completedFile);
   if(Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){
    progressText.setText("برای نصب، اجازهٔ نصب را فعال کنید.");setPageDownloadState("permission",100);
    pauseButton.setText("فعال‌کردن اجازهٔ نصب");
    pauseButton.setOnClickListener(v->{
     Intent settings=new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName()));
     startActivityForResult(settings,REQUEST_INSTALL_PERMISSION);
    });
    cancelButton.setText("بستن");return;
   }
   launchInstaller();
  }catch(Exception e){
   progressText.setText("فایل دریافت شد، اما بازکردن نصب‌کننده ممکن نشد.");
   setPageDownloadState("failed",100);pauseButton.setText("بستن");cancelButton.setText("بستن");
  }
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
   pauseButton.setText("بستن");cancelButton.setText("بستن");
   pauseButton.setOnClickListener(v->hideDownloadPanel());cancelButton.setOnClickListener(v->hideDownloadPanel());
  }catch(Exception e){
   installerLaunched=false;progressText.setText("بازکردن نصب‌کننده ناموفق بود.");
   setPageDownloadState("failed",100);pauseButton.setText("بستن");cancelButton.setText("بستن");
  }
 }
 private void hideDownloadPanel(){downloadPanel.setVisibility(View.GONE);}
 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  downloadState=getSharedPreferences("download_state",MODE_PRIVATE);
  expectedSha256=downloadState.getString("download_sha256","");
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
    if(validDownloadUrl(url)){startDownload(url,null,null,null);return true;}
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
    catch(Exception e){filePathCallback=null;callback.onReceiveValue(null);Toast.makeText(MainActivity.this,"بازکردن انتخاب فایل ممکن نشد.",Toast.LENGTH_LONG).show();return false;}
   }
  });
  web.setDownloadListener((url,ua,cd,mime,len)->startDownload(url,ua,cd,mime));
  downloadPanel=new LinearLayout(this);downloadPanel.setOrientation(LinearLayout.VERTICAL);
  downloadPanel.setPadding(18,14,18,14);downloadPanel.setBackgroundColor(0xFF062B1B);downloadPanel.setElevation(18);
  progressText=new TextView(this);progressText.setTextColor(0xFFFFFFFF);progressText.setTextSize(13);progressText.setGravity(Gravity.CENTER);
  progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(100);
  if(Build.VERSION.SDK_INT>=21)progress.setProgressTintList(android.content.res.ColorStateList.valueOf(0xFF18A957));
  LinearLayout actions=new LinearLayout(this);actions.setOrientation(LinearLayout.HORIZONTAL);
  pauseButton=new Button(this);pauseButton.setText("توقف موقت");
  cancelButton=new Button(this);cancelButton.setText("لغو دانلود");
  actions.addView(pauseButton,new LinearLayout.LayoutParams(0,-2,1));actions.addView(cancelButton,new LinearLayout.LayoutParams(0,-2,1));
  downloadPanel.addView(progressText,new LinearLayout.LayoutParams(-1,-2));
  LinearLayout.LayoutParams pp=new LinearLayout.LayoutParams(-1,18);pp.topMargin=10;pp.bottomMargin=8;downloadPanel.addView(progress,pp);
  downloadPanel.addView(actions,new LinearLayout.LayoutParams(-1,-2));downloadPanel.setVisibility(View.GONE);
  pauseButton.setOnClickListener(v->{if(isDownloading)pauseDownload();else if(!activeUrl.isEmpty())resumeDownload();else hideDownloadPanel();});
  cancelButton.setOnClickListener(v->{if(isDownloading||!activeUrl.isEmpty())cancelDownload();else hideDownloadPanel();});
  FrameLayout root=new FrameLayout(this);root.addView(web,new FrameLayout.LayoutParams(-1,-1));
  FrameLayout.LayoutParams panelParams=new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM);
  panelParams.setMargins(12,0,12,12);root.addView(downloadPanel,panelParams);
  setContentView(root);
  if(b==null)web.loadUrl(HOME);else web.restoreState(b);
  activeUrl=downloadState.getString("download_url","");
  partialFile=new File(getDownloadDir(),"afghan-market-resume.apk.part");
  completedFile=new File(getDownloadDir(),"afghan-market-resume.apk");
  if(!activeUrl.isEmpty()&&validDownloadUrl(activeUrl)&&partialFile.exists()){
   long done=partialFile.length();downloadedBytes=done;
   showDownloadPanel("دانلود قبلی آمادهٔ ادامه است.");
   setPausedUi("دانلود قبلی متوقف شده؛ ادامه بدهید.");
  }
 }
 @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
  super.onActivityResult(requestCode,resultCode,data);
  if(requestCode==REQUEST_FILE_CHOOSER){
   if(filePathCallback!=null){Uri selected=(resultCode==RESULT_OK&&data!=null)?data.getData():null;filePathCallback.onReceiveValue(selected==null?null:new Uri[]{selected});filePathCallback=null;}
   return;
  }
  if(requestCode==REQUEST_INSTALL_PERMISSION){
   if(Build.VERSION.SDK_INT<26||getPackageManager().canRequestPackageInstalls())launchInstaller();
   else{installerLaunched=false;progressText.setText("اجازهٔ نصب فعال نشد.");setPageDownloadState("permission",100);pauseButton.setText("تلاش دوباره");pauseButton.setOnClickListener(v->openDownloadedPackage());}
   return;
  }
  if(requestCode==REQUEST_INSTALL_RESULT){
   installerLaunched=false;pendingInstallUri=null;
   if(resultCode==RESULT_OK){progressText.setText("برنامه نصب شد.");setPageDownloadState("installed",100);}
   else{progressText.setText("نصب تکمیل نشد.");setPageDownloadState("install_cancelled",100);}
   pauseButton.setText("بستن");cancelButton.setText("بستن");
   pauseButton.setOnClickListener(v->hideDownloadPanel());cancelButton.setOnClickListener(v->hideDownloadPanel());
  }
 }
 @Override protected void onResume(){super.onResume();if(pendingInstallUri!=null&&Build.VERSION.SDK_INT>=26&&getPackageManager().canRequestPackageInstalls())launchInstaller();}
 @Override protected void onSaveInstanceState(Bundle b){super.onSaveInstanceState(b);if(web!=null)web.saveState(b);}
 @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onDestroy(){
  pauseRequested=true;HttpURLConnection connection=activeConnection;if(connection!=null)connection.disconnect();
  if(filePathCallback!=null){filePathCallback.onReceiveValue(null);filePathCallback=null;}
  if(web!=null)web.destroy();downloadExecutor.shutdownNow();super.onDestroy();
 }
}
