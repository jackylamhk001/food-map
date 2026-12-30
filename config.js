// 部署時填：Cloudflare Worker 嘅網址（唔好加尾斜線）
// 例：https://food-map-api.<你嘅帳戶名>.workers.dev
window.FOOD_MAP_CONFIG = {
  WORKER_URL: "https://food-map-api.jackylamhk001.workers.dev",
  // Google Maps JavaScript API key：Nelson 決定用返同一條 Demo Key，
  // 已知悉放前端即公開嘅風險；等 Lam 俾 key 值填入（唔好自己攞 Worker secret）。
  // 建議喺 Google Cloud 將 key 限制 referrer https://jackylamhk001.github.io/*
  // 未填之前地圖自動用 OpenStreetMap fallback
  MAPS_JS_KEY: ""
};
