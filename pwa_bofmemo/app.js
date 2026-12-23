if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((registration) => {
        console.log("Service Worker registered: ", registration);
        registration.onupdatefound = () => {
          const installingWorker = registration.installing;
          if (installingWorker) {
            installingWorker.onstatechange = () => {
              if (installingWorker.state === "installed") {
                if (navigator.serviceWorker.controller) {
                  // New content is available, show a notification to the user.
                  if (confirm("新しいバージョンがあります。更新しますか？")) {
                    window.location.reload();
                  }
                }
              }
            };
          }
        };
      })
      .catch((error) => {
        console.log("Service Worker registration failed: ", error);
      });
  });
}

const actionButton = document.getElementById("action-button");
const exportButton = document.getElementById("export-button");
const sendButton = document.getElementById("send-button");
const statusDot = document.getElementById("connection-status-dot");
const settingsButton = document.getElementById("settings-button");
const settingsPopup = document.getElementById("settings-popup");
const cancelSettingsButton = document.getElementById("cancel-settings");
const settingsForm = document.getElementById("settings-form");
const serverUrlInput = document.getElementById("server-url-input");
const pasteUrlBtn = document.getElementById("paste-url-btn");
const scanQrBtn = document.getElementById("scan-qr-btn");
const testConnectionBtn = document.getElementById("test-connection-btn");
const qrReaderContainer = document.getElementById("qr-reader-container");
const qrVideo = document.getElementById("qr-video");
const stopQrBtn = document.getElementById("stop-qr-btn");
const toastElement = document.getElementById("toast");
const connectionDiagnostic = document.getElementById("connection-diagnostic");
const connectionDiagnosticTitle = document.getElementById("connection-diagnostic-title");
const connectionDiagnosticReason = document.getElementById("connection-diagnostic-reason");
const connectionDiagnosticHints = document.getElementById("connection-diagnostic-hints");
const openHealthUrlLink = document.getElementById("open-health-url-link");


const memoPopup = document.getElementById("memo-popup");
// const memoPopupTitle = memoPopup.querySelector('h2');
const cancelMemoButton = document.getElementById("cancel-memo");
const memoListElement = document.getElementById("memo-list");
const memoForm = document.getElementById("memo-form");
const memoTitleInput = document.getElementById("memo-title");
const memoBodyTextarea = document.getElementById("memo-body");
const memoTimestampInput = document.getElementById("memo-timestamp");
const memoCategoryRadioGroup = document.getElementById("memo-category-radio");

let deleteMode = false;
let selectedMemoIds = new Set();
let expandedAdjustMemoIds = new Set();
let currentEditingMemoId = null;
let currentGpsLocation = "";
let qrStream = null;
let qrScanInterval = null;

let openSwipedItem = null;
let isSwiping = false;

function closeOpenSwipe() {
  if (openSwipedItem) {
    openSwipedItem.style.transition = "transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)";
    openSwipedItem.style.transform = "translateX(0px)";
    openSwipedItem = null;
  }
}

const DEFAULT_SERVER_URL = "http://expenditure.local:3000";
const STORAGE_KEY_SERVER_URL = "expenditure_server_url";


let currentFilterCategory = "all";
const categoryFilterBar = document.getElementById("category-filter-bar");
const filterTabs = document.querySelectorAll(".filter-tab");

const CATEGORY_EXPENDITURE = 0;
const NUMBER_TOKEN_PATTERN = "(?<![\\d,.])(\\d{1,3}(?:,\\d{3})+|\\d+)(?!\\d|,\\d)";

function normalizeCategory(category) {
  if (Number.isInteger(category)) {
    return category;
  }
  const parsed = parseInt(category, 10);
  return Number.isNaN(parsed) ? CATEGORY_EXPENDITURE : parsed;
}

function isExpenditureCategory(category) {
  return normalizeCategory(category) === CATEGORY_EXPENDITURE;
}

function normalizeAmountSearchText(text) {
  return text
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/，/g, ",")
    .replace(/：/g, ":")
    .replace(/／/g, "/")
    .replace(/－/g, "-")
    .replace(/．/g, ".");
}

function parseMatchedAmount(rawNumberText) {
  const digits = rawNumberText.replace(/,/g, "");
  const value = parseInt(digits, 10);
  return Number.isNaN(value) ? null : value;
}

function maskNonAmountPatterns(text) {
  const nonAmountPatterns = [
    /https?:\/\/\S+/g,
    /(?<![\d,])\d+(?:[\/\-]\d+)+(?![\d,])/g,
    /\d{4}年(?:\d{1,2}月)?(?:\d{1,2}日)?/g,
    /\d{1,2}月(?:\d{1,2}日)?/g,
    /\d{1,2}:\d{2}(?::\d{2})?/g,
    /\d{1,2}時(?:\d{1,2}分)?/g,
    /(?<![\d,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)+(?![\d,])/g,
    /(?<![\d,])(?:\d{1,3}(?:,\d{3})+|\d+)\s*(?:個|本|枚|人|回|件|点|箱|袋|缶|杯|皿|食|泊|日|週|週間|ヶ月|か月|カ月|ヵ月|年|時間|分|秒|%|％|番|号|階|丁目|つ|台|足|着|冊|切れ|玉|パック|セット)/g,
    /(?<![\d,])(?:\d{1,3}(?:,\d{3})+|\d+)\s*(?:kcal|cal|kg|mg|ml|mL|km|cm|mm|GB|MB|KB|TB|cc|Hz|g|L|l|m|F|W|V|A)(?![A-Za-z\d])/g,
    /(?<![\d,])(?:[A-Za-z]+(?:\d+[A-Za-z]*)+|(?:\d{1,3}(?:,\d{3})+|\d+)(?:[A-Za-z]+\d*)+)/g,
  ];
  let masked = text;
  for (const pattern of nonAmountPatterns) {
    masked = masked.replace(pattern, (m) => " ".repeat(m.length));
  }
  return masked;
}

function findAmountMatch(body, category) {
  if (!isExpenditureCategory(category) || typeof body !== "string") {
    return null;
  }
  const normalized = normalizeAmountSearchText(body);
  if (!normalized.trim()) {
    return null;
  }

  // 1. 本文全体が数値のみ（メインユースケース）
  const wholeRegex = new RegExp(`^\\s*${NUMBER_TOKEN_PATTERN}\\s*$`);
  const wholeMatch = normalized.match(wholeRegex);
  if (wholeMatch) {
    const raw = wholeMatch[1];
    const start = normalized.indexOf(raw);
    const amount = parseMatchedAmount(raw);
    if (amount !== null) {
      return { amount, start, end: start + raw.length, raw: body.slice(start, start + raw.length) };
    }
  }

  // 2. 明示的な金額表記（¥ / ￥ / \ / 円）
  const explicitRegex = new RegExp(
    `(?:[¥￥\\\\]\\s*${NUMBER_TOKEN_PATTERN}|${NUMBER_TOKEN_PATTERN}\\s*円)`,
  );
  const explicitMatch = normalized.match(explicitRegex);
  if (explicitMatch) {
    const raw = explicitMatch[1] ?? explicitMatch[2];
    const start = explicitMatch.index + explicitMatch[0].indexOf(raw);
    const amount = parseMatchedAmount(raw);
    if (amount !== null) {
      return { amount, start, end: start + raw.length, raw: body.slice(start, start + raw.length) };
    }
  }

  // 3. 独立した行が数値のみ
  const lineRegex = new RegExp(`(?:^|\\r?\\n)[ \\t]*${NUMBER_TOKEN_PATTERN}[ \\t]*(?=\\r?\\n|$)`);
  const lineMatch = normalized.match(lineRegex);
  if (lineMatch) {
    const raw = lineMatch[1];
    const start = lineMatch.index + lineMatch[0].indexOf(raw);
    const amount = parseMatchedAmount(raw);
    if (amount !== null) {
      return { amount, start, end: start + raw.length, raw: body.slice(start, start + raw.length) };
    }
  }

  // 4. フォールバック: 日付・時刻・URL・小数・数量・英字隣接を除外した最初の単独数値
  const masked = maskNonAmountPatterns(normalized);
  const fallbackRegex = new RegExp(NUMBER_TOKEN_PATTERN);
  const fallbackMatch = masked.match(fallbackRegex);
  if (fallbackMatch) {
    const raw = fallbackMatch[1];
    const start = fallbackMatch.index;
    const amount = parseMatchedAmount(raw);
    if (amount !== null) {
      return { amount, start, end: start + raw.length, raw: body.slice(start, start + raw.length) };
    }
  }

  return null;
}

function extractMemoAmount(body, category) {
  const match = findAmountMatch(body, category);
  return match ? match.amount : null;
}

function adjustMemoBodyAmount(body, category, delta) {
  const match = findAmountMatch(body, category);
  if (!match) {
    return body;
  }
  const nextAmount = Math.max(0, match.amount + delta);
  const hasComma = match.raw.includes(",") || match.raw.includes("，");
  const formatted = hasComma ? nextAmount.toLocaleString("en-US") : String(nextAmount);
  return body.slice(0, match.start) + formatted + body.slice(match.end);
}

function getCategoryIcon(category) {
  switch (category) {
    case 0:
      return "payments";
    case 1:
      return "task_alt";
    case 2:
      return "shopping_cart";
    case 3:
      return "edit_note";
    default:
      return "edit_note";
  }
}

function formatShortDate(timestamp) {
  if (!timestamp) return "";
  const d = new Date(timestamp);
  const now = new Date();
  const m = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  const h = d.getHours().toString().padStart(2, "0");
  const min = d.getMinutes().toString().padStart(2, "0");
  if (d.getFullYear() === now.getFullYear()) {
    return `${m}/${day} ${h}:${min}`;
  }
  const y = d.getFullYear().toString().slice(-2);
  return `${y}/${m}/${day} ${h}:${min}`;
}

function updateBodyInputMode(category) {
  switch (category) {
    case 0:
      memoBodyTextarea.setAttribute("inputmode", "decimal");
      break;
    default:
      memoBodyTextarea.removeAttribute("inputmode");
  }
}

function updateFilterBadges(allMemos) {
  const counts = { all: 0, 0: 0, 1: 0, 2: 0, 3: 0 };
  allMemos.forEach((memo) => {
    // 未チェック（未消化）のアイテムをカウント
    if (!selectedMemoIds.has(memo.id)) {
      counts.all++;
      const cat = Number(memo.category ?? 0);
      if (counts[cat] !== undefined) {
        counts[cat]++;
      }
    }
  });

  filterTabs.forEach((tab) => {
    const cat = tab.dataset.category;
    const badge = tab.querySelector(".tab-badge");
    const count = counts[cat] ?? 0;
    if (count > 0) {
      tab.classList.add("has-items");
      if (badge) {
        badge.textContent = count;
        badge.classList.add("visible");
      }
    } else {
      tab.classList.remove("has-items");
      if (badge) {
        badge.textContent = "";
        badge.classList.remove("visible");
      }
    }
  });
}

async function renderMemoList() {
  const allMemos = await getMemos(); // Fetch memos from IndexedDB
  allMemos.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)); // 日付の降順にソート

  updateFilterBadges(allMemos);

  memoListElement.innerHTML = "";

  if (allMemos.length === 0) {
    memoListElement.innerHTML =
      '<p class="empty-memo-msg">メモがありません。新しいメモを作成してみましょう。</p>';
    actionButton.innerHTML = '<span class="material-icons">add</span>';
    deleteMode = false;
    actionButton.classList.remove("delete-mode");
    return;
  }

  const displayedMemos =
    currentFilterCategory === "all"
      ? allMemos.slice().sort((a, b) => {
          const catA = Number.isInteger(a.category)
            ? a.category
            : parseInt(a.category, 10) || 0;
          const catB = Number.isInteger(b.category)
            ? b.category
            : parseInt(b.category, 10) || 0;
          if (catA !== catB) {
            return catA - catB;
          }
          return new Date(b.timestamp) - new Date(a.timestamp);
        })
      : allMemos.filter(
          (memo) =>
            Number(memo.category ?? 0) === parseInt(currentFilterCategory, 10),
        );

  if (displayedMemos.length === 0) {
    const categoryNames = {
      0: "支出",
      1: "ToDo",
      2: "買い物",
      3: "メモ",
    };
    const catName = categoryNames[currentFilterCategory] || "該当";
    memoListElement.innerHTML = `<p class="empty-memo-msg">${catName}のメモはありません。</p>`;
    updateActionButton();
    return;
  }

  let lastCategory = null;
  displayedMemos.forEach((memo) => {
    const listItem = document.createElement("li");
    listItem.classList.add("memo-item");
    const categoryIndex = normalizeCategory(memo.category);
    listItem.classList.add(`category-${categoryIndex}`);

    if (
      currentFilterCategory === "all" &&
      lastCategory !== null &&
      lastCategory !== categoryIndex
    ) {
      listItem.classList.add("category-gap");
    }
    lastCategory = categoryIndex;

    if (selectedMemoIds.has(memo.id)) {
      listItem.classList.add("selected-for-delete");
    }

    const firstAmount = extractMemoAmount(memo.body, categoryIndex);
    const isExpanded = expandedAdjustMemoIds.has(memo.id);

    listItem.innerHTML = `
      <div class="memo-swipe-action-wrapper">
        <button type="button" class="memo-swipe-delete-btn" data-id="${memo.id}" title="削除">
          <span class="material-icons">delete</span>
          <span>削除</span>
        </button>
      </div>
      <div class="memo-item-body">
        <div class="memo-item-main">
          <input type="checkbox" data-id="${memo.id}" ${selectedMemoIds.has(memo.id) ? "checked" : ""}>
          <div class="memo-item-content" data-id="${memo.id}">
            <div class="memo-item-header-row">
              <span class="material-icons category-icon">${getCategoryIcon(categoryIndex)}</span>
              <h3 class="memo-title">${memo.title}</h3>
              <div class="memo-item-header-right">
                ${
                  firstAmount !== null
                    ? `
                  <button type="button" class="memo-amount-badge ${isExpanded ? "active" : ""}" data-id="${memo.id}" title="タップで金額を微調整">
                    <span>¥${firstAmount.toLocaleString()}</span>
                    <span class="material-icons amount-expand-icon">${isExpanded ? "expand_less" : "expand_more"}</span>
                  </button>
                `
                    : ""
                }
                ${
                  memo.gps
                    ? `<button type="button" data-gps="${memo.gps}" class="open-map-button" title="マップを開く"><span class="material-icons">place</span></button>`
                    : ""
                }
              </div>
            </div>
            <div class="memo-item-sub-row">
              <p class="memo-body-preview">${memo.body || ""}</p>
              <span class="memo-timestamp">${formatShortDate(memo.timestamp)}</span>
            </div>
          </div>
        </div>
        ${
          firstAmount !== null
            ? `
        <div class="memo-item-adjust ${isExpanded ? "expanded" : ""}" id="adjust-panel-${memo.id}">
          <div class="memo-adjust-inner">
            <span class="memo-adjust-current">¥${firstAmount.toLocaleString()}</span>
            <div class="memo-btn-row">
              <button type="button" class="adjust-btn" data-id="${memo.id}" data-delta="-1000">-1,000</button>
              <button type="button" class="adjust-btn" data-id="${memo.id}" data-delta="-100">-100</button>
              <button type="button" class="adjust-btn" data-id="${memo.id}" data-delta="+100">+100</button>
              <button type="button" class="adjust-btn" data-id="${memo.id}" data-delta="+1000">+1,000</button>
            </div>
          </div>
        </div>
        `
            : ""
        }
      </div>
    `;
    memoListElement.appendChild(listItem);
  });

  // Add event listeners for map buttons and checkboxes after rendering
  document.querySelectorAll(".open-map-button").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation(); // Prevent listItem click event
      const btn = event.target.closest(".open-map-button");
      const gps = btn.dataset.gps;
      if (gps) {
        window.open(
          `https://www.google.com/maps/search/?api=1&query=${gps}`,
          "_blank",
        );
      }
    });
  });

  // 金額バッジタップによる微調整アコーディオンのトグル展開
  document.querySelectorAll(".memo-amount-badge").forEach((badge) => {
    badge.addEventListener("click", (event) => {
      event.stopPropagation(); // 編集モーダルが開くのを防止
      const id = badge.dataset.id;
      const panel = document.getElementById(`adjust-panel-${id}`);
      const icon = badge.querySelector(".amount-expand-icon");
      if (expandedAdjustMemoIds.has(id)) {
        expandedAdjustMemoIds.delete(id);
        badge.classList.remove("active");
        if (panel) panel.classList.remove("expanded");
        if (icon) icon.textContent = "expand_more";
      } else {
        expandedAdjustMemoIds.add(id);
        badge.classList.add("active");
        if (panel) panel.classList.add("expanded");
        if (icon) icon.textContent = "expand_less";
      }
    });
  });

  document
    .querySelectorAll('.memo-item input[type="checkbox"]')
    .forEach((checkbox) => {
      checkbox.addEventListener("change", (event) => {
        event.stopPropagation(); // Prevent listItem click event
        const id = event.target.dataset.id;
        const listItem = event.target.closest(".memo-item");
        if (event.target.checked) {
          selectedMemoIds.add(id);
          listItem.classList.add("selected-for-delete");
        } else {
          selectedMemoIds.delete(id);
          listItem.classList.remove("selected-for-delete");
        }
        updateActionButton();
        getMemos().then(updateFilterBadges);
      });
    });

  document.querySelectorAll(".adjust-btn").forEach((btn) => {
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      const button = event.target.closest(".adjust-btn");
      const id = button.dataset.id;
      const delta = parseInt(button.dataset.delta, 10);
      const memo = await getMemoById(id);
      if (memo && isExpenditureCategory(memo.category)) {
        const updatedBody = adjustMemoBodyAmount(memo.body, memo.category, delta);
        if (updatedBody !== memo.body) {
          memo.body = updatedBody;
          await updateMemo(memo);
          renderMemoList();
        }
      }
    });
  });

  // スワイプ削除ボタンのイベント登録
  document.querySelectorAll(".memo-swipe-delete-btn").forEach((btn) => {
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      const id = btn.dataset.id;
      const memoItem = btn.closest(".memo-item");
      if (!memoItem || !id) return;

      // 削除アニメーション（高さを縮めてフェードアウト）
      memoItem.classList.add("deleting");
      openSwipedItem = null;

      setTimeout(async () => {
        await deleteMemo(id);
        expandedAdjustMemoIds.delete(id);
        selectedMemoIds.delete(id);
        updateActionButton();
        await renderMemoList();
      }, 250);
    });
  });

  // スワイプジェスチャーの登録（Pointer Events）
  document.querySelectorAll(".memo-item").forEach((memoItem) => {
    const itemBody = memoItem.querySelector(".memo-item-body");
    if (!itemBody) return;

    let startX = 0;
    let startY = 0;
    let currentX = 0;
    let isDragging = false;
    let hasMoved = false;
    let startOffset = 0;

    const onPointerDown = (e) => {
      // ボタンやチェックボックス、入力要素の操作時はスワイプ開始しない
      if (e.target.closest("button, input, a, .adjust-btn, .memo-swipe-delete-btn")) {
        return;
      }

      // 他のアイテムが開いていたら閉じる
      if (openSwipedItem && openSwipedItem !== itemBody) {
        closeOpenSwipe();
      }

      startX = e.clientX;
      startY = e.clientY;
      currentX = e.clientX;
      isDragging = true;
      hasMoved = false;
      startOffset = openSwipedItem === itemBody ? -80 : 0;
      itemBody.style.transition = "none";
    };

    const onPointerMove = (e) => {
      if (!isDragging) return;
      currentX = e.clientX;
      const dx = currentX - startX;
      const dy = e.clientY - startY;

      // 縦スクロールと判定されたらスワイプをキャンセル
      if (!hasMoved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        isDragging = false;
        itemBody.style.transition = "transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)";
        itemBody.style.transform = openSwipedItem === itemBody ? "translateX(-80px)" : "translateX(0px)";
        return;
      }

      if (Math.abs(dx) > 5) {
        hasMoved = true;
      }

      if (hasMoved) {
        let targetX = startOffset + dx;
        // 右方向への移動は制限（最大0px）
        if (targetX > 0) {
          targetX = 0;
        }
        // -80pxを超える左への引っ張りには抵抗をつける
        if (targetX < -80) {
          const excess = targetX - (-80);
          targetX = -80 + excess * 0.25;
        }
        itemBody.style.transform = `translateX(${targetX}px)`;
      }
    };

    const onPointerUp = () => {
      if (!isDragging) return;
      isDragging = false;
      itemBody.style.transition = "transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)";

      if (hasMoved) {
        isSwiping = true;
        setTimeout(() => {
          isSwiping = false;
        }, 120);

        const dx = currentX - startX;
        if (startOffset === 0) {
          // 閉じた状態から左へスワイプ
          if (dx < -35) {
            itemBody.style.transform = "translateX(-80px)";
            openSwipedItem = itemBody;
          } else {
            itemBody.style.transform = "translateX(0px)";
            openSwipedItem = null;
          }
        } else {
          // 開いた状態から右へ戻すスワイプ
          if (dx > 25) {
            itemBody.style.transform = "translateX(0px)";
            openSwipedItem = null;
          } else {
            itemBody.style.transform = "translateX(-80px)";
            openSwipedItem = itemBody;
          }
        }
      } else {
        // 移動がなかった場合、元の状態を維持
        itemBody.style.transform = openSwipedItem === itemBody ? "translateX(-80px)" : "translateX(0px)";
      }
    };

    itemBody.addEventListener("pointerdown", onPointerDown);
    itemBody.addEventListener("pointermove", onPointerMove);
    itemBody.addEventListener("pointerup", onPointerUp);
    itemBody.addEventListener("pointercancel", onPointerUp);
  });

  document.querySelectorAll(".memo-item-content").forEach((contentDiv) => {
    contentDiv.addEventListener("click", async (event) => {
      // 金額バッジやマップボタンのクリック時は編集モーダルを開かない
      if (event.target.closest(".memo-amount-badge, .open-map-button")) {
        return;
      }
      // スワイプ直後なら編集モーダルを開かない
      if (isSwiping) {
        return;
      }
      // スワイプオープン状態のアイテムをタップした時は、編集を開かずに閉じる
      const itemBody = contentDiv.closest(".memo-item-body");
      if (openSwipedItem === itemBody) {
        closeOpenSwipe();
        return;
      }
      // 他のアイテムが開いている場合も閉じるだけで編集モーダルは開かない
      if (openSwipedItem) {
        closeOpenSwipe();
        return;
      }
      const id = event.target.closest(".memo-item-content").dataset.id;
      currentEditingMemoId = id;
      const memoToEdit = await getMemoById(id);
      if (memoToEdit) {
        // memoPopupTitle.textContent = 'メモ編集';
        memoTitleInput.value = memoToEdit.title;
        // Set category for editing
        const categoryRadio = document.getElementById(
          `category-${memoToEdit.category}`,
        );
        if (categoryRadio) {
          categoryRadio.checked = true;
        }
        updateBodyInputMode(memoToEdit.category);
        memoBodyTextarea.value = memoToEdit.body;
        // Set timestamp for editing
        const date = new Date(memoToEdit.timestamp);
        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, "0");
        const day = date.getDate().toString().padStart(2, "0");
        const hours = date.getHours().toString().padStart(2, "0");
        const minutes = date.getMinutes().toString().padStart(2, "0");
        memoTimestampInput.value = `${year}-${month}-${day}T${hours}:${minutes}`;
        memoPopup.classList.add("visible");
      }
    });
  });

  updateActionButton();
}

function updateActionButton() {
  if (selectedMemoIds.size > 0) {
    actionButton.innerHTML = '<span class="material-icons">delete</span>';
    actionButton.classList.add("delete-mode");
    deleteMode = true;
  } else {
    actionButton.innerHTML = '<span class="material-icons">add</span>';
    actionButton.classList.remove("delete-mode");
    deleteMode = false;
  }
}

async function requestLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject("Geolocation is not supported by your browser");
    } else {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          currentGpsLocation = `${latitude},${longitude}`;
          resolve(currentGpsLocation);
        },
        (error) => {
          console.error("GPS location error:", error);
          currentGpsLocation = "";
          // Don't reject, just resolve with empty string so the app can continue
          resolve("");
        },
      );
    }
  });
}

actionButton.addEventListener("click", async () => {
  if (deleteMode) {
    if (confirm(`選択した ${selectedMemoIds.size} 件のメモを削除しますか？`)) {
      for (const id of selectedMemoIds) {
        await deleteMemo(id);
        expandedAdjustMemoIds.delete(id);
      }
      selectedMemoIds.clear();
      renderMemoList();
    }
  } else {
    currentEditingMemoId = null; // Reset for new memo
    // memoPopupTitle.textContent = '新規メモ';
    memoForm.reset();
    // Set current datetime as default for new memo
    const now = new Date();
    const year = now.getFullYear();
    const month = (now.getMonth() + 1).toString().padStart(2, "0");
    const day = now.getDate().toString().padStart(2, "0");
    const hours = now.getHours().toString().padStart(2, "0");
    const minutes = now.getMinutes().toString().padStart(2, "0");
    memoTimestampInput.value = `${year}-${month}-${day}T${hours}:${minutes}`;
    updateBodyInputMode(0); // デフォルトのカテゴリ0(金額)にリセット
    memoPopup.classList.add("visible");
    // Request location when opening the popup for a new memo
    requestLocation();
  }
});

cancelMemoButton.addEventListener("click", () => {
  memoPopup.classList.remove("visible");
  memoForm.reset();
  currentEditingMemoId = null;
});

memoPopup.addEventListener("click", (event) => {
  if (event.target === memoPopup) {
    memoPopup.classList.remove("visible");
    memoForm.reset();
    currentEditingMemoId = null;
  }
});

memoForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const selectedCategory = memoCategoryRadioGroup.querySelector(
    'input[name="memo-category"]:checked',
  );
  const memoData = {
    category: parseInt(selectedCategory ? selectedCategory.value : "0"),
    title: memoTitleInput.value,
    body: memoBodyTextarea.value,
    timestamp: new Date(memoTimestampInput.value),
  };

  if (currentEditingMemoId) {
    const existingMemo = await getMemoById(currentEditingMemoId);
    if (!isExpenditureCategory(memoData.category)) {
      expandedAdjustMemoIds.delete(currentEditingMemoId);
    }
    await updateMemo({ ...existingMemo, ...memoData });
  } else {
    await addMemo({
      ...memoData,
      id: crypto.randomUUID(),
      gps: currentGpsLocation,
    });
  }

  renderMemoList();
  memoPopup.classList.remove("visible");
  memoForm.reset();
  currentEditingMemoId = null;
  currentGpsLocation = ""; // Reset after use
});

memoCategoryRadioGroup.addEventListener("change", (event) => {
  if (event.target.name === "memo-category") {
    updateBodyInputMode(parseInt(event.target.value, 10));
  }
});

exportButton.addEventListener("click", async () => {
  const allMemos = await getMemos();
  const memos = allMemos.filter(
    (memo) => isExpenditureCategory(memo.category)
  );
  if (memos.length === 0) {
    alert("エクスポート対象（金額）のメモがありません。");
    return;
  }

  const exportData = memos.map((memo) => {
    const date = new Date(memo.timestamp);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");

    // 本文から金額を抽出
    const amount = extractMemoAmount(memo.body, memo.category) ?? 0;

    return {
      date: `${yyyy}-${mm}-${dd}`,
      note: memo.title,
      amount: amount,
    };
  });

  const jsonString = JSON.stringify(exportData, null, 2);

  try {
    await navigator.clipboard.writeText(jsonString);
    showToast("クリップボードにコピーしました！", "success");
  } catch (err) {
    console.error("Failed to copy: ", err);
    showToast("コピーに失敗しました。", "error");
  }
});

// Toast notification helper
function showToast(message, type = "info", duration = 3000) {
  if (!toastElement) return;
  toastElement.textContent = message;
  toastElement.className = `toast show ${type}`;
  setTimeout(() => {
    toastElement.classList.remove("show");
  }, duration);
}

// Server URL helper
function getServerUrl() {
  return localStorage.getItem(STORAGE_KEY_SERVER_URL) || DEFAULT_SERVER_URL;
}

function normalizeServerUrl(url) {
  let cleanUrl = url.trim().replace(/\/+$/, "");
  if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
    cleanUrl = `http://${cleanUrl}`;
  }
  return cleanUrl;
}

function getSafeHttpUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
  } catch (e) {
    // 不正なURLは無視する
  }
  return null;
}

function setServerUrl(url) {
  const cleanUrl = normalizeServerUrl(url);
  localStorage.setItem(STORAGE_KEY_SERVER_URL, cleanUrl);
  return cleanUrl;
}

function hideConnectionDiagnostic() {
  if (connectionDiagnostic) {
    connectionDiagnostic.classList.add("hidden");
  }
  if (openHealthUrlLink) {
    openHealthUrlLink.href = "#";
  }
}

function buildDiagnosticDetails({ endpoint, reason, isTimeout, isHttps, httpStatus }) {
  if (httpStatus !== null) {
    return {
      title: `サーバーからエラー応答がありました (HTTP ${httpStatus})`,
      reasonText: `接続先: ${endpoint}`,
      hints: [
        {
          text: "ExpenditureBook 本体やリバースプロキシ（Zoraxy 等）が正常に稼働しているか確認してください",
          emphasis: true,
        },
        {
          text: "接続先 URL や転送先ポート設定に誤りがないか確認してください",
          emphasis: false,
        },
        {
          text: "下のボタンからブラウザで直接開き、応答内容を確認してください",
          emphasis: false,
        },
      ],
    };
  }

  if (isTimeout) {
    return {
      title: "接続がタイムアウトしました",
      reasonText: `詳細: ${reason}`,
      hints: [
        {
          text: "サーバーマシンが起動しているか、Tailscale / LAN に接続できているか確認してください",
          emphasis: true,
        },
        {
          text: "接続先 URL（ホスト名・ポート番号）が正しいか確認してください",
          emphasis: false,
        },
        {
          text: "ファイアウォールやリバースプロキシが通信をブロックしていないか確認してください",
          emphasis: false,
        },
      ],
    };
  }

  if (isHttps) {
    return {
      title: "サーバーに接続できませんでした",
      reasonText: `詳細: ${reason}`,
      hints: [
        {
          text: "HTTPS 証明書の期限切れや更新失敗（リバースプロキシ等）が起きていないか確認してください",
          emphasis: true,
        },
        {
          text: "下のボタンからブラウザで直接開き、セキュリティ警告が出ないか確認してください",
          emphasis: false,
        },
        {
          text: "サーバーの起動状態・Tailscale 接続・URL に誤りがないか確認してください",
          emphasis: false,
        },
      ],
    };
  }

  return {
    title: "サーバーに接続できませんでした",
    reasonText: `詳細: ${reason}`,
    hints: [
      {
        text: "HTTPS ページから HTTP 接続先への通信がブラウザにブロックされていないか確認してください",
        emphasis: true,
      },
      {
        text: "サーバーの起動状態・Tailscale 接続・URL に誤りがないか確認してください",
        emphasis: false,
      },
      {
        text: "下のボタンからブラウザで直接開き、エラー内容を確認してください",
        emphasis: false,
      },
    ],
  };
}

function showConnectionDiagnostic({
  endpoint,
  reason,
  isTimeout = false,
  isHttps = false,
  httpStatus = null,
}) {
  if (!connectionDiagnostic) return;

  const { title, reasonText, hints } = buildDiagnosticDetails({
    endpoint,
    reason,
    isTimeout,
    isHttps,
    httpStatus,
  });

  if (connectionDiagnosticTitle) {
    connectionDiagnosticTitle.textContent = title;
  }
  if (connectionDiagnosticReason) {
    connectionDiagnosticReason.textContent = reasonText;
  }
  if (connectionDiagnosticHints) {
    const items = hints.map((hint) => {
      const li = document.createElement("li");
      li.textContent = hint.text;
      if (hint.emphasis) {
        li.className = "hint-emphasis";
      }
      return li;
    });
    connectionDiagnosticHints.replaceChildren(...items);
  }
  if (openHealthUrlLink) {
    const safeUrl = getSafeHttpUrl(endpoint);
    if (safeUrl) {
      openHealthUrlLink.href = safeUrl;
      openHealthUrlLink.classList.remove("hidden");
    } else {
      openHealthUrlLink.href = "#";
      openHealthUrlLink.classList.add("hidden");
    }
  }

  connectionDiagnostic.classList.remove("hidden");
}

// --- Connection & Health Check Management ---
let connectionState = "offline"; // 'offline' | 'checking' | 'online' | 'queued'
let healthCheckTimer = null;
let isSending = false;

function updateConnectionStatus(newState) {
  connectionState = newState;
  if (!statusDot) return;

  statusDot.className = `status-dot ${newState}`;

  if (newState === "online") {
    sendButton.title = "ExpenditureBookへ直接送信 (接続完了)";
  } else if (newState === "queued") {
    sendButton.title = "接続待機中 (マシン起動後に自動送信)";
  } else if (newState === "checking") {
    sendButton.title = "接続確認中...";
  } else {
    sendButton.title = "ExpenditureBookへ直接送信 (未接続 - タップで起動時自動送信を予約)";
  }
}

async function checkHealth({ silent = true } = {}) {
  const serverUrl = getServerUrl();
  const endpoint = `${serverUrl}/api/health`;

  if (connectionState !== "queued") {
    updateConnectionStatus("checking");
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const res = await fetch(endpoint, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const wasQueued = connectionState === "queued";
      updateConnectionStatus("online");
      if (wasQueued) {
        showToast("⚡ マシン接続を確認しました！支出データを自動送信します...", "info", 3000);
        executeSendExpenditures();
      }
      return true;
    } else {
      if (connectionState !== "queued") {
        updateConnectionStatus("offline");
      }
      return false;
    }
  } catch (err) {
    if (connectionState !== "queued") {
      updateConnectionStatus("offline");
    }
    return false;
  }
}

function scheduleHealthCheck() {
  if (healthCheckTimer) clearTimeout(healthCheckTimer);

  // 画面が非表示の時はポーリングを停止して省電力
  if (document.hidden) return;

  // 状態に応じたインターバル (queued: 2秒, offline/checking: 3秒, online: 30秒)
  let nextInterval = 30000;
  if (connectionState === "queued") {
    nextInterval = 2000;
  } else if (connectionState === "offline" || connectionState === "checking") {
    nextInterval = 3000;
  }

  healthCheckTimer = setTimeout(async () => {
    await checkHealth();
    scheduleHealthCheck();
  }, nextInterval);
}

// 画面復帰時の自動再開
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    checkHealth().finally(() => {
      scheduleHealthCheck();
    });
  } else {
    if (healthCheckTimer) clearTimeout(healthCheckTimer);
  }
});

// 支出送信本体処理
async function executeSendExpenditures() {
  if (isSending) return;
  isSending = true;

  const allMemos = await getMemos();
  const memos = allMemos.filter(
    (memo) => isExpenditureCategory(memo.category)
  );
  if (memos.length === 0) {
    showToast("送信対象（金額）のメモがありません。", "error");
    isSending = false;
    updateConnectionStatus("online");
    return;
  }

  const exportData = memos.map((memo) => {
    const date = new Date(memo.timestamp);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");

    // 本文から金額を抽出
    const amount = extractMemoAmount(memo.body, memo.category) ?? 0;

    return {
      date: `${yyyy}-${mm}-${dd}`,
      note: memo.title,
      amount: amount,
    };
  });

  const serverUrl = getServerUrl();
  const endpoint = `${serverUrl}/api/import`;

  showToast(`送信中: ${exportData.length}件の支出を送信しています...`, "info", 3000);

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(exportData),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (response.ok) {
      const result = await response.json();
      updateConnectionStatus("online");
      showToast(`🚀 ${result.count || exportData.length}件の支出を送信しました！`, "success", 4000);
    } else {
      throw new Error(`HTTP ${response.status} (${response.statusText || 'エラー'})`);
    }
  } catch (error) {
    console.error("Direct send failed:", error);
    const errMsg = error.name === 'AbortError' 
      ? 'タイムアウト (8秒): サーバーに繋がりません' 
      : `${error.message || error}`;
    const hintSuffix = error.name !== 'AbortError' && serverUrl.startsWith("https://")
      ? "（設定の接続テストで証明書期限等を確認してください）"
      : "";
    showToast(`送信失敗: ${errMsg}${hintSuffix}`, "error", 6000);
    updateConnectionStatus("offline");
  } finally {
    isSending = false;
    scheduleHealthCheck();
  }
}

// 送信ボタンのクリックイベント (即時送信 or キューイング)
sendButton.addEventListener("click", async () => {
  if (isSending) return;

  const allMemos = await getMemos();
  const memos = allMemos.filter(
    (memo) => isExpenditureCategory(memo.category)
  );
  if (memos.length === 0) {
    showToast("送信対象（金額）のメモがありません。", "error");
    return;
  }

  // すでにキュー待ち中の場合は再度案内
  if (connectionState === "queued") {
    showToast("📡 すでに接続待ちキューに入っています。マシン起動後に自動送信されます。", "info", 4000);
    return;
  }

  // オンラインの場合は即座に送信
  if (connectionState === "online") {
    await executeSendExpenditures();
    return;
  }

  // オフラインまたはチェック中の場合は、直ちにヘルスチェックを1回試行
  showToast("🔍 接続確認中...", "info", 1500);
  const isOnline = await checkHealth();
  if (isOnline) {
    await executeSendExpenditures();
  } else {
    // 繋がらなかった場合はキューに入れてマシン起動待機
    updateConnectionStatus("queued");
    showToast(`📡 マシン接続待機中: 起動を検知次第、${memos.length}件を自動送信します`, "info", 5000);
    scheduleHealthCheck();
  }
});

// 初回起動時チェック
setTimeout(() => {
  checkHealth().finally(() => {
    scheduleHealthCheck();
  });
}, 300);

// Settings Dialog
settingsButton.addEventListener("click", () => {
  serverUrlInput.value = getServerUrl();
  hideConnectionDiagnostic();
  settingsPopup.classList.add("visible");
});

cancelSettingsButton.addEventListener("click", () => {
  stopQrScanning();
  hideConnectionDiagnostic();
  settingsPopup.classList.remove("visible");
});

serverUrlInput.addEventListener("input", hideConnectionDiagnostic);

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const url = serverUrlInput.value;
  const savedUrl = setServerUrl(url);
  stopQrScanning();
  hideConnectionDiagnostic();
  settingsPopup.classList.remove("visible");
  showToast(`接続先を保存しました: ${savedUrl}`, "success");
  // 保存後に新しい接続先で即ヘルスチェック
  checkHealth().finally(() => {
    scheduleHealthCheck();
  });
});

pasteUrlBtn.addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      serverUrlInput.value = text.trim();
      hideConnectionDiagnostic();
      showToast("URLを貼り付けました", "info");
    }
  } catch (err) {
    console.error("Clipboard paste error:", err);
    showToast("クリップボードからの読み取りが許可されていません", "error");
  }
});

testConnectionBtn.addEventListener("click", async () => {
  hideConnectionDiagnostic();
  const inputUrl = serverUrlInput.value.trim() || getServerUrl();
  const cleanUrl = normalizeServerUrl(inputUrl);
  const isHttps = cleanUrl.startsWith("https://");
  const testEndpoint = `${cleanUrl}/api/health`;

  showToast(`接続テスト中: ${testEndpoint}`, "info", 3000);

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(testEndpoint, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      updateConnectionStatus("online");
      scheduleHealthCheck();
      showToast("✅ 接続成功！サーバーと通信できました", "success", 4000);
    } else {
      showToast(`⚠️ 応答あり (HTTP ${res.status})`, "info", 4000);
      showConnectionDiagnostic({
        endpoint: testEndpoint,
        reason: `HTTP ${res.status}`,
        isHttps,
        httpStatus: res.status,
      });
    }
  } catch (err) {
    console.error("Test connection failed:", err);
    updateConnectionStatus("offline");
    scheduleHealthCheck();
    const isTimeout = err.name === "AbortError";
    const reason = isTimeout ? "タイムアウト" : (err.message || "通信エラー");
    showConnectionDiagnostic({
      endpoint: testEndpoint,
      reason,
      isTimeout,
      isHttps,
    });
    showToast(`❌ 接続失敗 (${reason})。下の診断ヒントを確認してください`, "error", 6000);
  }
});


// QR Code Scanning
scanQrBtn.addEventListener("click", async () => {
  if (qrStream) {
    stopQrScanning();
    return;
  }

  try {
    qrStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    qrVideo.srcObject = qrStream;
    await qrVideo.play();
    qrReaderContainer.classList.remove("hidden");

    if ("BarcodeDetector" in window) {
      const barcodeDetector = new window.BarcodeDetector({
        formats: ["qr_code"],
      });

      qrScanInterval = setInterval(async () => {
        try {
          const barcodes = await barcodeDetector.detect(qrVideo);
          if (barcodes.length > 0) {
            const detectedValue = barcodes[0].rawValue;
            serverUrlInput.value = detectedValue;
            hideConnectionDiagnostic();
            showToast("QRコードを認識しました！", "success");
            stopQrScanning();
          }
        } catch (e) {
          // ignore scan error
        }
      }, 500);
    } else {
      showToast("カメラを起動しました。QRのURLを確認して入力してください", "info");
    }
  } catch (err) {
    console.error("Camera access failed:", err);
    showToast("カメラの起動に失敗しました", "error");
  }
});

stopQrBtn.addEventListener("click", () => {
  stopQrScanning();
});

function stopQrScanning() {
  if (qrScanInterval) {
    clearInterval(qrScanInterval);
    qrScanInterval = null;
  }
  if (qrStream) {
    qrStream.getTracks().forEach((track) => track.stop());
    qrStream = null;
  }
  if (qrReaderContainer) {
    qrReaderContainer.classList.add("hidden");
  }
}

// スワイプオープン中の外側タップ・スクロールによる自動クローズ
document.addEventListener("pointerdown", (event) => {
  if (openSwipedItem && !event.target.closest(".memo-item")) {
    closeOpenSwipe();
  }
});

window.addEventListener(
  "scroll",
  () => {
    if (openSwipedItem) {
      closeOpenSwipe();
    }
  },
  { passive: true },
);

// フィルタータブのイベント登録
filterTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    filterTabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    currentFilterCategory = tab.dataset.category;
    renderMemoList();
  });
});

// Initial render
renderMemoList();

