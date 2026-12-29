const DEFAULT_SHEET_ID = "1iYyq4ZuZh8U0FsqM98Sndd8XQUPJHZgVxh8tb7PMKt8";
const STORAGE_KEY_SHEET_ID = "breakfast_sheet_id";
const STORAGE_KEY_SHEET_NAME = "breakfast_sheet_name";
const STORAGE_KEY_CACHE = "breakfast_stores_cache";

const DEMO_STORES = [
  {
    name: "美而美早餐（範例）",
    phone: "02-2345-6789",
    items: ["起司蛋餅", "大冰奶", "蘿蔔糕加蛋"],
    photos: [
      "https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?auto=format&fit=crop&w=800&q=80"
    ],
    note: "範例資料：請點右上角 ⚙️ 設定您的 Google 試算表"
  },
  {
    name: "傳統豆漿店（範例）",
    phone: "0912-345-678",
    items: ["燒餅油條", "熱豆漿", "飯糰"],
    photos: [
      "https://images.unsplash.com/photo-1504754524776-8f4f37790ca0?auto=format&fit=crop&w=800&q=80"
    ],
    note: "週一公休，早上 6:00 開賣"
  }
];

let allStores = [];
let currentTab = "breakfast";

const TAB_SHEETS = {
  breakfast: "",
  lunchDinner: "工作表2"
};

const storeListEl = document.getElementById("storeList");
const searchInput = document.getElementById("searchInput");
const statusBanner = document.getElementById("statusBanner");
const refreshBtn = document.getElementById("refreshBtn");
const settingsBtn = document.getElementById("settingsBtn");
const settingsModal = document.getElementById("settingsModal");
const settingsClose = document.getElementById("settingsClose");
const sheetIdInput = document.getElementById("sheetIdInput");
const sheetNameInput = document.getElementById("sheetNameInput");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const demoBtn = document.getElementById("demoBtn");
const lightbox = document.getElementById("lightbox");
const lightboxImg = document.getElementById("lightboxImg");
const lightboxCaption = document.getElementById("lightboxCaption");
const lightboxClose = document.getElementById("lightboxClose");
const lightboxShare = document.getElementById("lightboxShare");
const lightboxCall = document.getElementById("lightboxCall");

function extractSheetId(input) {
  const trimmed = (input || "").trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

function convertDriveImageUrl(url) {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  // 支援 https://drive.google.com/file/d/FILE_ID/view 或 ?id=FILE_ID
  const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) {
    return `https://lh3.googleusercontent.com/d/${fileMatch[1]}`;
  }
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch && trimmed.includes("drive.google.com")) {
    return `https://lh3.googleusercontent.com/d/${idMatch[1]}`;
  }
  return trimmed;
}

function showBanner(msg, isError = false) {
  statusBanner.textContent = msg;
  statusBanner.classList.toggle("error", isError);
  statusBanner.classList.remove("hidden");
}

function hideBanner() {
  statusBanner.classList.add("hidden");
}

function parseGvizResponse(text) {
  const jsonStr = text.substring(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const data = JSON.parse(jsonStr);
  let cols = data.table.cols.map((c) => (c.label || "").trim());
  let rows = data.table.rows || [];

  // 若 Google Sheets 未自動辨識標題列（label 皆為空），檢查第一列是否為標題列（包含「店名」或「電話」等關鍵字）
  if (cols.every((c) => !c) && rows.length > 0) {
    const firstRowLabels = rows[0].c.map((cell) => (cell && cell.v != null ? String(cell.v).trim() : ""));
    const isHeaderRow = firstRowLabels.some((label) =>
      ["店名", "名稱", "電話", "常點", "菜單", "點餐", "name", "phone"].some((k) => label.includes(k))
    );
    if (isHeaderRow) {
      cols = firstRowLabels;
      rows = rows.slice(1);
    }
  }

  const findIdx = (keywords) =>
    cols.findIndex((label) => keywords.some((k) => label.includes(k)));

  const nameIdx = findIdx(["店名", "名稱", "name", "Name"]);
  const phoneIdx = findIdx(["電話", "手機", "phone", "Phone"]);
  const itemsIdx = findIdx(["常點", "品項", "推薦", "items", "Items"]);
  const photoIdx = findIdx(["菜單", "照片", "圖片", "photo", "Photo"]);
  const noteIdx = findIdx(["備註", "說明", "note", "Note"]);
  const orderIdx = findIdx(["點餐", "連結", "LINE", "line", "order", "url", "link"]);

  return rows
    .map((row) => {
      const getVal = (idx) => (idx >= 0 && row.c[idx] && row.c[idx].v != null ? String(row.c[idx].v).trim() : "");
      const name = getVal(nameIdx !== -1 ? nameIdx : 0);
      if (!name) return null;

      const phone = getVal(phoneIdx !== -1 ? phoneIdx : 1);
      const rawItems = getVal(itemsIdx !== -1 ? itemsIdx : 2);
      const rawPhotos = getVal(photoIdx !== -1 ? photoIdx : 3);
      const note = getVal(noteIdx !== -1 ? noteIdx : 4);
      const rawOrderLinks = getVal(orderIdx !== -1 ? orderIdx : 5);

      const items = rawItems
        .split(/[,、\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const photos = rawPhotos
        .split(/[,\n\s]+/)
        .map(convertDriveImageUrl)
        .filter(Boolean);

      const orderLinks = rawOrderLinks
        .split(/[,\n\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s));

      return { name, phone, items, photos, note, orderLinks };
    })
    .filter(Boolean);
}

async function fetchStores() {
  const sheetId = localStorage.getItem(STORAGE_KEY_SHEET_ID) || DEFAULT_SHEET_ID;
  const customSheetName = localStorage.getItem(STORAGE_KEY_SHEET_NAME);
  const sheetName = currentTab === "lunchDinner" ? TAB_SHEETS.lunchDinner : customSheetName;
  const cacheKey = `${STORAGE_KEY_CACHE}_${currentTab}`;

  if (!sheetId) {
    allStores = DEMO_STORES;
    showBanner("目前顯示範例資料。請點右上角 ⚙️ 貼上您的 Google 試算表網址。");
    renderStores(allStores);
    return;
  }

  showBanner("正在從 Google 雲端載入最新菜單...");
  let url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:json&_=${Date.now()}`;
  if (sheetName) {
    url += `&sheet=${encodeURIComponent(sheetName)}`;
  }

  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const stores = parseGvizResponse(text);
    allStores = stores;
    localStorage.setItem(cacheKey, JSON.stringify(stores));
    hideBanner();
    renderStores(allStores);
  } catch (err) {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      allStores = JSON.parse(cached);
      showBanner("無法連線至雲端，已顯示上次快取資料。", true);
      renderStores(allStores);
    } else {
      showBanner("讀取試算表失敗，請確認試算表 ID 正確且已開啟「知道連結的使用者均可檢視」。", true);
      renderStores([]);
    }
  }
}

function isClosedToday(note) {
  if (!note) return false;
  const today = new Date().getDay(); // 0=日, 1=一, ..., 6=六
  const dayChars = ["日", "一", "二", "三", "四", "五", "六"];
  const todayChar = dayChars[today];

  const regex = /(?:週|星期|禮拜)([一二三四五六日天、,，及和\s]+)(?:公休|店休|休息)/g;
  let match;
  while ((match = regex.exec(note)) !== null) {
    const daysStr = match[1];
    if (daysStr.includes(todayChar) || (today === 0 && daysStr.includes("天"))) {
      return true;
    }
  }
  return false;
}

function renderStores(stores) {
  const keyword = (searchInput.value || "").trim().toLowerCase();
  const filtered = stores.filter((s) => {
    if (!keyword) return true;
    return (
      s.name.toLowerCase().includes(keyword) ||
      s.items.some((i) => i.toLowerCase().includes(keyword)) ||
      (s.note && s.note.toLowerCase().includes(keyword))
    );
  });

  if (filtered.length === 0) {
    storeListEl.innerHTML = `<div class="empty-state">找不到符合的店家資料 🍽️</div>`;
    return;
  }

  const sorted = [...filtered].sort((a, b) => {
    const aClosed = isClosedToday(a.note) ? 1 : 0;
    const bClosed = isClosedToday(b.note) ? 1 : 0;
    return aClosed - bClosed;
  });

  storeListEl.innerHTML = sorted
    .map((store) => {
      const closedToday = isClosedToday(store.note);
      return `
      <article class="store-card${closedToday ? " closed-today" : ""}">
        <div class="store-header">
          <div>
            <h2 class="store-name">${escapeHtml(store.name)}</h2>
            ${closedToday ? `<span class="closed-badge">⚠️ 今日公休</span>` : ""}
          </div>
          <div class="action-links">
            ${
              store.phone
                ? `<a class="phone-btn" href="tel:${escapeHtml(store.phone)}">📞 ${escapeHtml(store.phone)}</a>`
                : ""
            }
            ${
              store.orderLinks && store.orderLinks.length
                ? store.orderLinks
                    .map((link) => {
                      const isLine = /line\.me|lin\.ee/i.test(link);
                      return `<a class="${isLine ? "line-btn" : "order-btn"}" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${isLine ? "💬 官方 LINE" : "🛒 線上點餐"}</a>`;
                    })
                    .join("")
                : ""
            }
          </div>
        </div>
        ${store.note ? `<p class="store-note">${escapeHtml(store.note)}</p>` : ""}
        ${
          store.items.length
            ? `<div class="section-label">常點品項</div>
               <div class="tags">${store.items.map((item) => `<span class="tag">${escapeHtml(item)}</span>`).join("")}</div>`
            : ""
        }
        ${
          store.photos.length
            ? `<div class="section-label">菜單照片（點擊放大）</div>
               <div class="menu-photos">
                 ${store.photos
                   .map(
                     (photo, idx) =>
                       `<img class="menu-thumb" src="${escapeHtml(photo)}" alt="${escapeHtml(store.name)} 菜單 ${idx + 1}" loading="lazy" data-caption="${escapeHtml(store.name)}" data-phone="${escapeHtml(store.phone || "")}" />`
                   )
                   .join("")}
               </div>`
            : ""
        }
      </article>
    `;
    })
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Event Listeners
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    if (tab === currentTab) return;
    currentTab = tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const isActive = b.dataset.tab === currentTab;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", String(isActive));
    });
    fetchStores();
  });
});

searchInput.addEventListener("input", () => renderStores(allStores));
refreshBtn.addEventListener("click", fetchStores);

settingsBtn.addEventListener("click", () => {
  sheetIdInput.value = localStorage.getItem(STORAGE_KEY_SHEET_ID) || "";
  sheetNameInput.value = localStorage.getItem(STORAGE_KEY_SHEET_NAME) || "";
  settingsModal.classList.remove("hidden");
});

settingsClose.addEventListener("click", () => settingsModal.classList.add("hidden"));

saveSettingsBtn.addEventListener("click", () => {
  const id = extractSheetId(sheetIdInput.value);
  const name = sheetNameInput.value.trim();
  if (id) {
    localStorage.setItem(STORAGE_KEY_SHEET_ID, id);
  } else {
    localStorage.removeItem(STORAGE_KEY_SHEET_ID);
  }
  if (name) {
    localStorage.setItem(STORAGE_KEY_SHEET_NAME, name);
  } else {
    localStorage.removeItem(STORAGE_KEY_SHEET_NAME);
  }
  settingsModal.classList.add("hidden");
  fetchStores();
});

demoBtn.addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY_SHEET_ID);
  localStorage.removeItem(STORAGE_KEY_SHEET_NAME);
  settingsModal.classList.add("hidden");
  fetchStores();
});

storeListEl.addEventListener("click", (e) => {
  const img = e.target.closest(".menu-thumb");
  if (!img) return;
  const storeName = img.dataset.caption || "";
  const phone = img.dataset.phone || "";
  lightboxImg.src = img.src;
  lightboxCaption.textContent = phone ? `${storeName}  📞 ${phone}` : storeName;
  lightboxShare.dataset.name = storeName;
  lightboxShare.dataset.phone = phone;
  if (phone) {
    lightboxCall.href = `tel:${phone}`;
    lightboxCall.textContent = `📞 撥打 ${phone}`;
    lightboxCall.classList.remove("hidden");
  } else {
    lightboxCall.classList.add("hidden");
  }
  lightbox.classList.remove("hidden");
});

lightboxClose.addEventListener("click", () => lightbox.classList.add("hidden"));
lightbox.addEventListener("click", (e) => {
  if (e.target === lightbox) lightbox.classList.add("hidden");
});

async function createLabeledImageBlob(imgUrl, storeName, phone) {
  const res = await fetch(imgUrl);
  if (!res.ok) throw new Error("Fetch failed");
  const origBlob = await res.blob();

  try {
    const objUrl = URL.createObjectURL(origBlob);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = objUrl;
    });
    URL.revokeObjectURL(objUrl);

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const headerH = Math.max(56, Math.round(w * 0.08));
    const fontSize = Math.max(22, Math.round(headerH * 0.45));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h + headerH;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, headerH);
    ctx.fillStyle = "#1f2937";
    ctx.font = `bold ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", sans-serif`;
    ctx.textBaseline = "middle";
    const label = phone ? `${storeName}   📞 ${phone}` : storeName;
    ctx.fillText(label, Math.round(headerH * 0.35), Math.round(headerH / 2), w - Math.round(headerH * 0.7));

    ctx.drawImage(img, 0, headerH, w, h);

    const labeledBlob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92)
    );
    return labeledBlob || origBlob;
  } catch (e) {
    return origBlob;
  }
}

lightboxShare.addEventListener("click", async () => {
  const imgUrl = lightboxImg.src;
  const storeName = lightboxShare.dataset.name || "菜單";
  const phone = lightboxShare.dataset.phone || "";
  const shareText = phone ? `${storeName}\n📞 ${phone}` : storeName;
  if (!imgUrl) return;

  lightboxShare.disabled = true;
  lightboxShare.textContent = "⏳ 準備圖片中...";

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareText).catch(() => {});
    }
    const blob = await createLabeledImageBlob(imgUrl, storeName, phone);
    const safePhone = phone ? `_${phone}` : "";
    const file = new File([blob], `${storeName}${safePhone}_菜單.jpg`, { type: blob.type || "image/jpeg" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: `${storeName} 菜單`,
        text: shareText
      });
      return;
    }
    throw new Error("File share not supported");
  } catch (err) {
    if (err && err.name === "AbortError") return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${storeName} 菜單`,
          text: shareText,
          url: imgUrl
        });
      } catch (e) {
        // 使用者取消分享
      }
    } else {
      alert("您的瀏覽器不支援一鍵分享，請長按圖片儲存或複製連結。");
    }
  } finally {
    lightboxShare.disabled = false;
    lightboxShare.textContent = "📤 分享圖片";
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

fetchStores();
