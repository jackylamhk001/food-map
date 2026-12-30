"use strict";

const WORKER_URL = (window.FOOD_MAP_CONFIG || {}).WORKER_URL || "";
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const locateBtn = document.getElementById("locateBtn");
const addressBtn = document.getElementById("addressBtn");
const addressInput = document.getElementById("addressInput");
const countBtns = [...document.querySelectorAll("[data-count]")];
let selectedCount = 40;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// ---------- 地圖 ----------
// 有 MAPS_JS_KEY 就用 Google Maps JavaScript API 嵌入；
// 未填 key 就自動 fallback Leaflet + OpenStreetMap，功能一樣。
const MAPS_JS_KEY = (window.FOOD_MAP_CONFIG || {}).MAPS_JS_KEY || "";
const DEFAULT_CENTER = { lat: 22.3193, lng: 114.1694 }; // 尖沙咀
let mapKind = null; // "google" | "leaflet"
let map = null;
let centerMarker = null;
let infoWindow = null;
let placeMarkers = []; // { open(), remove() } 包裝，兩種地圖共用
let placeCards = [];
let pendingCenter = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = resolve;
    el.onerror = reject;
    document.head.appendChild(el);
  });
}

async function initMap() {
  if (MAPS_JS_KEY) {
    try {
      await loadScript(
        "https://maps.googleapis.com/maps/api/js?key=" +
        encodeURIComponent(MAPS_JS_KEY) + "&language=zh-Hant&region=HK"
      );
      initGoogleMap();
      return;
    } catch (e) { /* 載入失敗跌落 OSM fallback */ }
  }
  try {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(css);
    await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");
    initLeafletMap();
  } catch (e) {
    document.getElementById("map").textContent = "地圖載入唔到，仍可用定位／地址搜尋。";
  }
}

function onCenterMoved(lat, lng) {
  search({ lat, lng });
}

function initGoogleMap() {
  mapKind = "google";
  map = new google.maps.Map(document.getElementById("map"), {
    center: DEFAULT_CENTER,
    zoom: 15,
    mapTypeControl: false,
    streetViewControl: false
  });
  infoWindow = new google.maps.InfoWindow();
  centerMarker = new google.maps.Marker({
    map,
    position: DEFAULT_CENTER,
    draggable: true,
    title: "搜尋中心（可拖動）"
  });
  centerMarker.addListener("dragend", () => {
    const p = centerMarker.getPosition();
    onCenterMoved(p.lat(), p.lng());
  });
  map.addListener("click", (e) => {
    centerMarker.setPosition(e.latLng);
    onCenterMoved(e.latLng.lat(), e.latLng.lng());
  });
  if (pendingCenter) setCenter(pendingCenter.lat, pendingCenter.lng);
}

function initLeafletMap() {
  mapKind = "leaflet";
  map = L.map("map").setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 15);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap contributors"
  }).addTo(map);
  centerMarker = L.marker([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], { draggable: true })
    .addTo(map)
    .bindPopup("搜尋中心（可拖動）");
  centerMarker.on("dragend", () => {
    const p = centerMarker.getLatLng();
    onCenterMoved(p.lat, p.lng);
  });
  map.on("click", (e) => {
    centerMarker.setLatLng(e.latlng);
    onCenterMoved(e.latlng.lat, e.latlng.lng);
  });
  if (pendingCenter) setCenter(pendingCenter.lat, pendingCenter.lng);
}

function setCenter(lat, lng) {
  pendingCenter = { lat, lng };
  if (!map) return;
  if (mapKind === "google") {
    map.setCenter({ lat, lng });
    if (map.getZoom() < 15) map.setZoom(15);
    centerMarker.setPosition({ lat, lng });
  } else {
    map.setView([lat, lng], Math.max(map.getZoom(), 15));
    centerMarker.setLatLng([lat, lng]);
  }
}

function panToPlace(lat, lng) {
  if (!map) return;
  if (mapKind === "google") map.panTo({ lat, lng });
  else map.panTo([lat, lng]);
}

function clearMarkers() {
  for (const m of placeMarkers) if (m) m.remove();
  placeMarkers = [];
}

function addPlaceMarker(p, i) {
  if (!map || typeof p.lat !== "number" || typeof p.lng !== "number") return null;
  const popup = document.createElement("div");
  const name = document.createElement("b");
  name.textContent = p.name || "（冇名）";
  popup.appendChild(name);
  popup.appendChild(document.createElement("br"));
  const a = document.createElement("a");
  a.href = googleMapsUrl(p);
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = "喺 Google 地圖開啟 ↗";
  popup.appendChild(a);

  if (mapKind === "google") {
    const marker = new google.maps.Marker({
      map,
      position: { lat: p.lat, lng: p.lng },
      label: { text: String(i + 1), color: "#fff", fontSize: "12px", fontWeight: "700" },
      title: p.name || ""
    });
    const open = () => { infoWindow.setContent(popup); infoWindow.open(map, marker); };
    marker.addListener("click", () => { highlight(i, true); open(); });
    return { open, remove: () => marker.setMap(null) };
  }
  const icon = L.divIcon({
    className: "",
    html: `<div class="numIcon">${i + 1}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  });
  const marker = L.marker([p.lat, p.lng], { icon }).addTo(map).bindPopup(popup);
  marker.on("click", () => highlight(i, true));
  return { open: () => marker.openPopup(), remove: () => marker.remove() };
}

function highlight(index, scroll) {
  placeCards.forEach((c, i) => c.classList.toggle("highlight", i === index));
  if (scroll && placeCards[index]) {
    placeCards[index].scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

initMap();

// ---------- 介面 ----------
function setBusy(busy, message) {
  locateBtn.disabled = busy;
  addressBtn.disabled = busy;
  countBtns.forEach((b) => { b.disabled = busy; });
  if (message) statusEl.textContent = message;
}

countBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    selectedCount = parseInt(btn.dataset.count, 10);
    countBtns.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
  });
});

function formatDistance(m) {
  if (typeof m !== "number") return "";
  return m < 1000 ? `約 ${Math.round(m)} 米` : `約 ${(m / 1000).toFixed(1)} 公里`;
}

function googleMapsUrl(p) {
  const q = encodeURIComponent([p.name, p.address].filter(Boolean).join(" "));
  let url = `https://www.google.com/maps/search/?api=1&query=${q}`;
  if (p.id) url += `&query_place_id=${encodeURIComponent(p.id)}`;
  return url;
}

function render(data) {
  listEl.innerHTML = "";
  placeCards = [];
  clearMarkers();
  const places = Array.isArray(data.places) ? data.places : [];
  if (data.center && typeof data.center.lat === "number") {
    setCenter(data.center.lat, data.center.lng);
  }
  if (!places.length) {
    statusEl.textContent = "附近 1 公里內搵唔到餐廳，試下其他位置。";
    return;
  }
  const requested = data.requestedCount || selectedCount;
  statusEl.textContent = places.length < requested
    ? `搵到 ${places.length} 間餐廳（1 公里內得咁多，有評分嘅排先）`
    : `搵到 ${places.length} 間餐廳（有評分嘅排先）`;

  places.forEach((p, i) => {
    const card = document.createElement("article");
    card.className = "card";

    const title = document.createElement("h2");
    title.textContent = `${i + 1}. ${p.name || "（冇名）"}`;
    card.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "meta";
    const rating = typeof p.rating === "number"
      ? `★ ${p.rating.toFixed(1)}${p.ratingCount ? `（${p.ratingCount} 則評分）` : ""}`
      : "未有評分";
    meta.textContent = [rating, formatDistance(p.distanceM)].filter(Boolean).join(" · ");
    card.appendChild(meta);

    if (p.intro) {
      const intro = document.createElement("div");
      intro.className = "intro";
      intro.textContent = p.intro;
      card.appendChild(intro);
    }
    if (p.address) {
      const addr = document.createElement("div");
      addr.className = "addr";
      addr.textContent = p.address;
      card.appendChild(addr);
    }
    const link = document.createElement("a");
    link.className = "gmap";
    link.href = googleMapsUrl(p);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "喺 Google 地圖開啟 ↗";
    link.addEventListener("click", (e) => e.stopPropagation());
    card.appendChild(link);

    card.addEventListener("click", () => {
      highlight(i, false);
      if (map && typeof p.lat === "number") {
        panToPlace(p.lat, p.lng);
        if (placeMarkers[i]) placeMarkers[i].open();
        document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
    listEl.appendChild(card);
    placeCards.push(card);

    placeMarkers.push(addPlaceMarker(p, i));
  });
}

async function search(params) {
  if (!WORKER_URL || WORKER_URL.includes("REPLACE-ME")) {
    setBusy(false, "未設定伺服器網址，請先完成部署設定。");
    return;
  }
  setBusy(true, "搜尋中…");
  try {
    const url = `${WORKER_URL.replace(/\/$/, "")}/search?${new URLSearchParams({ ...params, count: selectedCount })}`;
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false, data.error || "暫時未能搜尋，請稍後再試。");
      return;
    }
    setBusy(false);
    render(data);
  } catch (e) {
    setBusy(false, "連唔到伺服器，請檢查網絡再試。");
  }
}

locateBtn.addEventListener("click", () => {
  if (!navigator.geolocation) {
    statusEl.textContent = "呢部裝置唔支援定位，請入地址搜尋。";
    return;
  }
  setBusy(true, "取得定位中…");
  navigator.geolocation.getCurrentPosition(
    (pos) => search({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
    () => setBusy(false, "定位失敗或未批准，請入地址搜尋。"),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
  );
});

// ---------- 輸入解析：座標 / Google Maps 連結 / Plus Code / 地址 ----------
function validLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function parseCoords(text) {
  const m = text.match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,，\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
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
