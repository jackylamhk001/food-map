"use strict";
const WORKER_URL=(window.FOOD_MAP_CONFIG||{}).WORKER_URL||"";
const $=id=>document.getElementById(id);
const statusEl=$("status"),listEl=$("list"),locateBtn=$("locateBtn"),addressBtn=$("addressBtn"),addressInput=$("addressInput");
const countBtns=[...document.querySelectorAll("[data-count]")];
let selectedCount=40,sortMode="rating",allPlaces=[],viewPlaces=[],selectedIndex=-1;
let center={lat:22.3193,lng:114.1694},placing=false,stepM=100,map=null,centerMarker=null,placeMarkers=[],placeCards=[];
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});

// ---------- 地圖：MapLibre + OSM 連續圖磚 ----------
function centerPinEl(label){const d=document.createElement("div");d.className="centerPin";d.textContent=label;return d;}
function initMap(){
  if(typeof maplibregl==="undefined"){$("map").textContent="地圖載入唔到（OpenStreetMap 後備地圖未能載入），仍可用定位／地址搜尋。";return;}
  map=new maplibregl.Map({container:"map",center:[center.lng,center.lat],zoom:15,minZoom:10,maxZoom:18,
    attributionControl:{compact:true},
    style:{version:8,sources:{osm:{type:"raster",tiles:["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],tileSize:256,attribution:"© OpenStreetMap contributors"}},
    layers:[{id:"osm",type:"raster",source:"osm"}]}});
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),"top-right");
  centerMarker=new maplibregl.Marker({element:centerPinEl("◎"),anchor:"bottom"}).setLngLat([center.lng,center.lat]).addTo(map);
  // 輕撳（移動≤8px）：放點模式針跳去嗰點；一般模式撳空白清選中
  let down=null;
  map.getCanvas().addEventListener("pointerdown",e=>{down={x:e.clientX,y:e.clientY};});
  map.getCanvas().addEventListener("pointerup",e=>{
    if(!down)return;const moved=Math.hypot(e.clientX-down.x,e.clientY-down.y);down=null;
    if(moved>8)return;
    if(e.target.closest&&e.target.closest(".restPin"))return;
    if(placing){
      const r=map.getCanvas().getBoundingClientRect();
      const ll=map.unproject([e.clientX-r.left,e.clientY-r.top]);
      map.easeTo({center:ll,duration:250});
    }else clearSelection();
  });
}
initMap();

function setCenter(lat,lng,zoom){
  center={lat,lng};
  if(centerMarker)centerMarker.setLngLat([lng,lat]);
  if(map)map.easeTo({center:[lng,lat],zoom:zoom??15,duration:350});
}
function clearSelection(){
  selectedIndex=-1;
  placeCards.forEach(c=>c.classList.remove("highlight"));
  placeMarkers.forEach(m=>m&&m.el.classList.remove("selected"));
}
function selectPlace(i,scrollCard){
  selectedIndex=i;
  placeCards.forEach((c,j)=>c.classList.toggle("highlight",j===i));
  placeMarkers.forEach((m,j)=>m&&m.el.classList.toggle("selected",j===i));
  const p=viewPlaces[i];
  if(map&&p&&typeof p.lat==="number")map.easeTo({center:[p.lng,p.lat],zoom:17,duration:350});
  if(scrollCard&&placeCards[i])placeCards[i].scrollIntoView({behavior:"smooth",block:"center"});
}

// ---------- 放點模式 ----------
function setPlacing(on){
  placing=on;
  $("placePanel").classList.toggle("on",on);
  $("placePin").classList.toggle("on",on);
  if(centerMarker)centerMarker.getElement().style.visibility=on?"hidden":"visible";
  if(on&&map){/* 保留畫面縮放，針正中心：唔郁地圖 */}
}
$("placeBtn").addEventListener("click",()=>setPlacing(true));
$("cancelPlace").addEventListener("click",()=>setPlacing(false));
$("returnBtn").addEventListener("click",()=>{if(map)map.easeTo({center:[center.lng,center.lat],zoom:15,duration:350});});
$("zoomIn").addEventListener("click",()=>map&&map.zoomTo(Math.min(18,Math.round(map.getZoom())+1)));
$("zoomOut").addEventListener("click",()=>map&&map.zoomTo(Math.max(10,Math.round(map.getZoom())-1)));
document.querySelectorAll("[data-step]").forEach(b=>b.addEventListener("click",()=>{
  stepM=parseInt(b.dataset.step,10);
  document.querySelectorAll("[data-step]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
}));
document.querySelectorAll("[data-dir]").forEach(b=>b.addEventListener("click",()=>{
  if(!map)return;const c=map.getCenter();
  const dLat=stepM/111320,dLng=stepM/(111320*Math.cos(c.lat*Math.PI/180));
  const d={n:[dLat,0],s:[-dLat,0],e:[0,dLng],w:[0,-dLng]}[b.dataset.dir];
  map.easeTo({center:[c.lng+d[1],c.lat+d[0]],duration:200});
}));
$("confirmBtn").addEventListener("click",()=>{
  if(!map)return;const c=map.getCenter();
  center={lat:c.lat,lng:c.lng};
  if(centerMarker)centerMarker.setLngLat([c.lng,c.lat]);
  setPlacing(false);
  search({lat:c.lat,lng:c.lng},{keepView:true});
});

// ---------- 資料整理：菜式／價位由現有欄位推斷，標明推斷 ----------
const CUISINES=[["日本","日式"],["壽司","日式"],["拉麵","日式"],["泰國","泰式"],["韓國","韓式"],["中式","中式"],["粵菜","中式"],["川菜","中式"],["意大利","意式"],["披薩","意式"],["法國","法式"],["美國","美式"],["漢堡","美式"],["海鮮","海鮮"],["咖啡","咖啡店"],["烘焙","烘焙"],["甜品","甜品"],["雪糕","甜品"],["酒吧","酒吧"],["快餐","快餐"],["三文治","快餐"],["素食","素食"],["印度","印度菜"],["越南","越南菜"],["墨西哥","墨西哥菜"],["餐廳","其他"]];
function derive(p){
  const intro=p.intro||"";
  const priceMatch=intro.match(/價錢：(平|中等|較貴|貴)/);
  const price=priceMatch?priceMatch[1]:"未有價錢資料";
  let cuisine="其他";
  for(const[k,v]of CUISINES){if(intro.includes(k)||(p.name||"").includes(k)){cuisine=v;break;}}
  const cleanIntro=intro.replace(/ ?· ?價錢：(平|中等|較貴|貴)/,"").trim();
  return{...p,cuisine,price,cleanIntro};
}
function sortedFiltered(){
  let arr=allPlaces.filter(p=>
    (!$("cuisineFilter").value||p.cuisine===$("cuisineFilter").value)&&
    (!$("priceFilter").value||p.price===$("priceFilter").value));
  const by={rating:(a,b)=>((b.rating??-1)-(a.rating??-1))||((a.distanceM??1e9)-(b.distanceM??1e9)),
    reviews:(a,b)=>((b.ratingCount??-1)-(a.ratingCount??-1))||((b.rating??-1)-(a.rating??-1)),
    distance:(a,b)=>(a.distanceM??1e9)-(b.distanceM??1e9)};
  return arr.sort(by[sortMode]);
}
function formatDistance(m){return typeof m!=="number"?"":m<1000?`約 ${Math.round(m)} 米`:`約 ${(m/1000).toFixed(1)} 公里`;}
function googleMapsUrl(p){
  const q=encodeURIComponent([p.name,p.address].filter(Boolean).join(" "));
  let url=`https://www.google.com/maps/search/?api=1&query=${q}`;
  if(p.id)url+=`&query_place_id=${encodeURIComponent(p.id)}`;
  return url;
}
function renderList(){
  viewPlaces=sortedFiltered();
  const scrollY=window.scrollY;
  listEl.innerHTML="";placeCards=[];
  placeMarkers.forEach(m=>m&&m.marker.remove());placeMarkers=[];
  selectedIndex=-1;
  const title=$("listTitle");
  title.style.display="block";
  title.textContent=`附近餐廳（${viewPlaces.length} 間）`;
  $("controls").classList.add("on");
  if(!viewPlaces.length){listEl.innerHTML='<p class="hint">篩選後冇餐廳，試下放寬篩選。</p>';window.scrollTo(0,scrollY);return;}
  viewPlaces.forEach((p,i)=>{
    const card=document.createElement("article");card.className="card";
    const h=document.createElement("h2");h.textContent=`${i+1}. ${p.name||"（冇名）"}`;card.appendChild(h);
    const meta=document.createElement("div");meta.className="meta";
    const rating=typeof p.rating==="number"?`★ ${p.rating.toFixed(1)}${p.ratingCount?`（${p.ratingCount} 則評論）`:""}`:"未有評分";
    meta.textContent=[`${p.cuisine}（推斷）`,rating,formatDistance(p.distanceM),p.price].filter(Boolean).join(" · ");
    card.appendChild(meta);
    if(p.address){const a=document.createElement("div");a.className="addr";a.textContent=p.address;card.appendChild(a);}
    const det=document.createElement("div");det.className="detail";
    if(p.cleanIntro){const t=document.createElement("div");t.className="intro";t.textContent=p.cleanIntro;det.appendChild(t);}
    if(p.openingHours){const t=document.createElement("div");t.textContent="營業時間："+p.openingHours;det.appendChild(t);}
    const links=document.createElement("div");links.className="links";
    const nav=document.createElement("a");nav.className="gmap";nav.href=googleMapsUrl(p);nav.target="_blank";nav.rel="noopener";nav.textContent="導航（Google 地圖）↗";
    nav.addEventListener("click",e=>e.stopPropagation());links.appendChild(nav);
    const src=document.createElement("a");src.className="gmap";src.href=googleMapsUrl(p);src.target="_blank";src.rel="noopener";src.textContent="來源：Google Places ↗";
    src.addEventListener("click",e=>e.stopPropagation());links.appendChild(src);
    det.appendChild(links);card.appendChild(det);
    card.addEventListener("click",()=>{selectPlace(i,false);$("mapWrap").scrollIntoView({behavior:"smooth",block:"center"});});
    listEl.appendChild(card);placeCards.push(card);
    // 地圖 pin 編號＝列表序號
    if(map&&typeof p.lat==="number"&&typeof p.lng==="number"){
      const el=document.createElement("div");el.className="restPin";el.textContent=String(i+1);
      el.addEventListener("click",e=>{e.stopPropagation();selectPlace(i,true);});
      const marker=new maplibregl.Marker({element:el,anchor:"center"}).setLngLat([p.lng,p.lat]).addTo(map);
      placeMarkers.push({marker,el});
    }else placeMarkers.push(null);
  });
  window.scrollTo(0,scrollY);
}
function refreshCuisineOptions(){
  const sel=$("cuisineFilter"),cur=sel.value;
  const set=[...new Set(allPlaces.map(p=>p.cuisine))].sort();
  sel.innerHTML='<option value="">全部菜式</option>'+set.map(c=>`<option value="${c}">${c}</option>`).join("");
  if(set.includes(cur))sel.value=cur;
}
document.querySelectorAll("[data-sort]").forEach(b=>b.addEventListener("click",()=>{
  sortMode=b.dataset.sort;
  document.querySelectorAll("[data-sort]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
  renderList();
}));
$("cuisineFilter").addEventListener("change",renderList);
$("priceFilter").addEventListener("change",renderList);
countBtns.forEach(btn=>btn.addEventListener("click",()=>{
  selectedCount=parseInt(btn.dataset.count,10);
  countBtns.forEach(b=>b.setAttribute("aria-pressed",String(b===btn)));
}));

// ---------- 搜尋：唔閃版唔跳頂，失敗保留舊結果 ----------
function setBusy(busy,message,isError){
  locateBtn.disabled=busy;addressBtn.disabled=busy;countBtns.forEach(b=>b.disabled=busy);
  if(message){statusEl.textContent=message;statusEl.classList.toggle("error",!!isError);}
}
async function search(params,opts={}){
  if(!WORKER_URL||WORKER_URL.includes("REPLACE-ME")){setBusy(false,"未設定伺服器網址，請先完成部署設定。",true);return;}
  setBusy(true,"搜尋中…");
  try{
    const url=`${WORKER_URL.replace(/\/$/,"")}/search?${new URLSearchParams({...params,count:selectedCount})}`;
    const res=await fetch(url);
    const data=await res.json().catch(()=>({}));
    if(!res.ok){setBusy(false,(data.error||"暫時未能搜尋，請稍後再試。")+(allPlaces.length?"（已保留上次結果）":""),true);return;}
    setBusy(false);
    allPlaces=(Array.isArray(data.places)?data.places:[]).map(derive);
    if(data.center&&typeof data.center.lat==="number"){
      center={lat:data.center.lat,lng:data.center.lng};
      if(centerMarker)centerMarker.setLngLat([center.lng,center.lat]);
      if(map&&!opts.keepView)map.easeTo({center:[center.lng,center.lat],zoom:15,duration:350});
    }
    refreshCuisineOptions();renderList();
    statusEl.textContent=allPlaces.length?`搵到 ${allPlaces.length} 間餐廳（1 公里內）`:"附近 1 公里內搵唔到餐廳，試下其他位置。";
    statusEl.classList.remove("error");
  }catch(e){
    setBusy(false,"連唔到伺服器，請檢查網絡再試。"+(allPlaces.length?"（已保留上次結果）":""),true);
  }
}
locateBtn.addEventListener("click",()=>{
  if(!navigator.geolocation){statusEl.textContent="呢部裝置唔支援定位，請入地址搜尋。";return;}
  setBusy(true,"取得定位中…");
  navigator.geolocation.getCurrentPosition(
    pos=>search({lat:pos.coords.latitude,lng:pos.coords.longitude}),
    ()=>setBusy(false,"定位失敗或未批准，請入地址搜尋。",true),
    {enableHighAccuracy:true,timeout:15000,maximumAge:60000});
});

// ---------- 輸入解析：座標 / Google Maps 連結 / Plus Code / 地址 ----------
function validLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function parseCoords(text) {
  const t = text.trim().replace(/^[\(（]\s*/, "").replace(/\s*[\)）]$/, "");
  const m = t.match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,，\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  return validLatLng(lat, lng) ? { lat, lng } : null;
}

function parseGoogleMapsUrl(text) {
  if (!/google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(text)) return null;
  const patterns = [
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,          // place 座標
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,               // 地圖中心
    /[?&](?:q|query|center|ll)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (validLatLng(lat, lng)) return { lat, lng };
    }
  }
  return "unparsed";
}

// Open Location Code（Plus Code）解碼，只支援完整碼（例如 7PJP8Q7X+2M）
const OLC_ALPHABET = "23456789CFGHJMPQRVWX";
function decodePlusCode(code) {
  const clean = code.toUpperCase().replace(/0/g, "");
  const plus = clean.indexOf("+");
  if (plus < 0) return null;
  const digits = clean.replace("+", "");
  if (![...digits].every((c) => OLC_ALPHABET.includes(c))) return null;
  if (plus < 8) return "short"; // 短碼要配合地區名，唔喺度估
  if (digits.length < 8) return null;
  const pairRes = [20, 1, 0.05, 0.0025, 0.000125];
  let lat = -90;
  let lng = -180;
  let latRes = 0;
  let lngRes = 0;
  const pairCount = Math.min(5, Math.floor(digits.length / 2));
  for (let i = 0; i < pairCount; i++) {
    latRes = pairRes[i];
    lngRes = pairRes[i];
    lat += OLC_ALPHABET.indexOf(digits[i * 2]) * latRes;
    lng += OLC_ALPHABET.indexOf(digits[i * 2 + 1]) * lngRes;
  }
  // 第 11 位之後係格仔細分
  let rows = 5;
  let cols = 4;
  for (let i = 10; i < digits.length; i++) {
    latRes /= rows;
    lngRes /= cols;
    const v = OLC_ALPHABET.indexOf(digits[i]);
    lat += Math.floor(v / cols) * latRes;
    lng += (v % cols) * lngRes;
  }
  return { lat: lat + latRes / 2, lng: lng + lngRes / 2 };
}

function searchInput() {
  const text = addressInput.value.trim();
  if (!text) {
    statusEl.textContent = "請先入地址、座標、Google Maps 連結或者 Plus Code。";
    return;
  }
  const coords = parseCoords(text);
  if (coords) {
    search(coords);
    return;
  }
  const fromUrl = parseGoogleMapsUrl(text);
  if (fromUrl && fromUrl !== "unparsed") {
    search(fromUrl);
    return;
  }
  if (fromUrl === "unparsed") {
    statusEl.textContent = "呢條 Google Maps 連結入面搵唔到座標（短連結要先喺瀏覽器開一次，複製完整網址再貼）。輸入已保留。";
    return;
  }
  if (/^[23456789CFGHJMPQRVWX]{2,}\+/i.test(text.replace(/\s+/g, ""))) {
    const decoded = decodePlusCode(text.replace(/\s+/g, ""));
    if (decoded === "short") {
      statusEl.textContent = "呢個係 Plus Code 短碼，要加埋地區名先定位到；請改用完整 Plus Code、地址或者座標。輸入已保留。";
      return;
    }
    if (decoded) {
      search(decoded);
      return;
    }
    statusEl.textContent = "Plus Code 格式唔正確，請檢查後再試。輸入已保留。";
    return;
  }
  search({ address: text });
}
addressBtn.addEventListener("click", searchInput);
addressInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") searchInput();
});
