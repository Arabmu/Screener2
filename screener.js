// Screener LRL + iFVG (LRLTop20H1S1): sinyal M15, filter tren H1, target 1:1.
// Rahasia dibaca dari TG_TOKEN dan TG_CHAT_ID.
const fs=require('fs');

// ===== PARAMETER (sama dengan LRLTop20H1S1.py) =====
const TOP_N=20,PIVOT=3,SWEEP_WINDOW=12,FVG_MAX_AGE=30,MIN_RISK=0.01,MAX_RISK=0.03;
const JEDA=36e5;
const BN='https://data-api.binance.vision/api/v3/',GT='https://api.gateio.ws/api/v4/spot/';
const STABLE=new Set('usdt usdc dai fdusd tusd usde usds pyusd usdd usd1 busd frax gusd eurc eur rlusd usdg usdf xaut paxg wbtc weth steth wsteth weeth wbeth'.split(' '));
const olah=k=>k.slice(0,-1).map(x=>({t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4]}));
// balik harga, sehingga downtrend/SELL bisa dihitung dengan rumus uptrend/BUY
// sama dengan LRLTop20.py + filter H1
function lrl(m15,h1){
  const hs=[],ls=[];let low=null,high=null,bear=null,bull=null,prevH,prevL,hasil=null;
  for(let i=0;i<m15.length;i++){
    const x=m15[i];
    if(i>=2*PIVOT){const w=m15.slice(i-2*PIVOT,i+1),m=w[PIVOT];
      if(m.h===Math.max(...w.map(c=>c.h)))hs.push(m.h);
      if(m.l===Math.min(...w.map(c=>c.l)))ls.push(m.l)}
    const ph1=hs.at(-1),ph2=hs.at(-2),pl1=ls.at(-1),pl2=ls.at(-2);
    if(i>=2){
      if(x.l<prevL&&x.c>prevL)low=i;
      if(x.h>prevH&&x.c<prevH)high=i;
      let slL=null,slS=null;
      if(bear&&x.c>bear.y){if(low!==null&&i-low<=SWEEP_WINDOW)slL=Math.min(...m15.slice(low,i+1).map(c=>c.l))*0.999;bear=null}
      if(bull&&x.c<bull.y){if(high!==null&&i-high<=SWEEP_WINDOW)slS=Math.max(...m15.slice(high,i+1).map(c=>c.h))*1.001;bull=null}
      const a=m15[i-2];
      if(x.h<a.l)bear={y:a.l,i};
      if(x.l>a.h)bull={y:a.h,i};
      if(bear&&i-bear.i>FVG_MAX_AGE)bear=null;
      if(bull&&i-bull.i>FVG_MAX_AGE)bull=null;
      if(i===m15.length-1){
        const ok=r=>r>=MIN_RISK&&r<=MAX_RISK;
        if(slL!==null&&ph1<ph2&&x.c<ph1&&ok((x.c-slL)/x.c))hasil={arah:'BUY',sl:slL,lrl:ph1};
        if(slS!==null&&pl1>pl2&&x.c>pl1&&ok((slS-x.c)/x.c))hasil={arah:'SELL',sl:slS,lrl:pl1};
      }
    }
    prevH=ph1;prevL=pl1;
  }
  if(!hasil)return null;
  // hanya candle H1 yang sudah tutup saat candle M15 sinyal tutup
  const h=h1.filter(c=>c.t+36e5<=m15.at(-1).t+9e5);
  const ema=n=>h.reduce((e,c)=>e+(c.c-e)*2/(n+1),h[0].c);
  const e50=ema(50),e200=ema(200),c=h.at(-1).c;
  const naik=c>e200&&e50>e200,turun=c<e200&&e50<e200;
  if(hasil.arah==='BUY'?!naik:!turun)return null;
  const p=m15.at(-1).c,tp=2*p-hasil.sl,garis={t:0,y:hasil.lrl,m:0};
  return{arah:hasil.arah,p,sl:hasil.sl,tp1:tp,tp2:tp,rr:1,ch:{atas:garis,bawah:garis,trend:naik?'UPTREND':'DOWNTREND'}}
}
async function get(u){const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status+' '+new URL(u).host);return r.json()}
async function daftar(){
const pakai=x=>!STABLE.has(x.toLowerCase())&&!/\d+[LS]$/.test(x);
return(await get(BN+'ticker/24hr')).filter(t=>t.symbol.endsWith('USDT')&&+t.count>0).map(t=>({sym:t.symbol.slice(0,-4),bursa:'BINANCE',vol:+t.quoteVolume})).filter(c=>pakai(c.sym)).sort((x,y)=>y.vol-x.vol).slice(0,TOP_N)}
// format candle Gate: [detik, volume quote, close, high, low, open, ...]
async function candle(c,tf){
if(c.bursa==='BINANCE')return olah(await get(`${BN}klines?symbol=${c.sym}USDT&interval=${tf}&limit=1000`));
const k=await get(`${GT}candlesticks?currency_pair=${c.sym}_USDT&interval=${tf}&limit=300`);
return olah(k.map(x=>[x[0]*1000,x[5],x[3],x[4],x[2]]))}
const n=x=>+x.toPrecision(5);
// grafik bergaya TradingView (SVG), dipotret Chrome agar hurufnya halus
function potret(html,nama,w,h){
fs.writeFileSync(nama+'.html',html);
require('child_process').execFileSync(process.env.CHROME||'google-chrome',['--headless=new','--no-sandbox','--hide-scrollbars','--window-size='+w+','+h,'--screenshot='+process.cwd()+'/'+nama+'.png','file://'+process.cwd()+'/'+nama+'.html'],{timeout:60000,stdio:'ignore'});
return fs.readFileSync(nama+'.png')}
// r.hasil ('TP'/'SL') diisi untuk grafik penutupan: kotak mulai dari candle entry
function svgGrafik(r){
let entry=-1;if(r.hasil)r.m15.forEach((x,i)=>{if(x.t+9e5<=r.waktu)entry=i});
const awal=r.hasil?Math.max(0,Math.min(entry-80,r.m15.length-110)):r.m15.length-110;
const d=r.m15.slice(Math.max(0,awal)),W=1200,H=750,L=20,R=1080,A=90,B=700,KOSONG=r.hasil?Math.round(d.length*0.15):34;
const nilaiY=[...d.flatMap(x=>[x.h,x.l]),r.sl,r.tp1],mn0=Math.min(...nilaiY),mx0=Math.max(...nilaiY),pad=(mx0-mn0)*(r.hasil?0.16:0.07),mn=mn0-pad,mx=mx0+pad;
const Y=v=>B-(v-mn)/(mx-mn)*(B-A),lebar=(R-L)/(d.length+KOSONG),X=i=>L+(i+0.5)*lebar;
const harga=v=>v.toFixed(Math.max(0,4-Math.floor(Math.log10(v)))).replace('.',',');
const o=[];
const kotak=(x,y,w,h,c)=>o.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${c}"/>`);
const teks=(s,x,y,c,z=14,ekstra='')=>o.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${c}" font-size="${z}" ${ekstra}>${String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')}</text>`);
const garis=(y,c,putus)=>o.push(`<line x1="${L}" x2="${R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${c}" stroke-dasharray="${putus}"/>`);
for(let k=0;k<=5;k++){const v=mn+(mx-mn)*(k+0.5)/6;garis(Y(v),'#1e1e1e','none');
  if([r.tp1,r.sl,r.p].every(h=>Math.abs(Y(h)-Y(v))>22))teks(harga(v),R+12,Y(v)+5,'#8a8e99')}
const tiap=Math.max(20,Math.ceil(d.length/6));
for(let i=10;i<d.length;i+=tiap){kotak(X(i),A,1,B-A,'#1e1e1e');
  teks(new Date(d[i].t+8*36e5).toISOString().slice(11,16),X(i),B+28,'#8a8e99',14,'text-anchor="middle"')}
// kotak posisi digambar dulu supaya candle tetap di atasnya
const mulai=X(r.hasil?Math.max(0,entry-Math.max(0,awal)):d.length-1),zona=(v,c)=>kotak(mulai,Math.min(Y(v),Y(r.p)),R-mulai,Math.abs(Y(v)-Y(r.p)),c);
zona(r.tp1,'#102b27');zona(r.sl,'#3a171a');
if(r.ch.atas)garis(Y(r.ch.atas.y),'#ff9800','6 5');
d.forEach((x,i)=>{const c=x.c>=x.o?'#e8e8e8':'#f23645';kotak(X(i)-0.6,Y(x.h),1.2,Y(x.l)-Y(x.h),c);
  kotak(X(i)-lebar*0.33,Y(Math.max(x.o,x.c)),lebar*0.66,Math.max(1,Math.abs(Y(x.o)-Y(x.c))),c)});
kotak(mulai,Y(r.p)-1,R-mulai,1.5,'#b2b5be');
for(const[v,c,nama]of[[r.tp1,'#089981','TP'],[r.sl,'#f23645','SL'],[r.p,'#2962ff','Entry']]){
  o.push(`<rect x="${R+4}" y="${(Y(v)-12).toFixed(1)}" width="108" height="24" rx="3" fill="${c}"/>`);teks(harga(v),R+12,Y(v)+5,'#fff');
  teks(nama,R-10,nama==='Entry'?Y(v)-8:Y(v)+(v>r.p?18:-9),'#d1d4dc',14,'text-anchor="end"')}
const last=d.at(-1),warna=last.c>=last.o?'#e8e8e8':'#f23645';
teks(`${r.sym} / TetherUS · 15m · ${r.bursa==='BINANCE'?'Binance':'Gate'}`,L,36,'#d1d4dc',22,'font-weight="600"');
teks(`O ${harga(last.o)}   H ${harga(last.h)}   L ${harga(last.l)}   C ${harga(last.c)}`,L,64,warna,15);
teks(`${r.arah} · ${r.ch.trend} H1`,R+112,36,r.arah==='BUY'?'#089981':'#f23645',18,'text-anchor="end" font-weight="600"');
teks('WITA',R+12,B+28,'#8a8e99');
if(r.hasil){const level=r.hasil==='TP'?r.tp1:r.sl;
  let i=d.findIndex(x=>x.t+9e5>r.akhir);if(i<0)i=d.length-1;
  // tulisan di luar kotak, pada sisi level yang tersentuh
  const tx=Math.min(Math.max(X(i),110),R-110),dekat=d.filter((x,j)=>Math.abs(X(j)-tx)<120);
  const y=level>r.p?Math.min(Y(level),...dekat.map(x=>Y(x.h)))-14:Math.max(Y(level),...dekat.map(x=>Y(x.l)))+34;
  teks(r.hasil==='TP'?'DONE HIT TP':'HIT SL',tx,y,'#fff',28,'text-anchor="middle" font-weight="700"')}
return`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#0f0f0f}svg{display:block;font-family:-apple-system,'Trebuchet MS',Roboto,Ubuntu,'DejaVu Sans',sans-serif}</style><svg width="${W}" height="${H}">${o.join('')}</svg>`}
const grafik=r=>potret(svgGrafik(r),'grafik',1200,750);
async function kirimSinyal(r){
const teks=`${r.arah} ${r.sym}\nStrategi: LRL + iFVG (M15)\nTrend H1: ${r.ch.trend}\n\nEntry ${n(r.p)}\nSL ${n(r.sl)}\nTP ${n(r.tp1)} (1:1)\n\nChart: https://www.tradingview.com/chart/?symbol=${r.bursa}:${r.sym}USDT\nBukan saran keuangan.`;
await kirimFoto(()=>grafik(r),teks,r.sym)}
// gambar dibuat di dalam try: kalau gagal, pesan tetap terkirim sebagai teks
async function kirimFoto(gambar,teks,nama){
try{const f=new FormData();f.append('chat_id',process.env.TG_CHAT_ID);f.append('caption',teks);f.append('photo',new Blob([await gambar()],{type:'image/png'}),nama+'.png');
const res=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendPhoto`,{method:'POST',body:f});if(!res.ok)throw new Error('sendPhoto HTTP '+res.status)}
catch(e){console.log(nama+': '+e.message+', dikirim sebagai teks');await kirim(teks)}}
async function kirim(text,parse_mode){const t=process.env.TG_TOKEN,chat_id=process.env.TG_CHAT_ID;
const r=await fetch(`https://api.telegram.org/bot${t}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id,text,parse_mode})});
if(!r.ok)throw new Error('Telegram HTTP '+r.status)}
// ===== PEMANTAUAN SL / TP =====
const simpan=(f,d)=>fs.writeFileSync(f,JSON.stringify(d));
const baca=(f,d)=>{try{return JSON.parse(fs.readFileSync(f))}catch{return d}};
// candle 1 menit sejak waktu "dari", termasuk candle yang masih berjalan
async function menit(p,dari){
dari=Math.max(dari,Date.now()-900*6e4);
if(p.bursa==='BINANCE')return(await get(`${BN}klines?symbol=${p.sym}USDT&interval=1m&startTime=${dari}&limit=1000`)).map(x=>({t:+x[0],h:+x[2],l:+x[3],c:+x[4]}));
return(await get(`${GT}candlesticks?currency_pair=${p.sym}_USDT&interval=1m&from=${Math.ceil(dari/1000)}`)).map(x=>({t:x[0]*1000,h:+x[3],l:+x[4],c:+x[2]}))}
// candle 15 menit termasuk yang sedang berjalan, agar candle penyentuh TP/SL terlihat
async function candleHasil(p){
if(p.bursa==='BINANCE')return(await get(`${BN}klines?symbol=${p.sym}USDT&interval=15m&limit=1000`)).map(x=>({t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4]}));
return(await get(`${GT}candlesticks?currency_pair=${p.sym}_USDT&interval=15m&limit=1000`)).map(x=>({t:x[0]*1000,o:+x[5],h:+x[3],l:+x[4],c:+x[2]}))}
async function lapor(p,hasil,harga,akhir){
const s=p.arah==='BUY'?1:-1,persen=s*(harga/p.p-1)*100,m=Math.round((Date.now()-p.waktu)/6e4);
const judul={TP:'🎯 TP KENA',TP2:'✅ TP KENA',SL:'❌ SL KENA'}[hasil];
const pesan=`${judul}: ${p.arah} ${p.sym}\nEntry ${n(p.p)} → ${hasil==='TP2'?'TP':hasil} ${n(harga)} (${persen>=0?'+':''}${persen.toFixed(2)}%)\nSejak sinyal: ${Math.floor(m/60)} jam ${m%60} menit`+(hasil==='TP'?'\nPosisi masih dipantau sampai TP2 atau SL.':'')+(hasil==='SL'&&p.tp1Kena?'\n(TP sudah sempat kena)':'');
await kirimFoto(async()=>grafik({...p,akhir,hasil:hasil==='SL'?'SL':'TP',m15:await candleHasil(p),ch:{trend:p.trend}}),pesan,p.sym)}
// ===== DASHBOARD (file DASHBOARD.md di repo) =====
function tulisDashboard(st){
const riwayat=st.riwayat||[];
// berhasil = sempat kena TP; gagal = kena SL sebelum TP. Yang belum kena apa pun tidak dihitung.
const semua=[...riwayat,...st.posisi.filter(p=>p.tp1Kena)];
const untung=x=>(x.arah==='BUY'?1:-1)*((x.tp1Kena?x.tp1:x.sl)/x.p-1)*100;
const baris=(nama,a)=>{const w=a.filter(x=>x.tp1Kena).length,pc=a.length?w/a.length*100:0,r=a.length?a.reduce((t,x)=>t+untung(x),0)/a.length:0;
  return`| ${nama} | ${a.length} | ${w} | ${a.length-w} | ${a.length?pc.toFixed(1)+'%':'-'} | ${a.length?(r>=0?'+':'')+r.toFixed(2)+'%':'-'} |`};
const jam=t=>new Date(t).toLocaleString('id-ID',{timeZone:'Asia/Makassar',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const win=semua.filter(x=>x.tp1Kena).length,pc=semua.length?win/semua.length*100:0,kotak=Math.round(pc/5);
const md=['# Dashboard Sinyal Screener','',
`## Keberhasilan: ${semua.length?pc.toFixed(1)+'%':'belum ada data'}`,
'`'+'█'.repeat(kotak)+'░'.repeat(20-kotak)+'`','',
'| Kelompok | Sinyal selesai | Berhasil (TP) | Gagal (SL) | Keberhasilan | Rata-rata hasil* |','|---|---|---|---|---|---|',
baris('Semua',semua),baris('BUY',semua.filter(x=>x.arah==='BUY')),baris('SELL',semua.filter(x=>x.arah==='SELL')),'',
'\\* Rata-rata perubahan harga per sinyal jika seluruh posisi ditutup di TP atau SL, belum dipotong biaya dan slippage.','',
`## Sedang dipantau (${st.posisi.length})`,'','| Waktu (WITA) | Coin | Arah | Entry | SL | TP | Status |','|---|---|---|---|---|---|---|',
...st.posisi.map(p=>`| ${jam(p.waktu)} | ${p.sym} | ${p.arah} | ${n(p.p)} | ${n(p.sl)} | ${n(p.tp1)} | ${p.tp1Kena?'sudah TP':'berjalan'} |`),'',
'## 30 sinyal terakhir yang selesai','','| Sinyal (WITA) | Coin | Arah | Hasil |','|---|---|---|---|',
...riwayat.slice(-30).reverse().map(x=>`| ${jam(x.waktu)} | ${x.sym} | ${x.arah} | ${x.hasil==='TP2'?'TP':x.tp1Kena?'TP lalu SL':'SL'} |`),''].join('\n');
fs.writeFileSync('DASHBOARD.md',md)}
// ===== REPORT BERGAMBAR =====
function htmlReport(st,info){
const semua=[...(st.riwayat||[]),...st.posisi].sort((a,b)=>b.waktu-a.waktu);
const hasil=x=>x.hasil==='SL'&&!x.tp1Kena?'SL':x.hasil||x.tp1Kena?'TP':'RUN';
const pl=x=>parseFloat(keadaan(x).pl),tanda=v=>(v>=0?'+':'')+v.toFixed(2)+'%',warna=v=>v>=0?'#22d3a6':'#ff5c74';
const tp=semua.filter(x=>hasil(x)==='TP').length,sl=semua.filter(x=>hasil(x)==='SL').length,run=semua.length-tp-sl;
const rasio=tp+sl?tp/(tp+sl)*100:0;
// kurva P/L kumulatif dari sinyal yang sudah selesai, urut waktu
let t=0;const k=[0,...semua.filter(x=>hasil(x)!=='RUN').reverse().map(x=>t+=pl(x))];
const mn=Math.min(...k),mx=Math.max(...k),X=i=>k.length>1?i/(k.length-1)*872:0,Y=v=>120-(v-mn)/(mx-mn||1)*110;
const garis=k.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' ');
const jam=w=>new Date(w).toLocaleString('en-GB',{timeZone:'Asia/Makassar',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
const baris=semua.slice(0,8).map(x=>{const h=hasil(x),v=pl(x),buy=x.arah==='BUY';
return`<div class="row"><i class="${buy?'buy':'sell'}">${x.arah}</i><div class="koin"><b>${x.sym.replace(/[<>&]/g,'')}<small>/USDT</small></b><span>${jam(x.waktu)} · ${keadaan(x).lama}</span></div><b class="pl" style="color:${warna(v)}">${tanda(v)}</b><em class="${h}">${h==='RUN'?'RUNNING':h==='TP'?'TAKE PROFIT':'STOP LOSS'}</em></div>`}).join('');
return`<!doctype html><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box;font-style:normal}html{background:#0a0e1a}
body{width:1000px;padding:32px;color:#eef2ff;font-family:Inter,'Segoe UI',Ubuntu,'DejaVu Sans',sans-serif}
.card{background:linear-gradient(160deg,#161d31,#111726);border:1px solid #232c45;border-radius:22px;padding:28px;margin-bottom:18px}
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:22px}h1{font-size:34px}
header span,.lbl,.koin span,small{color:#8490ad}header span{font-size:17px}
.top{display:flex;align-items:center;gap:36px}
.donut{width:190px;height:190px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(#22d3a6 0 ${rasio}%,${tp+sl?'#ff5c74':'#2a3450'} 0)}
.donut div{width:148px;height:148px;border-radius:50%;background:#141a2c;display:grid;place-content:center;text-align:center;font-size:36px;font-weight:700}
.donut small{display:block;font-size:15px;font-weight:400}
.stat{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:22px}.stat b{display:block;font-size:38px}.lbl{font-size:15px;letter-spacing:1px}
.row{display:flex;align-items:center;gap:18px;padding:15px 0;border-top:1px solid #232c45}.row:first-of-type{border:0}
.row i{width:70px;text-align:center;padding:7px 0;border-radius:9px;font-weight:700;font-size:15px}
.buy{background:#22d3a622;color:#22d3a6}.sell{background:#ff5c7422;color:#ff5c74}
.koin{flex:1}.koin b{display:block;font-size:22px}.koin small{font-size:15px}.koin span{font-size:15px}.pl{font-size:23px;width:130px;text-align:right}
em{width:150px;text-align:center;padding:8px 0;border-radius:20px;font-size:13px;font-weight:700;letter-spacing:.5px}
.info{border-color:#5b8cff}.info b{display:block;font-size:26px;margin-bottom:8px}.info span,.kosong{color:#8490ad;font-size:18px}.kosong{text-align:center;padding:26px}
.TP{background:#22d3a6;color:#062b21}.SL{background:#ff5c74;color:#3a0710}.RUN{border:1px solid #5b8cff;color:#8fb0ff}
</style>
<header><h1>Report Sinyal LRL</h1><span>${jam(Date.now())} WITA</span></header>
${info?`<div class="card info"><b>${info.judul}</b><span>${info.isi}</span></div>`:''}
<div class="card top"><div class="donut"><div>${tp+sl?rasio.toFixed(0)+'%':'-'}<small>win rate</small></div></div>
<div class="stat"><div><span class="lbl">TOTAL P/L*</span><b style="color:${warna(t)}">${tanda(t)}</b></div><div><span class="lbl">RUNNING</span><b style="color:#8fb0ff">${run}</b></div>
<div><span class="lbl">TAKE PROFIT</span><b style="color:#22d3a6">${tp}</b></div><div><span class="lbl">STOP LOSS</span><b style="color:#ff5c74">${sl}</b></div></div></div>
${k.length>2?`<div class="card"><span class="lbl">PERJALANAN P/L</span><svg width="872" height="130" viewBox="-4 0 880 130" style="display:block;margin-top:12px"><line x1="0" x2="872" y1="${Y(0)}" y2="${Y(0)}" stroke="#3a4566" stroke-dasharray="5 6"/><polygon points="0,${Y(0)} ${garis} 872,${Y(0)}" fill="${warna(t)}" opacity=".14"/><polyline points="${garis}" fill="none" stroke="${warna(t)}" stroke-width="4" stroke-linejoin="round"/></svg></div>`:''}
<div class="card">${baris||'<div class="kosong">Belum ada sinyal. Scanner tetap memantau otomatis.</div>'}</div>
<span class="lbl">*Jumlah perubahan harga sinyal selesai, belum termasuk biaya dan leverage.</span>`}
// dipotret memakai Chrome yang sudah ada di server GitHub
function gambarReport(st,info){
const n2=Math.min(8,st.posisi.length+(st.riwayat||[]).length),selesai=(st.riwayat||[]).length;
const tinggi=610+n2*78+(selesai>1?220:0)+(info?120:0)+(n2?0:90);
fs.writeFileSync('report.html',htmlReport(st,info));
require('child_process').execFileSync(process.env.CHROME||'google-chrome',['--headless=new','--no-sandbox','--hide-scrollbars','--window-size=1000,'+tinggi,'--screenshot='+process.cwd()+'/report.png','file://'+process.cwd()+'/report.html'],{timeout:60000,stdio:'ignore'});
return fs.readFileSync('report.png')}
async function kirimGambar(st,info){
try{const f=new FormData();f.append('chat_id',process.env.TG_CHAT_ID);f.append('photo',new Blob([gambarReport(st,info)],{type:'image/png'}),'report.png');
const res=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendPhoto`,{method:'POST',body:f});if(!res.ok)console.log('sendPhoto report HTTP '+res.status);return res.ok}catch(e){console.log('Gambar report: '+e.message);return false}}
// ===== EVALUASI HASIL SINYAL =====
// perkiraan biaya beli + jual, dalam persen; sesuaikan dengan bursa yang dipakai
const BIAYA=0.2;
function evaluasi(st){
const selesai=(st.riwayat||[]).filter(x=>x.akhir);
if(!selesai.length)return['EVALUASI: belum ada sinyal selesai.'];
const bersih=x=>(x.arah==='BUY'?1:-1)*((x.tp1Kena?x.tp1:x.sl)/x.p-1)*100-BIAYA;
const tanda=v=>(v>=0?'+':'')+v.toFixed(2)+'%';
const baris=(nama,a)=>{if(!a.length)return`${nama}: belum ada`;
  const menang=a.filter(x=>x.tp1Kena).length,rata=a.reduce((t,x)=>t+bersih(x),0)/a.length;
  return`${nama}: ${a.length} sinyal, TP ${(menang/a.length*100).toFixed(0)}%, rata-rata ${tanda(rata)}`};
const sejak=hari=>selesai.filter(x=>Date.now()-x.akhir<=hari*864e5);
// target 1:1, jadi win rate impas = 50% + biaya / (2 x jarak SL)
const risiko=selesai.reduce((t,x)=>t+Math.abs(x.p-x.sl)/x.p*100,0)/selesai.length;
return[`EVALUASI (sudah dipotong biaya ${BIAYA}%)`,baris('7 hari',sejak(7)),baris('30 hari',sejak(30)),baris('Semua',selesai),
  baris('BUY',selesai.filter(x=>x.arah==='BUY')),baris('SELL',selesai.filter(x=>x.arah==='SELL')),
  `Impas butuh TP ${(50+BIAYA/risiko*50).toFixed(0)}%`,
  ...(selesai.length<30?['Data masih di bawah 30 sinyal, belum bisa disimpulkan.']:[])]}
// ===== PERINTAH /report DI TELEGRAM =====
const lamanya=ms=>{const m=Math.max(1,Math.round(ms/6e4));return m<60?m+'m':Math.floor(m/60)+'j '+m%60+'m'};
function keadaan(x){
const d=x.arah==='BUY'?1:-1,pct=v=>{const z=d*(v/x.p-1)*100;return(z>=0?'+':'')+z.toFixed(2)+'%'};
if(x.hasil==='TP2')return{lama:lamanya(x.akhir-x.waktu),pl:pct(x.tp2),ket:'✅ KENA TP'};
if(x.hasil==='SL')return{lama:lamanya(x.akhir-x.waktu),pl:pct(x.tp1Kena?x.tp1:x.sl),ket:x.tp1Kena?'✅ KENA TP, lalu SL':'❌ KENA SL'};
const kini=x.kini||x.p;
if(x.tp1Kena)return{lama:lamanya(x.waktuTp1-x.waktu),pl:pct(kini),ket:'🎯 KENA TP, lanjut ke TP2'};
const keTp=d*(kini-x.p)/(d*(x.tp1-x.p)),keSl=d*(x.p-kini)/(d*(x.p-x.sl)),j=v=>Math.round(Math.min(Math.max(v,0),.99)*100);
const ket=keTp>=.7?`🟢 Hampir TP (${j(keTp)}%)`:keSl>=.7?`🔴 Hampir SL (${j(keSl)}%)`:keTp>=0?`⏳ Running, ${j(keTp)}% ke TP`:`⏳ Running, ${j(keSl)}% ke SL`;
return{lama:lamanya(Date.now()-x.waktu),pl:pct(kini),ket}}
// harga sekarang untuk sinyal yang sudah kena TP, agar terlihat gerak sesudahnya
async function hargaSesudahTp(st){
const tp=[...(st.riwayat||[]),...st.posisi].sort((a,b)=>b.waktu-a.waktu).slice(0,20).filter(x=>x.hasil==='TP2');
await Promise.all(tp.map(async x=>{delete x.sesudah;try{
  const v=x.bursa==='BINANCE'?+(await get(`${BN}ticker/price?symbol=${x.sym}USDT`)).price:+(await get(`${GT}tickers?currency_pair=${x.sym}_USDT`))[0].last;
  if(v>0)x.sesudah=v}catch(e){console.log('Harga '+x.sym+': '+e.message)}}))}
// persen dihitung searah sinyal: plus = masih lanjut menguntungkan, minus = berbalik
function sesudahTp(x){
if(x.hasil!=='TP2'||!x.sesudah)return'-';
const z=(x.arah==='BUY'?1:-1)*(x.sesudah/x.tp2-1)*100;
return`${z>=0?'🚀 Lanjut +':'↩️ Balik '}${z.toFixed(2)}% (kini ${n(x.sesudah)})`}
function ringkasan(st,lama){
const semua=[...(st.riwayat||[]),...st.posisi].sort((a,b)=>b.waktu-a.waktu),tampil=semua.slice(0,20);
if(!semua.length){const n2=Object.keys(lama).length;
  return{teks:'📊 REPORT SINYAL\n\nBelum ada sinyal yang tercatat.'+(n2?`\n\nAda ${n2} sinyal pernah dikirim tetapi tidak tercatat. Pastikan .github/workflows/screener.yml sudah versi terbaru (menyimpan posisi.json).`:'')}}
const jam=t=>new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Makassar',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).replace(',','').replace(':','.');
const baris=tampil.map((x,i)=>{const k=keadaan(x);
  const lanjut=sesudahTp(x);
  return`${String(i+1).padEnd(3)}${x.sym.slice(0,7).padEnd(8)}${x.arah.padEnd(5)}${jam(x.waktu)}\n   ${k.pl.padEnd(9)}lama ${k.lama}\n   ${k.ket}${lanjut==='-'?'':'\n   '+lanjut}`});
const selesai=semua.filter(x=>x.hasil||x.tp1Kena),menang=selesai.filter(x=>x.tp1Kena).length;
const rekap=[`Berhasil TP: ${menang} | Kena SL: ${selesai.length-menang} | Running: ${semua.length-selesai.length}`,
  `Keberhasilan: ${selesai.length?(menang/selesai.length*100).toFixed(1)+'%':'belum ada yang selesai'}`];
// tabel asli Telegram (sendRichMessage)
const tabel=['**📊 REPORT SINYAL** (jam WITA)','','| Sinyal | Dikirim | P/L | Lama | Status | Setelah TP |','|:--|:--|--:|:--|:--|:--|',
  ...tampil.map(x=>{const k=keadaan(x);return`| ${x.arah} ${x.sym} | ${jam(x.waktu)} | ${k.pl} | ${k.lama} | ${k.ket} | ${sesudahTp(x)} |`}),'',rekap[0],'',rekap[1],'',evaluasi(st).join('\n\n')].join('\n');
const teks=`📊 REPORT SINYAL (${tampil.length} terbaru, jam WITA)\n<pre>No Coin    Arah Dikirim\n${'-'.repeat(27)}\n${baris.join('\n'+'-'.repeat(27)+'\n')}</pre>\n`+
  rekap.join('\n')+'\n\n'+evaluasi(st).join('\n');
return{teks,tabel}}
// kirim sebagai tabel; kalau Telegram menolak, pakai versi teks
async function kirimReport({teks,tabel}){
if(tabel)try{const res=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendRichMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:process.env.TG_CHAT_ID,rich_message:{markdown:tabel}})});
  if(res.ok)return;console.log('sendRichMessage HTTP '+res.status)}catch(e){console.log(e.message)}
await kirim(teks,'HTML')}
// perintah dikirim oleh Cloudflare Worker lewat input workflow
async function perintah(st){
if(process.env.PERINTAH==='report'){const ok=await kirimGambar(st);
  if(!ok||st.posisi.length||(st.riwayat||[]).length){await hargaSesudahTp(st);await kirimReport(ringkasan(st,baca('kirim.json',{})))}}}
async function pantau(st){
for(const p of[...st.posisi]){try{
  const s=p.arah==='BUY'?1:-1;let selesai=null;
  const candle1=await menit(p,p.cek);if(candle1.length)p.kini=candle1.at(-1).c;
  else if(!p.tp1Kena&&Date.now()-p.cek>864e5){st.posisi.splice(st.posisi.indexOf(p),1);simpan('posisi.json',st);continue}
  for(const x of candle1){
    if(x.t<p.waktu)continue;
    const buruk=s>0?x.l:x.h,baik=s>0?x.h:x.l;
    // SL dan TP dalam menit yang sama: dihitung SL (urutannya tidak diketahui)
    if(s*(buruk-p.sl)<=0){await lapor(p,'SL',p.sl,x.t);selesai='SL';p.akhir=x.t;break}
    if(!p.tp1Kena&&s*(baik-p.tp1)>=0){p.tp1Kena=true;p.waktuTp1=x.t;st.rekap.tp1++}
    if(s*(baik-p.tp2)>=0){await lapor(p,'TP2',p.tp2,x.t);selesai='TP2';p.akhir=x.t;break}
    p.cek=x.t}
  if(selesai){if(selesai==='TP2')st.rekap.tp2++;else if(!p.tp1Kena)st.rekap.sl++;
    st.posisi.splice(st.posisi.indexOf(p),1);
    st.riwayat=[...(st.riwayat||[]),{...p,hasil:selesai}].slice(-2000);
    await kirim(`Rekap sinyal: kena TP ${st.rekap.tp1}, SL ${st.rekap.sl}, masih dipantau ${st.posisi.length}`)}
}catch(e){console.log('Pantau '+p.sym+': '+e.message)}
simpan('posisi.json',st)}}
// paling banyak satu pesan per jam, kecuali diminta lewat perintah scan/report
async function lapGagal(st,pesan){
if(!process.env.PERINTAH&&Date.now()-(st.lapGagal||0)<JEDA)return;
try{await kirim(`⚠️ SCREENER BERMASALAH\n${pesan}\n\nCek log di GitHub, tab Actions.`);st.lapGagal=Date.now();simpan('posisi.json',st)}
catch(e){console.log('Notifikasi gagal tidak terkirim: '+e.message)}}
(async()=>{
if(!process.env.TG_TOKEN||!process.env.TG_CHAT_ID)throw new Error('TG_TOKEN / TG_CHAT_ID belum diisi');
if(process.env.TES==='true')await kirim('Tes: screener di server sudah tersambung.');
const st=baca('posisi.json',{posisi:[],rekap:{tp1:0,tp2:0,sl:0},slot:0});
// buang catatan strategi lama (dua target) agar statistik hanya LRL
const satu=p=>p.tp1===p.tp2;st.posisi=st.posisi.filter(satu);st.riwayat=(st.riwayat||[]).filter(satu);
await pantau(st);
await perintah(st);
// script dijalankan tiap 5 menit, tetapi scan coin cukup sekali per 15 menit
const slot=Math.floor(Date.now()/9e5);
if(process.env.PERINTAH!=='scan'&&process.env.TES!=='true'&&(process.env.PERINTAH==='report'||st.slot===slot)){simpan('posisi.json',st);tulisDashboard(st);console.log('Hanya pantau, posisi terbuka: '+st.posisi.length);return}
const list=await daftar();
const rows=[];let dipindai=0,gagal=0;
await Promise.all(list.map(async c=>{try{
  const m15=await candle(c,'15m'),h1=await candle(c,'1h');
  if(m15.length<200||h1.length<200||Date.now()-m15.at(-1).t>36e5)return;
  dipindai++;const e=lrl(m15,h1);if(e)rows.push({...e,sym:c.sym,bursa:c.bursa,m15})}catch(e){gagal++;console.log(c.sym+': '+e.message)}}));
console.log(`Dipindai ${dipindai}, gagal ${gagal}`);
if(dipindai&&gagal>list.length/4)await lapGagal(st,`${gagal} dari ${list.length} coin gagal dipindai.`);
if(!dipindai)throw new Error('Tidak ada data yang berhasil dipindai');
let lama={};try{lama=JSON.parse(fs.readFileSync('kirim.json'))}catch{}
const now=Date.now(),baru=rows.filter(r=>!(now-lama[r.sym+r.arah]<JEDA)&&!st.posisi.some(p=>p.sym===r.sym&&p.arah===r.arah));
for(const r of baru){await kirimSinyal(r);lama[r.sym+r.arah]=now;simpan('kirim.json',lama);
  const{sym,bursa,arah,p,sl,tp1,tp2}=r,waktu=Date.now(),trend=r.ch.trend;st.posisi.push({trend,sym,bursa,arah,p,sl,tp1,tp2,waktu,cek:waktu});simpan('posisi.json',st)}
if(!baru.length&&process.env.PERINTAH==='scan'){const jam=new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Makassar',hour:'2-digit',minute:'2-digit'});
  const info={judul:`Scan ${jam} WITA selesai`,isi:`${dipindai} coin dipindai, ${rows.length?'sinyal yang cocok sudah pernah dikirim':'belum ada yang cocok'}.`};
  if(!await kirimGambar(st,info))await kirim(`✅ ${info.judul}\n${info.isi}`)}
st.slot=slot;simpan('posisi.json',st);tulisDashboard(st);simpan('kirim.json',lama);console.log('Sinyal terkirim: '+baru.length);
})().catch(async e=>{console.error(e.message);
await lapGagal(baca('posisi.json',{posisi:[],rekap:{tp1:0,tp2:0,sl:0},slot:0}),'Error: '+e.message);
process.exit(1)});
