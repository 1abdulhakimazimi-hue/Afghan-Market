(() => {
  const slots = document.querySelectorAll('[data-afghan-ad-slot]');
  const style=document.createElement('style');style.textContent='.afghan-ad-card{margin:12px 0;padding:14px;border:1px solid #e5eaf4;border-radius:14px;background:#fff;color:#17233d;box-shadow:0 6px 20px #10254a12}.afghan-ad-card strong{display:block;font-size:14px}.afghan-ad-card p{font-size:12px;color:#66738b}.afghan-ad-card img,.afghan-ad-card video{display:block;max-height:260px;object-fit:contain;border-radius:10px;margin:8px auto}.afghan-ad-card a{display:inline-block;margin-top:8px;color:#1769ed;font-weight:bold;font-size:12px}';document.head.append(style);
  if (!slots.length) return;
  const uuid = () => crypto.randomUUID();
  const safeHttps = value => { try { const u=new URL(String(value)); return u.protocol==='https:' ? u.href : ''; } catch { return ''; } };
  async function track(ad,eventType) {
    try { await fetch('/api/ads',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({campaign_id:ad.id,event_type:eventType,event_key:uuid()})}); } catch {}
  }
  async function load(slot) {
    const format=slot.dataset.afghanAdSlot;
    if(!['banner','video','business'].includes(format)) return;
    try {
      const response=await fetch('/api/ads?format='+encodeURIComponent(format),{credentials:'same-origin',cache:'no-store'});
      if(!response.ok) return;
      const data=await response.json();
      const ad=(data.ads||[])[0];
      if(!ad) return;
      const card=document.createElement('aside');
      card.className='afghan-ad-card';
      card.setAttribute('aria-label','تبلیغ');
      const title=document.createElement('strong'); title.textContent=ad.title||'معرفی ویژه'; card.append(title);
      if(ad.body){const p=document.createElement('p');p.textContent=ad.body;card.append(p);}
      const creative=safeHttps(ad.creative_url);
      if(creative&&format==='video'){
        const video=document.createElement('video');video.src=creative;video.controls=true;video.playsInline=true;video.preload='metadata';video.style.maxWidth='100%';card.append(video);
      }else if(creative){
        const img=document.createElement('img');img.src=creative;img.alt=ad.title||'تبلیغ';img.loading='lazy';img.style.maxWidth='100%';img.style.height='auto';card.append(img);
      }
      const target=safeHttps(ad.target_url);
      if(target){const link=document.createElement('a');link.href=target;link.target='_blank';link.rel='noopener noreferrer sponsored';link.textContent='مشاهدهٔ معرفی';link.addEventListener('click',()=>track(ad,'click'));card.append(link);}
      slot.replaceChildren(card);try{const seenKey='am_ad_seen_'+ad.id;if(!sessionStorage.getItem(seenKey)){sessionStorage.setItem(seenKey,'1');track(ad,'impression');}}catch{track(ad,'impression');}
    }catch{}
  }
  slots.forEach(load);
})();