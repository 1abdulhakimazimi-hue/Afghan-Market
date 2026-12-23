package app.afghanmarket;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.view.Gravity;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import androidx.core.content.FileProvider;
import java.io.File;

public class MainActivity extends Activity {
 private static final String HOME="https://afghan-market-qwap.vercel.app/";
 private WebView web;
 private DownloadManager dm;
 private long active=-1;
 private Handler handler=new Handler(Looper.getMainLooper());
 private LinearLayout downloadPanel;
 private ProgressBar progress;
 private TextView progressText;
 private Button cancelButton;
 private boolean polling=false;

 private final Runnable progressPoll=new Runnable(){
  @Override public void run(){
   if(active<0||!polling)return;
   try(Cursor cur=dm.query(new DownloadManager.Query().setFilterById(active))){
    if(cur!=null&&cur.moveToFirst()){
     int status=cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
     long total=cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
     long done=cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
     if(total>0){
      int percent=(int)Math.min(100,(done*100L)/total);
      progress.setIndeterminate(false);progress.setMax(100);progress.setProgress(percent);
      progressText.setText("در حال دریافت برنامه: "+percent+"٪  |  "+format(done)+" از "+format(total));
     }else{
      progress.setIndeterminate(true);
      progressText.setText("در حال دریافت برنامه از افغان مارکت…  |  "+format(done));
     }
     if(status==DownloadManager.STATUS_SUCCESSFUL){polling=false;progress.setProgress(100);progressText.setText("دانلود تکمیل شد؛ در حال بازکردن نصب‌کننده…");return;}
     if(status==DownloadManager.STATUS_FAILED){polling=false;progressText.setText("دانلود ناموفق بود. لطفاً دوباره تلاش کنید.");cancelButton.setText("بستن");return;}
    }
   }catch(Exception e){polling=false;progressText.setText("بررسی وضعیت دانلود ممکن نشد.");}
   if(polling)handler.postDelayed(this,500);
  }
 };

 private String format(long bytes){
  if(bytes<0)return "نامشخص";
  if(bytes<1024)return bytes+" بایت";
  if(bytes<1024*1024)return String.format(java.util.Locale.US,"%.0f کیلوبایت",bytes/1024.0);
  return String.format(java.util.Locale.US,"%.1f مگابایت",bytes/(1024.0*1024.0));
 }
 private void showDownloadPanel(){
  downloadPanel.setVisibility(View.VISIBLE);
  progress.setIndeterminate(true);progress.setProgress(0);
  progressText.setText("در حال آغاز دریافت از افغان مارکت…");
  cancelButton.setText("لغو دانلود");
 }
 private void hideDownloadPanel(){polling=false;downloadPanel.setVisibility(View.GONE);}

 private final BroadcastReceiver receiver=new BroadcastReceiver(){
  @Override public void onReceive(Context c,Intent i){
   if(i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID,-1)!=active)return;
   try(Cursor cur=dm.query(new DownloadManager.Query().setFilterById(active))){
    if(cur==null||!cur.moveToFirst()||cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))!=DownloadManager.STATUS_SUCCESSFUL){
     polling=false;progressText.setText("دانلود ناموفق بود؛ دوباره تلاش کنید.");cancelButton.setText("بستن");return;
    }
    polling=false;progress.setIndeterminate(false);progress.setProgress(100);
    progressText.setText("دانلود تکمیل شد؛ در حال بازکردن نصب‌کننده…");
    Uri downloaded=dm.getUriForDownloadedFile(active);
    if(downloaded==null){progressText.setText("فایل دریافت شد؛ از بخش دانلودها آن را باز کنید.");cancelButton.setText("بستن");return;}
    Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(downloaded,"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_ACTIVITY_NEW_TASK);
    try{startActivity(install);}catch(Exception e){progressText.setText("فایل دریافت شد؛ برای نصب، روی فایل دانلودشده بزنید.");cancelButton.setText("بستن");}
   }
  }
 };

 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  dm=(DownloadManager)getSystemService(DOWNLOAD_SERVICE);
  IntentFilter f=new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
  if(Build.VERSION.SDK_INT>=33)registerReceiver(receiver,f,Context.RECEIVER_NOT_EXPORTED);else registerReceiver(receiver,f);

  web=new WebView(this);
  web.getSettings().setJavaScriptEnabled(true);
  web.getSettings().setDomStorageEnabled(true);
  web.getSettings().setAllowFileAccess(false);
  web.setWebViewClient(new WebViewClient());
  web.setWebChromeClient(new WebChromeClient());

  downloadPanel=new LinearLayout(this);
  downloadPanel.setOrientation(LinearLayout.VERTICAL);
  downloadPanel.setPadding(18,14,18,14);
  downloadPanel.setBackgroundColor(0xFF071B4E);
  downloadPanel.setElevation(18);
  progressText=new TextView(this);
  progressText.setTextColor(0xFFFFFFFF);
  progressText.setTextSize(14);
  progressText.setGravity(Gravity.CENTER);
  progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
  progress.setMax(100);
  cancelButton=new Button(this);
  cancelButton.setText("لغو دانلود");
  downloadPanel.addView(progressText,new LinearLayout.LayoutParams(-1,-2));
  LinearLayout.LayoutParams pp=new LinearLayout.LayoutParams(-1,18);pp.topMargin=10;pp.bottomMargin=8;
  downloadPanel.addView(progress,pp);
  downloadPanel.addView(cancelButton,new LinearLayout.LayoutParams(-1,-2));
  downloadPanel.setVisibility(View.GONE);
  cancelButton.setOnClickListener(v->{
   if("بستن".contentEquals(cancelButton.getText())){hideDownloadPanel();return;}
   if(active>=0){dm.remove(active);polling=false;progressText.setText("دانلود لغو شد.");cancelButton.setText("بستن");}
  });

  FrameLayout root=new FrameLayout(this);
  root.addView(web,new FrameLayout.LayoutParams(-1,-1));
  FrameLayout.LayoutParams overlay=new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM);
  overlay.setMargins(12,0,12,16);
  root.addView(downloadPanel,overlay);
  setContentView(root);

  web.setDownloadListener((url,ua,cd,mime,len)->{
   if(url==null||!url.startsWith(HOME+"api/apps?download_id=")){
    Toast.makeText(this,"فقط فایل‌های رسمی افغان مارکت قابل دریافت است.",Toast.LENGTH_LONG).show();return;
   }
   if(active>=0)dm.remove(active);
   DownloadManager.Request q=new DownloadManager.Request(Uri.parse(url));
   q.setMimeType("application/vnd.android.package-archive");
   String cookie=CookieManager.getInstance().getCookie(url);
   if(cookie!=null)q.addRequestHeader("Cookie",cookie);
   q.setTitle("دریافت برنامه از افغان مارکت");
   q.setDescription("پیشرفت دانلود در داخل افغان مارکت نمایش داده می‌شود");
   q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
   q.setDestinationInExternalFilesDir(this,Environment.DIRECTORY_DOWNLOADS,"afghan-market-app.apk");
   active=dm.enqueue(q);
   showDownloadPanel();
   polling=true;handler.post(progressPoll);
  });
  if(b==null)web.loadUrl(HOME);else web.restoreState(b);
 }
 @Override protected void onSaveInstanceState(Bundle b){super.onSaveInstanceState(b);web.saveState(b);}
 @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onDestroy(){polling=false;handler.removeCallbacks(progressPoll);try{unregisterReceiver(receiver);}catch(Exception ignored){}if(web!=null)web.destroy();super.onDestroy();}
}