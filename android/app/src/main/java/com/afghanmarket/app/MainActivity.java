package com.afghanmarket.app;

import android.app.*;
import android.os.*;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.view.inputmethod.*;
import android.widget.*;
import android.text.*;
import android.content.*;
import android.net.Uri;

public class MainActivity extends Activity {
  final int green=Color.rgb(0,150,105), dark=Color.rgb(18,30,27), pale=Color.rgb(241,248,245);
  LinearLayout root, content, nav;
  EditText search;
  String tab="خانه";
  String[][] apps={
    {"واتساپ","پیام‌رسانی و تماس","شبکه اجتماعی","💬"},
    {"تلگرام","پیام‌رسانی سریع","شبکه اجتماعی","✈️"},
    {"اینشات","ویرایش عکس و ویدیو","ابزار","🎬"},
    {"کپ‌کات","ساخت ویدیو","ابزار","✂️"},
    {"پابجی موبایل","بازی اکشن آنلاین","بازی","🎮"},
    {"فری فایر","بازی بتل رویال","بازی","🔥"},
    {"اسپاتیفای","موسیقی و پادکست","سرگرمی","🎵"},
    {"گوگل مپس","نقشه و مسیریابی","ابزار","🗺️"}
  };
  public void onCreate(Bundle b){super.onCreate(b);getWindow().setStatusBarColor(dark);getWindow().setNavigationBarColor(dark);showStore();}
  GradientDrawable bg(int color,int radius){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(radius);return d;}
  TextView text(String s,int size,int color,boolean bold){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);if(bold)t.setTypeface(null,Typeface.BOLD);t.setGravity(Gravity.CENTER_VERTICAL);return t;}
  LinearLayout row(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.HORIZONTAL);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
  void showStore(){
    root=new LinearLayout(this);root.setOrientation(1);root.setBackgroundColor(Color.WHITE);
    LinearLayout header=new LinearLayout(this);header.setPadding(18,12,18,8);header.setOrientation(1);header.setBackgroundColor(dark);
    LinearLayout top=row();TextView logo=text("🇦🇫 افغان مارکت",23,Color.WHITE,true);top.addView(logo,new LinearLayout.LayoutParams(0,58,1));TextView profile=text("◉",25,Color.WHITE,true);profile.setGravity(Gravity.CENTER);top.addView(profile,new LinearLayout.LayoutParams(42,58));header.addView(top);
    search=new EditText(this);search.setSingleLine(true);search.setTextSize(15);search.setHint("جستجوی برنامه و بازی...");search.setHintTextColor(Color.GRAY);search.setPadding(16,0,16,0);search.setBackground(bg(Color.WHITE,24));search.setCompoundDrawablePadding(8);header.addView(search,new LinearLayout.LayoutParams(-1,48));
    search.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void onTextChanged(CharSequence s,int st,int before,int count){render(s.toString());}public void afterTextChanged(Editable e){}});
    root.addView(header);
    ScrollView scroll=new ScrollView(this);content=new LinearLayout(this);content.setOrientation(1);content.setPadding(16,12,16,18);scroll.addView(content);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
    nav=row();nav.setBackgroundColor(Color.WHITE);nav.setElevation(12);String[] items={"خانه","برنامه‌ها","بازی‌ها","جستجو","حساب"};for(String item:items){TextView v=text(item,12,dark,true);v.setGravity(Gravity.CENTER);nav.addView(v,new LinearLayout.LayoutParams(0,58,1));v.setOnClickListener(w->{tab=item;if(item.equals("جستجو"))search.requestFocus();else render("");});}root.addView(nav);setContentView(root);render("");
  }
  void render(String q){
    content.removeAllViews();
    if(q.length()==0){
      TextView hero=text("دنیای برنامه‌ها و بازی‌ها، در یک‌جا",20,dark,true);content.addView(hero,new LinearLayout.LayoutParams(-1,54));
      TextView banner=text("🇦🇫  افغان مارکت\nبرنامه‌های محبوب را کشف کن و دانلود کن",17,Color.WHITE,true);banner.setPadding(18,12,18,12);banner.setBackground(bg(green,18));content.addView(banner,new LinearLayout.LayoutParams(-1,112));
      TextView cats=text("دسته‌بندی‌ها",18,dark,true);cats.setPadding(0,18,0,8);content.addView(cats);
      LinearLayout chips=row();for(String c:new String[]{"همه","شبکه اجتماعی","ابزار","بازی","سرگرمی"}){TextView v=text(c,12,green,true);v.setPadding(12,10,12,10);v.setBackground(bg(pale,18));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-2,-2);p.setMargins(0,0,7,0);chips.addView(v,p);v.setOnClickListener(w->render(c.equals("همه")?"":c));}content.addView(chips);
      TextView featured=text("⭐ برنامه‌های پیشنهادی",18,dark,true);featured.setPadding(0,18,0,6);content.addView(featured);
    } else {TextView h=text("نتایج و برنامه‌ها",19,dark,true);content.addView(h);}
    int count=0;for(String[] a:apps){boolean match=(q.isEmpty()||a[0].contains(q)||a[1].contains(q)||a[2].contains(q))&&(tab.equals("خانه")||tab.equals("حساب")||tab.equals("جستجو")||tab.equals("برنامه‌ها")&&!a[2].equals("بازی")||tab.equals("بازی‌ها")&&a[2].equals("بازی"));if(!match)continue;count++;
      LinearLayout card=row();card.setPadding(10,9,10,9);card.setBackground(bg(Color.WHITE,14));LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(-1,76);cp.setMargins(0,5,0,5);content.addView(card,cp);
      TextView icon=text(a[3],28,dark,true);icon.setGravity(Gravity.CENTER);icon.setBackground(bg(pale,14));card.addView(icon,new LinearLayout.LayoutParams(54,54));
      LinearLayout info=new LinearLayout(this);info.setOrientation(1);info.setPadding(12,0,8,0);card.addView(info,new LinearLayout.LayoutParams(0,-2,1));info.addView(text(a[0],15,dark,true));info.addView(text(a[1]+"  •  "+a[2],11,Color.GRAY,false));
      TextView button=text("مشاهده",12,green,true);button.setGravity(Gravity.CENTER);button.setPadding(10,7,10,7);button.setBackground(bg(pale,16));card.addView(button);card.setOnClickListener(v->details(a));
    }
    if(count==0)content.addView(text("نتیجه‌ای پیدا نشد.",14,Color.GRAY,false));
  }
  void details(String[] a){
    new AlertDialog.Builder(this).setTitle(a[3]+"  "+a[0]).setMessage(a[1]+"\nدسته‌بندی: "+a[2]+"\n\nاطلاعات نسخه، فایل APK و لینک دانلود باید از پنل مدیریت افغان مارکت ثبت و تأیید شود.").setPositiveButton("رفتن به فروشگاه آنلاین",(d,w)->startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://afghan-market-csxhpbsai-azimi3.vercel.app/")))).setNegativeButton("بستن",null).show();
  }
  @Override public void onBackPressed(){super.onBackPressed();}
}
