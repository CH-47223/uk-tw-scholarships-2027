# 2027/28 英國財金與會計碩士｜台灣申請者獎學金總覽

這是一個公開、去識別化的靜態網站，整理台灣申請者申請以下英國五所商學院碩士課程時，可評估的英國校內獎學金、英國全國性獎學金，以及台灣官方與民間針對赴海外留學的獎助與低利貸款：

- **UCL** — School of Management, MSc Finance
- **The University of Manchester** — Alliance Manchester Business School, MSc Accounting and Finance
- **King's College London (KCL)** — King's Business School, MSc Accounting, Accountability and Financial Management
- **University of Warwick (WBS)** — Warwick Business School, MSc Accounting & Financial Management
- **University of Bristol** — MSc Accounting, Finance and Management

## 隱私與去識別化聲明

本儲存庫僅收錄公開的官方獎學金資訊與連結，**不包含**任何申請人的姓名、電子郵件、學校申請編號、系統密碼、代辦顧問資訊、個人成績或個人錄取狀態。

訪客在網頁上勾選的應備文件清單與申請進度標記，僅儲存於訪客自己的瀏覽器 `localStorage`，不會回傳至 GitHub。

## 自動更新機制（每週二、四、六 11:00 台北時間）

1. **GitHub Actions 雲端巡檢**（[`.github/workflows/scholarship-update.yml`](.github/workflows/scholarship-update.yml)）：
   - 排程：`cron: '0 3 * * 2,4,6'`（UTC 03:00 = 台北時間 11:00）。
   - 執行 [`scripts/check_updates.py`](scripts/check_updates.py)，以 Python 標準函式庫抓取各筆獎學金的官方公開頁面，比對文字雜湊值與關鍵資訊（年度、金額、日期、截止字樣）。
   - 偵測到異動時，自動標記「最新更新」、寫入異動摘要、更新 `data/update-log.json` 並推送至 `main`，GitHub Pages 隨即重新部署。
   - 也可以在 GitHub **Actions** 頁面手動觸發 `workflow_dispatch`。

2. **Antigravity 本機深度更新排程**（選用，需於本地啟用）：
   - 每週二、四、六 11:00（`Asia/Taipei`）針對官方頁面與公開資訊進行深度複核並更新資料。

## 本機開啟

本網站支援直接開啟 `index.html`（透過 `data/scholarships-data.js` 與 `data/update-log-data.js` 離線載入），也可以透過 GitHub Pages 在任何裝置獨立開啟。

## 免責聲明

本站為公開資訊彙整，非任何學校或官方機構網站。所有金額、日期、資格與申請方式請一律以各官方連結公告為準。
