package app.afghanmarket;
import android.app.*;import android.content.*;import android.database.Cursor;import android.net.Uri;import android.os.*;import android.webkit.*;import android.widget.Toast;import androidx.core.content.FileProvider;import java.io.File;
public class MainActivity extends Activity {
 private static final String HOME="https://afghan-market-qwap.vercel.app/";
 private WebView web; private DownloadManager dm; private long active=-1;
 private final BroadcastReceiver receiver=new BroadcastReceiver(){@Override public void onReceive(Context c,Intent i){
  if(i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID,-1)!=active)return;
  try(Cursor cur=dm.query(new DownloadManager.Query().setFilterById(active))){
   if(cur==null||!cur.moveToFirst()||cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))!=DownloadManager.STATUS_SUCCESSFUL){Toast.makeText(MainActivity.this,"دانلود ناموفق بود؛ دوباره تلاش کنید.",Toast.LENGTH_LONG).show();return;}
   Uri local=Uri.parse(cur.getString(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI)));
   File file=new File(local.getPath());Uri content=FileProvider.getUriForFile(MainActivity.this,getPackageName()+".files",file);
   Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(content,"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_ACTIVITY_NEW_TASK);
   try{startActivity(install);}catch(Exception e){Toast.makeText(MainActivity.this,"فایل دریافت شد؛ آن را از اعلان دانلود باز کنید.",Toast.LENGTH_LONG).show();}
  }
 }};
 @Override public void onCreate(Bundle b){super.onCreate(b);dm=(DownloadManager)getSystemService(DOWNLOAD_SERVICE);
  IntentFilter f=new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);if(Build.VERSION.SDK_INT>=33)registerReceiver(receiver,f,Context.RECEIVER_NOT_EXPORTED);else registerReceiver(receiver,f);
  web=new WebView(this);web.getSettings().setJavaScriptEnabled(true);web.getSettings().setDomStorageEnabled(true);web.getSettings().setAllowFileAccess(false);web.setWebViewClient(new WebViewClient());web.setWebChromeClient(new WebChromeClient());
  web.setDownloadListener((url,ua,cd,mime,len)->{if(url==null||!url.startsWith(HOME+"api/apps?download_id=")){Toast.makeText(this,"فقط فایل‌های رسمی افغان مارکت قابل دریافت است.",Toast.LENGTH_LONG).show();return;}
   DownloadManager.Request q=new DownloadManager.Request(Uri.parse(url));q.setMimeType("application/vnd.android.package-archive");String cookie=CookieManager.getInstance().getCookie(url);if(cookie!=null)q.addRequestHeader("Cookie",cookie);q.setTitle("دریافت برنامه از افغان مارکت");q.setDescription("فایل نصب در حال دریافت است");q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);q.setDestinationInExternalFilesDir(this,Environment.DIRECTORY_DOWNLOADS,"afghan-market-app.apk");active=dm.enqueue(q);Toast.makeText(this,"دانلود در خود افغان مارکت آغاز شد.",Toast.LENGTH_SHORT).show();
  });setContentView(web);if(b==null)web.loadUrl(HOME);else web.restoreState(b);
 }
 @Override protected void onSaveInstanceState(Bundle b){super.onSaveInstanceState(b);web.saveState(b);}
 @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onDestroy(){try{unregisterReceiver(receiver);}catch(Exception ignored){}if(web!=null)web.destroy();super.onDestroy();}
}
