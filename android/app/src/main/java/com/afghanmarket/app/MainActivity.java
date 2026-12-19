package com.afghanmarket.app;

import android.app.*;
import android.os.*;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;
import android.text.*;
import android.content.*;
import android.content.pm.*;
import android.app.DownloadManager;
import android.net.Uri;
import android.database.Cursor;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.*;

public class MainActivity extends Activity {
  final int bg=Color.rgb(5,16,29), panel=Color.rgb(12,29,46), panel2=Color.rgb(18,39,58), gold=Color.rgb(205,166,91), blue=Color.rgb(0,112,235), muted=Color.rgb(154,174,191), white=Color.WHITE;
  LinearLayout root,content,nav; EditText search; String tab="خانه", sub="";
  long pendingDownload=-1; DownloadManager dm; BroadcastReceiver downloadReceiver;
  SharedPreferences prefs;
  String[][] apps={
    {"وی‌ال‌سی (VLC)","پخش‌کننده ویدیو و موسیقی؛ نسخه رسمی F-Droid","ابزار","🎬","4.8","https://f-droid.org/repo/org.videolan.vlc_13070208.apk"},
    {"اورگانیک مپس (Organic Maps)","نقشه و مسیریابی آفلاین؛ نسخه رسمی F-Droid","سفر","🗺️","4.8","https://f-droid.org/repo/app.organicmaps_26120205.apk"},
    {"فنک مرورگر (Fennec)","مرورگر مبتنی بر فایرفاکس؛ نسخه ARM64 از F-Droid","ابزار","🌐","4.7","https://f-droid.org/repo/org.mozilla.fennec_fdroid_1620020.apk"},
    {"آریانا نیوز","خبرهای افغانستان و جهان","خبر","📰","4.8",""},
    {"کابل مپس","نقشه و مسیریابی افغانستان","ابزار","🗺️","4.6",""},
    {"لِرن دری","آموزش زبان دری","آموزشی","📚","4.9",""},
    {"مای‌افغان","خدمات و اطلاعات افغانستان","ابزار","🇦🇫","4.7",""},
    {"واتساپ","پیام‌رسانی و تماس","اجتماعی","💬","4.7",""},
    {"تلگرام","پیام‌رسانی سریع","اجتماعی","✈️","4.8",""},
    {"اینشات","ویرایش عکس و ویدیو","ابزار","🎬","4.6",""},
    {"کپ‌کات","ساخت ویدیو","ابزار","✂️","4.5",""},
    {"پابجی موبایل","بازی اکشن آنلاین","بازی","🎮","4.6",""},
    {"فری فایر","بازی بتل رویال","بازی","🔥","4.5",""}
  };
  public void onCreate(Bundle b){super.onCreate(b);prefs=getSharedPreferences("afghan_market",0);dm=(DownloadManager)getSystemService(DOWNLOAD_SERVICE);downloadReceiver=new BroadcastReceiver(){public void onReceive(Context ctx,Intent in){if(DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(in.getAction())&&in.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID,-1)==pendingDownload)finishDownload();}};registerReceiver(downloadReceiver,new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE));getWindow().setStatusBarColor(bg);getWindow().setNavigationBarColor(bg);showStore();}
  class LogoView extends View {
    final android.graphics.Paint p=new android.graphics.Paint(3);
    LogoView(){super(MainActivity.this);}
    @Override protected void onDraw(android.graphics.Canvas canvas){
      super.onDraw(canvas);float w=getWidth(),h=getHeight();p.setStyle(android.graphics.Paint.Style.STROKE);p.setStrokeWidth(3.2f);p.setStrokeJoin(android.graphics.Paint.Join.ROUND);p.setColor(gold);
      android.graphics.Path roof=new android.graphics.Path();roof.moveTo(w*.08f,h*.73f);roof.lineTo(w*.48f,h*.18f);roof.lineTo(w*.88f,h*.73f);roof.moveTo(w*.24f,h*.73f);roof.lineTo(w*.48f,h*.43f);roof.lineTo(w*.72f,h*.73f);canvas.drawPath(roof,p);
      p.setStyle(android.graphics.Paint.Style.FILL);p.setColor(0xff16864b);canvas.drawRect(w*.80f,h*.12f,w*.86f,h*.36f,p);p.setColor(0xfff5f5f5);canvas.drawRect(w*.86f,h*.12f,w*.92f,h*.36f,p);p.setColor(0xffb52b35);canvas.drawRect(w*.92f,h*.12f,w*.98f,h*.36f,p);
    }
  }
  GradientDrawable shape(int c,int r){GradientDrawable d=new GradientDrawable();d.setColor(c);d.setCornerRadius(r);return d;}
  TextView txt(String s,int z,int c,boolean bold){TextView t=new TextView(this);t.setText(s);t.setTextSize(z);t.setTextColor(c);if(bold)t.setTypeface(null,Typeface.BOLD);t.setGravity(Gravity.CENTER_VERTICAL);return t;}
  LinearLayout line(){LinearLayout l=new LinearLayout(this);l.setOrientation(0);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
  void heading(String s){TextView t=txt(s,18,white,true);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,48);p.topMargin=8;content.addView(t,p);}
  void showStore(){
    root=new LinearLayout(this);root.setOrientation(1);root.setBackgroundColor(bg);
    LinearLayout header=new LinearLayout(this);header.setOrientation(1);header.setPadding(16,6,16,10);header.setBackgroundColor(bg);
    LinearLayout top=line();LogoView logo=new LogoView();top.addView(logo,new LinearLayout.LayoutParams(58,48));TextView brand=txt("AFGHAN MARKET  🇦🇫",20,gold,true);top.addView(brand,new LinearLayout.LayoutParams(0,52,1));TextView bell=txt("♧",24,white,true);bell.setGravity(Gravity.CENTER);top.addView(bell,new LinearLayout.LayoutParams(42,52));bell.setOnClickListener(v->openPage("اعلان‌ها"));header.addView(top);
    search=new EditText(this);search.setSingleLine(true);search.setTextSize(14);search.setHint("⌕  جستجوی برنامه، بازی و بیشتر...");search.setHintTextColor(muted);search.setTextColor(white);search.setPadding(16,0,16,0);search.setBackground(shape(panel2,26));header.addView(search,new LinearLayout.LayoutParams(-1,46));
    search.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void onTextChanged(CharSequence s,int st,int before,int count){if(sub.isEmpty())render(s.toString());}public void afterTextChanged(Editable e){}});
    root.addView(header);ScrollView scroll=new ScrollView(this);content=new LinearLayout(this);content.setOrientation(1);content.setPadding(14,8,14,18);scroll.addView(content);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
    nav=line();nav.setBackgroundColor(panel);String[] labels={"خانه","بازی‌ها","برنامه‌ها","به‌روزرسانی","پروفایل"};String[] icons={"⌂","♧","▦","↻","♙"};
    for(int i=0;i<labels.length;i++){final String item=labels[i];LinearLayout cell=new LinearLayout(this);cell.setGravity(Gravity.CENTER);cell.setOrientation(1);TextView ic=txt(icons[i],21,item.equals(tab)?gold:muted,true);ic.setGravity(Gravity.CENTER);cell.addView(ic);TextView tx=txt(item,10,item.equals(tab)?gold:muted,true);tx.setGravity(Gravity.CENTER);cell.addView(tx);nav.addView(cell,new LinearLayout.LayoutParams(0,60,1));cell.setOnClickListener(v->{tab=item;sub="";search.setText("");render("");});}
    root.addView(nav);setContentView(root);render("");
  }
  void render(String q){
    content.removeAllViews();if(!sub.isEmpty()){page(sub);return;}
    if(q.length()==0&&tab.equals("خانه")){
      LinearLayout hero=new LinearLayout(this);hero.setOrientation(1);hero.setPadding(18,14,18,14);hero.setBackground(shape(panel2,20));
      TextView heroTag=txt("🇦🇫  AFGHAN MARKET",12,gold,true);hero.addView(heroTag);
      TextView heroTitle=txt("Discover Amazing Apps\nبرای فردایی روشن‌تر",21,white,true);LinearLayout.LayoutParams hp=new LinearLayout.LayoutParams(-1,0,1);hp.topMargin=8;hero.addView(heroTitle,hp);
      TextView heroSub=txt("برنامه‌ها و بازی‌های افغانستان و جهان",11,muted,false);hero.addView(heroSub);
      TextView explore=txt("کشف برنامه‌ها  →",12,bg,true);explore.setGravity(Gravity.CENTER);explore.setBackground(shape(gold,22));LinearLayout.LayoutParams ep=new LinearLayout.LayoutParams(150,38);ep.topMargin=12;hero.addView(explore,ep);
      content.addView(hero,new LinearLayout.LayoutParams(-1,154));
      TextView local=txt("✦  استعدادهای محلی     ◉  برنامه‌های جهانی     ◈  امن و قابل اعتماد",10,gold,true);content.addView(local);
      heading("دسته‌بندی‌ها");String[] cats={"آموزشی","سلامت","مالی","سفر","اجتماعی","سرگرمی","ابزار","خرید","بازی","کتاب"};String[] em={"📚","♥","◈","✈","☷","♫","⚙","🛍","🎮","▤"};
      for(int row=0;row<2;row++){LinearLayout r=line();for(int j=0;j<5;j++){final int ix=row*5+j;TextView chip=txt(em[ix]+"\n"+cats[ix],11,white,true);chip.setGravity(Gravity.CENTER);chip.setBackground(shape(panel,13));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,62,1);p.setMargins(3,3,3,3);r.addView(chip,p);chip.setOnClickListener(v->{search.setText(cats[ix]);});}content.addView(r);}
      heading("⭐ برنامه‌های ویژه");
    }else if(q.length()>0)heading("نتایج جستجو");else if(tab.equals("پروفایل")){profile();return;}else if(tab.equals("به‌روزرسانی")){heading("به‌روزرسانی‌ها");content.addView(txt("برای دریافت نسخه‌های تازه، اطلاعات نسخه‌ها باید از پنل فروشگاه وصل شود.",13,muted,false));return;}else heading(tab);
    int n=0;for(String[] a:apps){boolean match=q.isEmpty()||a[2].contains(q)||a[0].contains(q)||a[1].contains(q);boolean tm=tab.equals("خانه")||tab.equals("برنامه‌ها")&&!a[2].equals("بازی")||tab.equals("بازی‌ها")&&a[2].equals("بازی")||!q.isEmpty();if(!match||!tm)continue;n++;appRow(a);}if(n==0)content.addView(txt("موردی پیدا نشد.",14,muted,false));
  }
  void appRow(String[] a){
    LinearLayout card=line();card.setPadding(9,8,9,8);card.setBackground(shape(panel,15));LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,80);cp.setMargins(0,4,0,4);content.addView(card,cp);
    TextView icon=txt(a[3],27,white,true);icon.setGravity(Gravity.CENTER);icon.setBackground(shape(panel2,13));card.addView(icon,new LinearLayout.LayoutParams(56,56));
    LinearLayout info=new LinearLayout(this);info.setOrientation(1);info.setPadding(10,0,5,0);card.addView(info,new LinearLayout.LayoutParams(0,-2,1));info.addView(txt(a[0],14,white,true));info.addView(txt(a[1],10,muted,false));info.addView(txt("★ "+a[4]+"  •  "+a[2],10,gold,false));
    LinearLayout actions=new LinearLayout(this);actions.setOrientation(1);actions.setGravity(Gravity.CENTER);card.addView(actions);TextView install=txt("نصب",11,white,true);install.setGravity(Gravity.CENTER);install.setPadding(12,7,12,7);install.setBackground(shape(blue,18));actions.addView(install);TextView more=txt("جزئیات",9,gold,true);more.setGravity(Gravity.CENTER);actions.addView(more);install.setOnClickListener(v->installApp(a));more.setOnClickListener(v->details(a));card.setOnClickListener(v->details(a));
  }
  void details(String[] a){
    LinearLayout box=new LinearLayout(this);box.setOrientation(1);box.setPadding(4,4,4,4);TextView icon=txt(a[3],42,white,true);icon.setGravity(Gravity.CENTER);box.addView(icon,new LinearLayout.LayoutParams(-1,72));
    box.addView(txt("نام برنامه: "+a[0],14,white,true));box.addView(txt("توضیحات: "+a[1],12,muted,false));box.addView(txt("دسته‌بندی: "+a[2]+"    امتیاز: ★ "+a[4],12,gold,false));box.addView(txt("نسخه: در انتظار اطلاعات ناشر",11,muted,false));box.addView(txt("حجم فایل: پس از بارگذاری APK مشخص می‌شود",11,muted,false));
    new AlertDialog.Builder(this).setTitle("مشخصات برنامه").setView(box).setPositiveButton("نصب", (d,w)->installApp(a)).setNegativeButton("بستن",null).show();
  }
  void addMenu(String title,String desc,String target){LinearLayout item=line();item.setPadding(12,4,12,4);item.setBackground(shape(panel,13));LinearLayout info=new LinearLayout(this);info.setOrientation(1);info.addView(txt(title,14,white,true));info.addView(txt(desc,10,muted,false));item.addView(info,new LinearLayout.LayoutParams(0,50,1));item.addView(txt("›",24,gold,true));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,60);p.setMargins(0,4,0,4);content.addView(item,p);item.setOnClickListener(v->openPage(target));}
  void profile(){TextView title=txt("حساب کاربری",20,white,true);title.setGravity(Gravity.CENTER);content.addView(title,new LinearLayout.LayoutParams(-1,48));TextView avatar=txt("👤",40,white,true);avatar.setGravity(Gravity.CENTER);content.addView(avatar,new LinearLayout.LayoutParams(-1,54));TextView name=txt("مهمان افغان مارکت\nبرای استفاده از امکانات حساب وارد شو",12,muted,false);name.setGravity(Gravity.CENTER);content.addView(name,new LinearLayout.LayoutParams(-1,52));addMenu("برنامه‌ها و بازی‌های نصب‌شده","فهرست برنامه‌های موجود در گوشی","برنامه‌های نصب‌شده");addMenu("دانلودها","فایل‌ها و وضعیت دانلود","دانلودها");addMenu("اعلان‌ها","خبرها و اطلاعیه‌های فروشگاه","اعلان‌ها");addMenu("روش‌های پرداخت","مدیریت روش‌های پرداخت","روش‌های پرداخت");addMenu("کیف پول افغان مارکت","موجودی و تراکنش‌ها","کیف پول");addMenu("مرکز توسعه‌دهندگان","ثبت و نشر برنامه جدید","مرکز توسعه‌دهندگان");addMenu("تنظیمات پیشرفته","زبان، ظاهر، امنیت و دانلود","تنظیمات");addMenu("راهنما و پشتیبانی","پرسش‌های متداول","راهنما");}
  void openPage(String s){sub=s;render("");}
  void backPage(){sub="";render(search.getText().toString());}
  void page(String s){
    TextView back=txt("‹  برگشت",14,gold,true);content.addView(back,new LinearLayout.LayoutParams(-1,40));back.setOnClickListener(v->backPage());heading(s);
    if(s.equals("تنظیمات")){
      settingToggle("اعلان‌های برنامه","notifications",true);settingToggle("دانلود فقط با Wi-Fi","wifi",false);settingToggle("حالت تیره","dark",true);settingToggle("نمایش اعلان دانلود","download_notice",true);
      settingChoice("زبان برنامه","فارسی / دری");settingChoice("محل ذخیره دانلود","حافظه دستگاه");settingChoice("پاک‌سازی حافظه موقت","مدیریت حافظه");settingChoice("حریم خصوصی و امنیت","تنظیمات امنیتی");
    }else if(s.equals("برنامه‌های نصب‌شده")){installedApps();}
    else if(s.equals("دانلودها")){content.addView(txt("هنوز دانلودی ثبت نشده است.",13,muted,false));content.addView(txt("مدیر دانلود پس از اتصال فایل‌های APK، پیشرفت و تاریخچه را نمایش می‌دهد.",12,white,false));}
    else if(s.equals("اعلان‌ها")){content.addView(txt("اعلان تازه‌ای وجود ندارد.",13,muted,false));}
    else if(s.equals("روش‌های پرداخت")){settingChoice("روش پرداخت","پس از اتصال درگاه بانکی فعال می‌شود");settingChoice("اطلاعات بانکی","هنوز ثبت نشده");}
    else if(s.equals("کیف پول")){TextView balance=txt("AFGHAN WALLET\nموجودی: AFN 0",21,white,true);balance.setPadding(18,20,18,20);balance.setBackground(shape(panel2,16));content.addView(balance);content.addView(txt("تاریخچه تراکنش‌ها هنوز خالی است.",12,muted,false));}
    else if(s.equals("مرکز توسعه‌دهندگان")){heading("انتشار برنامه جدید");settingChoice("۱. اطلاعات برنامه","نام، توضیحات و دسته‌بندی");settingChoice("۲. بارگذاری فایل","فایل APK و نسخه");settingChoice("۳. تصاویر و رسانه","تصویر برنامه و اسکرین‌شات");settingChoice("۴. بررسی و ارسال","ارسال برای تأیید مدیر");}
    else content.addView(txt("این بخش پس از اتصال به خدمات آنلاین فعال می‌شود.",13,muted,false));
  }
  void settingChoice(String title,String value){LinearLayout r=line();r.setPadding(12,5,12,5);r.setBackground(shape(panel,13));r.addView(txt(title,13,white,true),new LinearLayout.LayoutParams(0,50,1));r.addView(txt(value+"  ›",10,muted,false));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,56);p.setMargins(0,4,0,4);content.addView(r,p);r.setOnClickListener(v->new AlertDialog.Builder(this).setTitle(title).setMessage("این گزینه با اتصال به حساب و سرور قابل تنظیم خواهد بود.").setPositiveButton("باشه",null).show());}
  void settingToggle(String title,String key,boolean def){Switch sw=new Switch(this);sw.setText(title);sw.setTextColor(white);sw.setTextSize(13);sw.setPadding(12,4,12,4);sw.setChecked(prefs.getBoolean(key,def));sw.setBackground(shape(panel,13));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,54);p.setMargins(0,4,0,4);content.addView(sw,p);sw.setOnCheckedChangeListener((b,on)->prefs.edit().putBoolean(key,on).apply());}
  void installedApps(){try{PackageManager pm=getPackageManager();List<ApplicationInfo> list=pm.getInstalledApplications(0);int count=0;for(ApplicationInfo ai:list){if((ai.flags&ApplicationInfo.FLAG_SYSTEM)!=0)continue;String label=pm.getApplicationLabel(ai).toString();LinearLayout r=line();r.setPadding(10,5,10,5);r.setBackground(shape(panel,12));TextView ico=txt("📱",22,white,true);r.addView(ico,new LinearLayout.LayoutParams(42,46));r.addView(txt(label,13,white,true),new LinearLayout.LayoutParams(0,46,1));TextView open=txt("بازکردن",10,gold,true);r.addView(open);open.setOnClickListener(v->{Intent launch=pm.getLaunchIntentForPackage(ai.packageName);if(launch!=null)startActivity(launch);else Toast.makeText(this,"این برنامه قابل اجرا نیست",Toast.LENGTH_SHORT).show();});LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,52);p.setMargins(0,3,0,3);content.addView(r,p);count++;if(count>=80)break;}if(count==0)content.addView(txt("برنامه کاربری نصب‌شده‌ای پیدا نشد.",12,muted,false));}catch(Exception e){content.addView(txt("فهرست برنامه‌ها در دسترس نیست.",12,muted,false));}}

  void installApp(String[] a){
    String url=a.length>5?a[5]:"";
    if(url==null||url.trim().isEmpty()){new AlertDialog.Builder(this).setTitle("فایل نصب موجود نیست").setMessage("برای نصب واقعی، مدیر باید فایل APK این برنامه را در سرور افغان مارکت بارگذاری کند. پس از ثبت لینک APK، دکمه نصب دانلود و نصب را آغاز می‌کند.").setPositiveButton("باشه",null).show();return;}
    if(android.os.Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){
      new AlertDialog.Builder(this).setTitle("اجازه نصب برنامه").setMessage("اجازه نصب برنامه‌های دریافت‌شده از افغان مارکت را فعال کن.").setPositiveButton("تنظیمات",(d,w)->startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())))).setNegativeButton("لغو",null).show();return;
    }
    try{DownloadManager.Request req=new DownloadManager.Request(Uri.parse(url));req.setTitle("دانلود "+a[0]);req.setDescription("افغان مارکت");req.setMimeType("application/vnd.android.package-archive");req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);req.setAllowedOverMetered(!prefs.getBoolean("wifi",false));req.setAllowedOverRoaming(false);pendingDownload=dm.enqueue(req);Toast.makeText(this,"دانلود فایل نصب آغاز شد",Toast.LENGTH_LONG).show();}catch(Exception e){Toast.makeText(this,"لینک دانلود معتبر نیست",Toast.LENGTH_LONG).show();}
  }
  void finishDownload(){
    DownloadManager.Query q=new DownloadManager.Query().setFilterById(pendingDownload);Cursor cur=dm.query(q);if(cur==null)return;
    try{if(cur.moveToFirst()){int status=cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));if(status!=DownloadManager.STATUS_SUCCESSFUL){Toast.makeText(this,"دانلود ناموفق بود؛ دوباره تلاش کن",Toast.LENGTH_LONG).show();return;}Uri uri=dm.getUriForDownloadedFile(pendingDownload);if(uri!=null)installApk(uri);}}finally{cur.close();}
  }
  void installApk(Uri uri){
    try{PackageInstaller installer=getPackageManager().getPackageInstaller();PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);int id=installer.createSession(params);PackageInstaller.Session session=installer.openSession(id);
      try(InputStream in=getContentResolver().openInputStream(uri);OutputStream out=session.openWrite("base.apk",0,-1)){byte[] buf=new byte[65536];int n;while((n=in.read(buf))>0)out.write(buf,0,n);session.fsync(out);}
      Intent callback=new Intent(this,InstallStatusReceiver.class);callback.setAction("com.afghanmarket.app.INSTALL_STATUS");PendingIntent pi=PendingIntent.getBroadcast(this,id,callback,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_MUTABLE);session.commit(pi.getIntentSender());session.close();
      Toast.makeText(this,"درخواست نصب به اندروید فرستاده شد",Toast.LENGTH_LONG).show();
    }catch(Exception e){Toast.makeText(this,"نصب انجام نشد: "+e.getMessage(),Toast.LENGTH_LONG).show();}
  }
  @Override protected void onDestroy(){if(downloadReceiver!=null)try{unregisterReceiver(downloadReceiver);}catch(Exception ignored){}super.onDestroy();}

  @Override public void onBackPressed(){if(!sub.isEmpty())backPage();else super.onBackPressed();}
}