"use strict";

const WORKER_URL = (window.FOOD_MAP_CONFIG || {}).WORKER_URL || "";
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const locateBtn = document.getElementById("locateBtn");
const addressBtn = document.getElementById("addressBtn");
const addressInput = document.getElementById("addressInput");

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

function setBusy(busy, message) {
  locateBtn.disabled = busy;
  addressBtn.disabled = busy;
  if (message) statusEl.textContent = message;
}

function formatDistance(m) {
  if (typeof m !== "number") return "";
  return m < 1000 ? `約 ${Math.round(m)} 米` : `約 ${(m / 1000).toFixed(1)} 公里`;
}

function render(data) {
  listEl.innerHTML = "";
  const places = Array.isArray(data.places) ? data.places : [];
  if (!places.length) {
    statusEl.textContent = "附近 1 公里內搵唔到餐廳，試下其他位置。";
    return;
  }
  statusEl.textContent = `搵到 ${places.length} 間餐廳（有評分嘅排先）`;
  for (const p of places) {
    const card = document.createElement("article");
    card.className = "card";

    const title = document.createElement("h2");
    title.textContent = p.name || "（冇名）";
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
    listEl.appendChild(card);
  }
}

async function search(params) {
  if (!WORKER_URL || WORKER_URL.includes("REPLACE-ME")) {
    setBusy(false, "未設定伺服器網址，請先完成部署設定。");
    return;
  }
  setBusy(true, "搜尋中…");
  try {
    const url = `${WORKER_URL.replace(/\/$/, "")}/search?${new URLSearchParams(params)}`;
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

function searchAddress() {
  const address = addressInput.value.trim();
  if (!address) {
    statusEl.textContent = "請先入地址或者地點名。";
    return;
  }
  search({ address });
}
addressBtn.addEventListener("click", searchAddress);
addressInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") searchAddress();
});
