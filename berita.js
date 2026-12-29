// Pemantau berita penggerak pasar: baca RSS, saring kata kunci, kirim ke Telegram.
const fs=require('fs');
const SUMBER={
  'BBC':'https://feeds.bbci.co.uk/news/world/rss.xml',
  'CNBC':'https://www.cnbc.com/id/100003114/device/rss/rss.html',
  'The Fed':'https://www.federalreserve.gov/feeds/press_monetary.xml',
  'CoinDesk':'https://www.coindesk.com/arc/outboundfeeds/rss/',
  'Cointelegraph':'https://cointelegraph.com/rss'};
// dicocokkan dengan JUDUL berita; tambah atau kurangi sesuai kebutuhan
const TOPIK={
  '⚔️ PERANG / GEOPOLITIK':/\b(war|air ?strikes?|missiles?|invasion|invades?|military (strike|action|operation)|attacks? on (iran|china|taiwan|russia|ukraine|israel|venezuela)|(iran|china|russia|israel|trump|u\.?s\.?) (attacks?|strikes?|bombs?)|sanctions?|nuclear|cease-?fire|peace (deal|talks))\b/i,
  '🏦 SUKU BUNGA / EKONOMI':/\b(fomc|federal reserve|fed (cuts?|raises?|holds?|chair)|rate (cut|hike|decision)|interest rates?|inflation|cpi|jobs report|payrolls|recession|shutdown|default)\b/i,
  '🇺🇸 TARIF / KEBIJAKAN AS':/\b(tariffs?|trade war|executive order|trump (orders?|announces?|threatens?|imposes?|signs?))\b/i,
  '₿ KRIPTO':/\b(etf (approv\w*|reject\w*|outflows?|inflows?)|hack(ed|ers?)?|exploit(ed)?|sec (sues?|charges?|approves?|rejects?)|crypto (ban|bill|regulation)|delist\w*|insolven\w*|bankrupt\w*)\b/i};
// perkiraan dampak dari kata di JUDUL (bahasa Inggris); aturan dicek berurutan, yang pertama cocok dipakai
const DAMPAK=[
  [/(cease-?fire|peace (deal|talks))(?!.*\b(fail\w*|collapse\w*|reject\w*|broken|ends?)\b)/i,'Harga minyak & emas berpotensi turun. Saham & kripto berpotensi naik.'],
  [/(?=.*\b(war|strikes?|attacks?|missiles?|bombs?|invasion|invades?|sanctions?|military)\b)(?=.*\b(iran\w*|saudi|russia\w*|venezuela\w*|iraq|opec|hormuz|oil|middle east)\b)/i,'Harga minyak berpotensi NAIK, emas naik. Saham & kripto rawan turun.'],
  [/\b(war|air ?strikes?|missiles?|invasion|invades?|attacks?|strikes|bombs|nuclear|cease-?fire|peace)\b/i,'Emas berpotensi naik. Saham & kripto rawan turun.'],
  [/\b(rate cuts?|cuts? (interest )?rates?|fed cuts?)\b/i,'Saham, kripto & emas berpotensi naik. Dolar AS cenderung melemah.'],
  [/\b(rate hikes?|raises? (interest )?rates?|fed raises?)\b/i,'Saham, kripto & emas rawan turun. Dolar AS cenderung menguat.'],
  [/(?=.*\btariffs?\b|.*\btrade war\b)(?=.*\b(paus\w+|delay\w*|lift\w*|remov\w+|exempt\w*|deal|cuts?)\b)/i,'Saham & kripto berpotensi naik.'],
  [/\b(tariffs?|trade war)\b/i,'Saham & kripto rawan turun. Emas berpotensi naik.'],
  [/\b(hack\w*|exploit\w*)\b/i,'Koin atau bursa terkait rawan turun.'],
  [/\betf (approv\w*|inflows?)\b|\bsec approves?\b/i,'Kripto terkait berpotensi naik.'],
  [/\betf (reject\w*|outflows?)\b|\bsec (sues?|charges?|rejects?)\b|\b(crypto ban|delist\w*|insolven\w*|bankrupt\w*)\b/i,'Kripto terkait rawan turun.']];
const dampak=judul=>(DAMPAK.find(([r])=>r.test(judul))||[])[1]||'Arah belum jelas, waspadai harga bergejolak.';
const UMUR=6*36e5,MAKS=5,FILE='berita.json';
// artikel tips, opini, dan ulasan: bukan peristiwa, jadi dibuang
const ABAIKAN=/\b(how (to|you|your)|what (to know|you (need|should))|explain(er|ed)|opinion|analysis|price prediction|tips|guide|insurance|holiday|should you|here'?s|why|could|might|things to (know|watch)|podcast|newsletter|quiz|column|your (money|portfolio|finances|wallet|trip))\b/i;
const ABAIKAN_LINK=/\/(opinion|analysis|explained|explainers?|videos?|newsletters?|podcasts?)\//i;
// dua judul dianggap kejadian yang sama bila sebagian besar kata pentingnya sama
const UMUM=new Set('the and for with from that this after over into amid says said its his her their are was were has have will new as at on in of to by be is it an'.split(' '));
const kata=j=>new Set((j.toLowerCase().replace(/[’']s\b/g,'').replace(/u\.s\./g,'usa').match(/[a-z0-9]+/g)||[]).filter(w=>w.length>1&&!UMUM.has(w)).map(w=>w.length>4?w.slice(0,5):w));
function mirip(a,b){const x=kata(a),y=kata(b),n=[...x].filter(w=>y.has(w)).length;return n>=3&&n/Math.min(x.size,y.size)>=0.6}
const lepas=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n))
  .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').trim();
const isi=(blok,tag)=>lepas((blok.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))||[])[1]||'');
async function baca(nama,url){
  const r=await fetch(url,{signal:AbortSignal.timeout(20000),headers:{'user-agent':'Mozilla/5.0 (pemantau-berita)'}});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const hasil=((await r.text()).match(/<item[\s>][\s\S]*?<\/item>/g)||[])
    .map(b=>({nama,judul:isi(b,'title'),link:isi(b,'link'),waktu:Date.parse(isi(b,'pubDate'))}))
    .filter(x=>x.judul&&x.link&&x.waktu);
  if(!hasil.length)throw new Error('tidak ada berita terbaca');
  return hasil}
// terjemahan: coba Google (tidak resmi), lalu MyMemory; kalau dua-duanya gagal, pakai judul asli
const PENERJEMAH={
  Google:async q=>{const j=await ambil('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=id&dt=t&q='+q);return j[0].map(x=>x[0]).join('')},
  MyMemory:async q=>{const j=await ambil('https://api.mymemory.translated.net/get?langpair=en|id&q='+q);
    if(+j.responseStatus!==200)throw new Error('status '+j.responseStatus);return lepas(j.responseData.translatedText)}};
async function ambil(u){const r=await fetch(u,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}
async function terjemah(teks){
  for(const[nama,f]of Object.entries(PENERJEMAH)){
    try{const hasil=await f(encodeURIComponent(teks));if(hasil)return hasil}
    catch(e){console.log('Terjemah '+nama+': '+e.message)}}
  return teks+'\n(belum bisa diterjemahkan)'}
// perintah dari Telegram, dibaca dari input workflow
function perintah(){try{return JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH)).inputs.perintah}catch{return''}}
async function kirim(text){
  const r=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({chat_id:process.env.TG_CHAT_ID,text,link_preview_options:{is_disabled:true}})});
  if(!r.ok)throw new Error('Telegram HTTP '+r.status)}
(async()=>{
  const diminta=perintah()==='berita';
  let st;try{st=JSON.parse(fs.readFileSync(FILE))}catch{st=null}
  const pertama=!st;st=st||{lihat:[]};
  const semua=[],gagal=[];
  await Promise.all(Object.entries(SUMBER).map(async([nama,url])=>{try{semua.push(...await baca(nama,url))}catch(e){gagal.push(nama);console.log(nama+': '+e.message)}}));
  const lihat=new Set(st.lihat);
  const cocok=semua.filter(x=>diminta?Date.now()-x.waktu<4*UMUR:Date.now()-x.waktu<UMUR&&!lihat.has(x.link))
    .map(x=>({...x,topik:Object.keys(TOPIK).find(k=>TOPIK[k].test(x.judul))})).filter(x=>x.topik)
    .filter(x=>!ABAIKAN.test(x.judul)&&!ABAIKAN_LINK.test(x.link))
    .sort((a,b)=>b.waktu-a.waktu)
    .filter((x,i,a)=>a.findIndex(y=>y.link===x.link||mirip(y.judul,x.judul))===i);
  // arsip berita terkirim: untuk menolak ulangan dari media lain dan untuk ringkasan pagi
  st.arsip=(st.arsip||[]).filter(a=>Date.now()-a.kirim<4*UMUR);
  const baru=diminta?cocok:cocok.filter(x=>!st.arsip.some(a=>mirip(a.judul,x.judul)));
  const simpan=()=>fs.writeFileSync(FILE,JSON.stringify({...st,lihat:[...lihat].slice(-1000)}));
  if(pertama&&!diminta){const n=Object.keys(SUMBER).length;
    await kirim(`📰 Pemantau berita aktif: ${n-gagal.length} dari ${n} sumber terbaca.`+(gagal.length?'\nGagal: '+gagal.join(', '):''))}
  // semua sumber gagal: beri tahu, paling banyak sekali per 6 jam
  if(!semua.length&&Date.now()-(st.lapor||0)>UMUR){await kirim('⚠️ Pemantau berita: semua sumber gagal dibaca.');st.lapor=Date.now()}
  if(diminta&&!baru.length)await kirim(semua.length?'Belum ada berita penting dalam 24 jam terakhir.':'Berita gagal diambil, coba lagi nanti.');
  for(const x of baru.slice(0,MAKS)){
    const tgl=new Date(x.waktu).toLocaleDateString('en-GB',{timeZone:'Asia/Makassar',day:'2-digit',month:'2-digit',year:'numeric'});
    const jam=new Date(x.waktu).toLocaleTimeString('id-ID',{timeZone:'Asia/Makassar',hour:'2-digit',minute:'2-digit'});
    const arti=await terjemah(x.judul);
    await kirim(`${x.topik}\n${arti}\n\n🔔 ALERT (perkiraan): ${dampak(x.judul)}\n\n${x.nama} · ${tgl} ${jam} WITA\n${x.link}`);
    lihat.add(x.link);
    if(!st.arsip.some(a=>a.link===x.link))st.arsip.push({judul:x.judul,arti,link:x.link,topik:x.topik,waktu:x.waktu,kirim:Date.now()});
    simpan()}
  // sisanya ditandai sudah dilihat supaya tidak menumpuk
  semua.filter(x=>Date.now()-x.waktu<UMUR&&Object.values(TOPIK).some(r=>r.test(x.judul))).forEach(x=>lihat.add(x.link));simpan();
  console.log(`Berita cocok: ${baru.length}`);
})().catch(e=>{console.error(e.message);process.exit(1)});
