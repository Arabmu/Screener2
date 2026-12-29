// Perintah "pasar", ringkasan pagi 08.00 WITA, dan alarm harga.
const fs=require('fs');
const BN='https://data-api.binance.vision/api/v3/',FILE='alarm.json';
const STABLE=new Set('USDC DAI FDUSD TUSD USDE USDS PYUSD USDD USD1 BUSD FRAX GUSD EURC EUR EURI RLUSD USDG USDF XUSD BFUSD USDP AEUR PAXG XAUT WBTC WBETH'.split(' '));
const MIN_VOLUME=5e6; // USDT per 24 jam, supaya koin sepi tidak masuk daftar naik/turun
async function get(u){const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}
async function kirim(text){
  const r=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({chat_id:process.env.TG_CHAT_ID,text,link_preview_options:{is_disabled:true}})});
  if(!r.ok)throw new Error('Telegram HTTP '+r.status)}
const baca=(f,d)=>{try{return JSON.parse(fs.readFileSync(f))}catch{return d}};
const angka=v=>+(+v).toPrecision(6);
const persen=v=>(v>=0?'+':'')+(+v).toFixed(2)+'%';
const wita=(t,o)=>new Date(t).toLocaleString('id-ID',{timeZone:'Asia/Makassar',...o});
async function kondisiPasar(){
  const semua=(await get(BN+'ticker/24hr')).filter(t=>t.symbol.endsWith('USDT')&&+t.count>0)
    .map(t=>({sym:t.symbol.slice(0,-4),harga:+t.lastPrice,ubah:+t.priceChangePercent,vol:+t.quoteVolume}));
  const utama=['BTC','ETH'].map(s=>semua.find(x=>x.sym===s)).filter(Boolean);
  const urut=semua.filter(x=>x.vol>=MIN_VOLUME&&!STABLE.has(x.sym)).sort((a,b)=>b.ubah-a.ubah);
  const baris=x=>`${x.sym}  ${angka(x.harga)}  (${persen(x.ubah)})`;
  return['📈 KONDISI PASAR (24 jam)',...utama.map(baris),
    '','Naik terbesar:',...urut.filter(x=>x.ubah>0).slice(0,5).map(baris),
    '','Turun terbesar:',...urut.filter(x=>x.ubah<0).slice(-5).reverse().map(baris)].join('\n')}
function ringkasanBerita(){
  const a=(baca('berita.json',{}).arsip||[]).filter(x=>Date.now()-x.waktu<14*36e5).sort((x,y)=>y.waktu-x.waktu).slice(0,6);
  return['📰 BERITA SEMALAM',...(a.length?a.map(x=>`• ${wita(x.waktu,{hour:'2-digit',minute:'2-digit'})} ${x.arti||x.judul}`):['Tidak ada berita penting.'])].join('\n')}
function ringkasanPosisi(){
  const p=baca('posisi.json',{posisi:[]}).posisi||[];
  const baris=x=>{const kini=x.kini||x.p,v=(x.arah==='BUY'?1:-1)*(kini/x.p-1)*100;
    return`${x.arah} ${x.sym}: entry ${angka(x.p)}, kini ${angka(kini)} (${persen(v)}), SL ${angka(x.sl)}, TP ${angka(x.tp1)}`};
  return[`💼 POSISI BERJALAN (${p.length})`,...(p.length?p.slice(-15).map(baris):['Tidak ada.'])].join('\n')}
// "100.000" bisa berarti seratus ribu atau 100 koma nol: pilih yang paling dekat dengan harga sekarang
function bacaHarga(teks,kini){
  const t=teks.replace(/\$/g,'');
  const calon=[t.replace(/,/g,''),t.replace(/\./g,'').replace(',','.'),t.replace(',','.')].map(Number).filter(v=>v>0&&isFinite(v));
  return calon.sort((a,b)=>Math.abs(Math.log(a/kini))-Math.abs(Math.log(b/kini)))[0]}
const BANTUAN='Format alarm:\nalarm BTC 100000  (pasang)\nalarm  (lihat daftar)\nalarm hapus BTC  (hapus)';
async function perintahAlarm(st,kata){
  if(!kata.length)return kirim(st.alarm.length?'⏰ ALARM AKTIF\n'+st.alarm.map(a=>`${a.sym} ${a.naik?'naik ke':'turun ke'} ${a.harga}`).join('\n'):'Belum ada alarm.\n\n'+BANTUAN);
  const koin=s=>(s||'').toUpperCase().replace(/[\/-]?USDT$/,'');
  if(kata[0]==='hapus'){const sym=koin(kata[1]),sebelum=st.alarm.length;
    st.alarm=st.alarm.filter(a=>sym!=='SEMUA'&&a.sym!==sym);
    return kirim(sebelum-st.alarm.length?`Alarm dihapus: ${sebelum-st.alarm.length}`:'Alarm tidak ditemukan.')}
  const sym=koin(kata[0]);
  if(kata.length!==2||!/^[A-Z0-9]{2,15}$/.test(sym))return kirim(BANTUAN);
  let kini;try{kini=+(await get(`${BN}ticker/price?symbol=${sym}USDT`)).price}catch{return kirim(`Harga ${sym}/USDT tidak bisa diambil dari Binance. Cek nama koinnya, lalu coba lagi.`)}
  const harga=bacaHarga(kata[1],kini);
  if(!harga)return kirim(BANTUAN);
  if(st.alarm.length>=20)return kirim('Sudah ada 20 alarm. Hapus sebagian dulu.');
  const naik=harga>=kini;
  if(!st.alarm.some(a=>a.sym===sym&&a.harga===harga))st.alarm.push({sym,harga,naik,cek:Date.now()});
  await kirim(`⏰ Alarm dipasang: ${sym} ${naik?'naik ke':'turun ke'} ${harga}\nHarga sekarang ${angka(kini)}. Dicek tiap 5 menit.`)}
async function cekAlarm(st){
  for(const a of[...st.alarm]){try{
    // candle 1 menit sejak pengecekan terakhir, agar sentuhan sesaat tidak terlewat
    const k=await get(`${BN}klines?symbol=${a.sym}USDT&interval=1m&startTime=${Math.floor(a.cek/6e4)*6e4}&limit=1000`);
    if(!k.length)continue;
    if(k.some(x=>a.naik?+x[2]>=a.harga:+x[3]<=a.harga)){
      await kirim(`🔔 ALARM: ${a.sym} sudah menyentuh ${a.harga}\nHarga sekarang ${angka(k.at(-1)[4])}`);
      st.alarm.splice(st.alarm.indexOf(a),1)}
    else a.cek=+k.at(-1)[0]
  }catch(e){console.log('Alarm '+a.sym+': '+e.message)}}}
(async()=>{
  const st=baca(FILE,{});st.alarm=st.alarm||[];
  const simpan=()=>fs.writeFileSync(FILE,JSON.stringify(st));
  const kata=(process.env.PERINTAH||'').trim().replace(/^\//,'').toLowerCase().split(/\s+/);
  await cekAlarm(st);simpan();
  if(kata[0]==='alarm'){await perintahAlarm(st,kata.slice(1));simpan()}
  if(kata[0]==='pasar'){try{await kirim(await kondisiPasar())}catch(e){await kirim('Data pasar gagal diambil, coba lagi nanti.');throw e}}
  // sekali sehari, pada pengecekan pertama setelah 08.00 WITA (tidak dikirim lagi setelah 12.00)
  const lokal=new Date(Date.now()+8*36e5),hari=lokal.toISOString().slice(0,10),jam=lokal.getUTCHours();
  const jadwal=st.pagi!==hari&&jam>=8&&jam<12;
  if(jadwal||kata[0]==='pagi'){
    let pasar;try{pasar=await kondisiPasar()}catch{pasar='📈 Data pasar gagal diambil.'}
    await kirim([`☀️ RINGKASAN PAGI ${wita(Date.now(),{day:'2-digit',month:'2-digit',year:'numeric'})}`,pasar,ringkasanBerita(),ringkasanPosisi()].join('\n\n').slice(0,4000));
    if(jadwal){st.pagi=hari;simpan()}}
})().catch(e=>{console.error(e.message);process.exit(1)});
