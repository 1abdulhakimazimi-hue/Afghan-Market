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
import android.net.Uri;

public class MainActivity extends Activity {
  final int bg=Color.rgb(5,16,29), panel=Color.rgb(12,29,46), panel2=Color.rgb(18,39,58), gold=Color.rgb(205,166,91), blue=Color.rgb(0,112,235), muted=Color.rgb(154,174,191), white=Color.WHITE;
  LinearLayout root,content,nav; EditText search; String tab="خانه", sub="";
  String[][] apps={{"آریانا نیوز","خبرهای افغانستان و جهان","خبر","📰","4.8"},{"کابل مپس","نقشه و مسیریابی افغانستان","ابزار","🗺️","4.6"},{"لِرن دری","آموزش زبان دری","آموزشی","📚","4.9"},{"مای‌افغان","خدمات و اطلاعات افغانستان","ابزار","🇦🇫","4.7"},{"واتساپ","پیام‌رسانی و تماس","اجتماعی","💬","4.7"},{"تلگرام","پیام‌رسانی سریع","اجتماعی","✈️","4.8"},{"اینشات","ویرایش عکس و ویدیو","ابزار","🎬","4.6"},{"کپ‌کات","ساخت ویدیو","ابزار","✂️","4.5"},{"پابجی موبایل","بازی اکشن آنلاین","بازی","🎮","4.6"},{"فری فایر","بازی بتل رویال","بازی","🔥","4.5"},{"دستورهای افغانی","آشپزی و غذاهای محلی","آموزشی","🍲","4.8"},{"نماز و اوقات","اوقات نماز و قبله","ابزار","🕌","4.8"}};
  public void onCreate(Bundle b){super.onCreate(b);getWindow().setStatusBarColor(bg);getWindow().setNavigationBarColor(bg);showStore();}
  GradientDrawable shape(int c,int r){GradientDrawable d=new GradientDrawable();d.setColor(c);d.setCornerRadius(r);return d;}
  TextView txt(String s,int z,int c,boolean b){TextView t=new TextView(this);t.setText(s);t.setTextSize(z);t.setTextColor(c);if(b)t.setTypeface(null,Typeface.BOLD);t.setGravity(Gravity.CENTER_VERTICAL);return t;}
  LinearLayout line(){LinearLayout l=new LinearLayout(this);l.setOrientation(0);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
  void heading(String s){TextView t=txt(s,18,white,true);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,48);p.topMargin=8;content.addView(t,p);}
  void showStore(){
    root=new LinearLayout(this);root.setOrientation(1);root.setBackgroundColor(bg);
    LinearLayout header=new LinearLayout(this);header.setOrientation(1);header.setPadding(18,8,18,12);header.setBackgroundColor(bg);
    LinearLayout top=line();top.addView(txt("⌂  AFGHAN MARKET 🇦🇫",20,gold,true),new LinearLayout.LayoutParams(0,54,1));TextView bell=txt("♧",24,white,true);bell.setGravity(Gravity.CENTER);top.addView(bell,new LinearLayout.LayoutParams(42,54));bell.setOnClickListener(v->openPage("اعلان‌ها"));header.addView(top);
    search=new EditText(this);search.setSingleLine(true);search.setTextSize(14);search.setHint("⌕  جستجوی برنامه، بازی و بیشتر...");search.setHintTextColor(muted);search.setTextColor(white);search.setPadding(16,0,16,0);search.setBackground(shape(panel2,28));header.addView(search,new LinearLayout.LayoutParams(-1,46));search.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void onTextChanged(CharSequence s,int st,int b,int c){render(s.toString());}public void afterTextChanged(Editable e){}});
    root.addView(header);ScrollView scroll=new ScrollView(this);content=new LinearLayout(this);content.setOrientation(1);content.setPadding(16,8,16,20);scroll.addView(content);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
    nav=line();nav.setBackgroundColor(panel);String[] labels={"خانه","بازی‌ها","برنامه‌ها","به‌روزرسانی","پروفایل"};String[] icons={"⌂","♧","▦","↻","♙"};for(int i=0;i<labels.length;i++){final String item=labels[i];LinearLayout cell=new LinearLayout(this);cell.setGravity(Gravity.CENTER);cell.setOrientation(1);TextView ic=txt(icons[i],21,item.equals(tab)?gold:muted,true);ic.setGravity(Gravity.CENTER);cell.addView(ic);TextView tx=txt(item,10,item.equals(tab)?gold:muted,true);tx.setGravity(Gravity.CENTER);cell.addView(tx);nav.addView(cell,new LinearLayout.LayoutParams(0,62,1));cell.setOnClickListener(v->{tab=item;sub="";render(search.getText().toString());});}root.addView(nav);setContentView(root);render("");
  }
  void render(String q){
    content.removeAllViews();
    if(!sub.isEmpty()){page(sub);return;}
    if(q.length()==0&&tab.equals("خانه")){
      TextView hero=txt("DISCOVER  •  DOWNLOAD  •  BUILD\nیک فردای روشن‌تر برای افغانستان",19,white,true);hero.setPadding(18,16,18,16);hero.setBackground(shape(panel2,18));content.addView(hero,new LinearLayout.LayoutParams(-1,118));content.addView(txt("🇦🇫  برنامه‌های محلی، فرصت‌های جهانی",13,gold,true));heading("دسته‌بندی‌ها");
      LinearLayout[] rows={line(),line()};String[] cats={"آموزشی","سلامت","مالی","سفر","اجتماعی","سرگرمی","ابزار","خرید","بازی","کتاب"};String[] em={"📚","♥","◈","✈","☷","♫","⚙","🛍","🎮","▤"};
      for(int i=0;i<cats.length;i++){final String c=cats[i];TextView chip=txt(em[i]+"\n"+c,12,white,true);chip.setGravity(Gravity.CENTER);chip.setBackground(shape(panel,14));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,66,1);p.setMargins(3,3,3,3);rows[i/5].addView(chip,p);chip.setOnClickListener(v->render(c));if(i%5==4)content.addView(rows[i/5]);}heading("⭐ برنامه‌های ویژه");
    }else if(q.length()>0)heading("نتایج جستجو");else if(tab.equals("پروفایل")){profile();return;}else if(tab.equals("به‌روزرسانی")){heading("به‌روزرسانی‌ها");content.addView(txt("نسخه‌های تازه پس از اتصال به پنل فروشگاه نمایش داده می‌شوند.",13,muted,false));return;}else heading(tab);
    int n=0;for(String[] a:apps){boolean match=q.isEmpty()||a[2].contains(q)||a[0].contains(q)||a[1].contains(q);boolean tm=tab.equals("خانه")||tab.equals("برنامه‌ها")&&!a[2].equals("بازی")||tab.equals("بازی‌ها")&&a[2].equals("بازی")||!q.isEmpty();if(!match||!tm)continue;n++;LinearLayout card=line();card.setPadding(10,9,10,9);card.setBackground(shape(panel,16));LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,78);cp.setMargins(0,5,0,5);content.addView(card,cp);TextView icon=txt(a[3],27,white,true);icon.setGravity(Gravity.CENTER);icon.setBackground(shape(panel2,14));card.addView(icon,new LinearLayout.LayoutParams(56,56));LinearLayout info=new LinearLayout(this);info.setOrientation(1);info.setPadding(12,0,8,0);card.addView(info,new LinearLayout.LayoutParams(0,-2,1));info.addView(txt(a[0],15,white,true));info.addView(txt(a[1],11,muted,false));info.addView(txt("★ "+a[4]+"  •  "+a[2],10,gold,false));TextView action=txt("دیدن",11,white,true);action.setGravity(Gravity.CENTER);action.setPadding(12,8,12,8);action.setBackground(shape(blue,18));card.addView(action);card.setOnClickListener(v->details(a));}if(n==0)content.addView(txt("موردی پیدا نشد.",14,muted,false));
  }
  void addMenu(String label,String desc,String target){LinearLayout item=line();item.setPadding(13,5,13,5);item.setBackground(shape(panel,14));LinearLayout info=new LinearLayout(this);info.setOrientation(1);info.addView(txt(label,14,white,true));info.addView(txt(desc,10,muted,false));item.addView(info,new LinearLayout.LayoutParams(0,52,1));item.addView(txt("›",24,gold,true));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,62);p.setMargins(0,4,0,4);content.addView(item,p);item.setOnClickListener(v->openPage(target));}
  void profile(){TextView title=txt("حساب کاربری",20,white,true);title.setGravity(Gravity.CENTER);content.addView(title,new LinearLayout.LayoutParams(-1,55));TextView avatar=txt("👤",42,white,true);avatar.setGravity(Gravity.CENTER);content.addView(avatar,new LinearLayout.LayoutParams(-1,58));TextView name=txt("مهمان افغان مارکت\nبرای استفاده از امکانات حساب وارد شو",13,muted,false);name.setGravity(Gravity.CENTER);content.addView(name,new LinearLayout.LayoutParams(-1,55));addMenu("برنامه‌ها و بازی‌های من","مدیریت برنامه‌های منتشرشده","برنامه‌های من");addMenu("دانلودها","فایل‌های دریافت‌شده و وضعیت دانلود","دانلودها");addMenu("اعلان‌ها","خبرها و اطلاعیه‌های فروشگاه","اعلان‌ها");addMenu("روش‌های پرداخت","مدیریت روش‌های پرداخت","روش‌های پرداخت");addMenu("کیف پول افغان مارکت","موجودی و تراکنش‌ها","کیف پول");addMenu("مرکز توسعه‌دهندگان","ارسال و نشر برنامه جدید","مرکز توسعه‌دهندگان");addMenu("تنظیمات","زبان، ظاهر و اعلان‌ها","تنظیمات");addMenu("راهنما و پشتیبانی","پرسش‌های متداول و تماس","راهنما");}
  void openPage(String s){sub=s;render("");}
  void backPage(){sub="";render("");}
  void page(String s){
    TextView back=txt("‹   برگشت",14,gold,true);content.addView(back,new LinearLayout.LayoutParams(-1,42));back.setOnClickListener(v->backPage());heading(s);
    if(s.equals("تنظیمات")){settingRow("زبان برنامه","فارسی / دری");settingRow("حالت نمایش","تیره");settingRow("اعلان‌ها","فعال");settingRow("دانلود فقط با Wi‑Fi","غیرفعال");settingRow("پاک‌سازی حافظه موقت","مدیریت حافظه");settingRow("حریم خصوصی و امنیت","رمز عبور و دسترسی");}
    else if(s.equals("دانلودها")){content.addView(txt("هنوز دانلودی ثبت نشده است.",13,muted,false));content.addView(txt("مدیر دانلود\nدر این بخش وضعیت، پیشرفت و فایل‌های دانلودشده نمایش داده می‌شود.",13,white,false));}
    else if(s.equals("اعلان‌ها")){content.addView(txt("اعلان تازه‌ای وجود ندارد.",13,muted,false));}
    else if(s.equals("روش‌های پرداخت")){settingRow("روش پرداخت","پس از اتصال درگاه بانکی فعال می‌شود");settingRow("اطلاعات بانکی","هنوز ثبت نشده");}
    else if(s.equals("کیف پول")){TextView balance=txt("موجودی کیف پول\nAFN 0",22,white,true);balance.setPadding(18,18,18,18);balance.setBackground(shape(panel2,16));content.addView(balance);content.addView(txt("تاریخچه تراکنش‌ها هنوز خالی است.",13,muted,false));}
    else if(s.equals("مرکز توسعه‌دهندگان")){content.addView(txt("انتشار برنامه جدید",18,white,true));settingRow("۱. اطلاعات برنامه","نام، توضیحات و دسته‌بندی");settingRow("۲. بارگذاری فایل","فایل APK و نسخه");settingRow("۳. تصاویر و رسانه","تصویر برنامه و اسکرین‌شات");settingRow("۴. بررسی و ارسال","ارسال برای تأیید مدیر");TextView publish=txt("شروع ثبت برنامه",14,white,true);publish.setGravity(Gravity.CENTER);publish.setBackground(shape(blue,22));content.addView(publish,new LinearLayout.LayoutParams(-1,52));publish.setOnClickListener(v->new AlertDialog.Builder(this).setMessage("فرم ثبت برنامه پس از اتصال به پنل آنلاین فعال می‌شود.").setPositiveButton("باشه",null).show());}
    else if(s.equals("برنامه‌های من")){content.addView(txt("برای دیدن و مدیریت برنامه‌های خود وارد حساب توسعه‌دهنده شو.",13,muted,false));}
    else {content.addView(txt("این بخش پس از اتصال به خدمات آنلاین فعال می‌شود.",13,muted,false));}
  }
  void settingRow(String title,String value){LinearLayout r=line();r.setPadding(12,5,12,5);r.setBackground(shape(panel,13));r.addView(txt(title,13,white,true),new LinearLayout.LayoutParams(0,52,1));r.addView(txt(value+"   ›",11,muted,false));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,58);p.setMargins(0,4,0,4);content.addView(r,p);r.setOnClickListener(v->new AlertDialog.Builder(this).setTitle(title).setMessage("این گزینه در نسخه متصل به حساب کاربری قابل تنظیم خواهد بود.").setPositiveButton("باشه",null).show());}
  void details(String[] a){new AlertDialog.Builder(this).setTitle(a[3]+"  "+a[0]).setMessage(a[1]+"\nدسته‌بندی: "+a[2]+"\nامتیاز: "+a[4]+"\n\nجزئیات نسخه و فایل نصب پس از اتصال به پنل مدیریت نمایش داده می‌شود.").setPositiveButton("فروشگاه آنلاین",(d,w)->startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://afghan-market-csxhpbsai-azimi3.vercel.app/")))).setNegativeButton("بستن",null).show();}
  @Override public void onBackPressed(){if(!sub.isEmpty()){backPage();}else super.onBackPressed();}
}