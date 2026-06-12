# 影音番茄鐘專注圖文計時器 (Pomodoro Focus Timer)

一個基於純前端技術（HTML5、CSS3、JavaScript）開發的現代化、響應式「番茄鐘專注計時器」。本專案特別針對長時間專注、自我管理與教學示範設計，最大特色在於**使用 Web Audio API 在本地端即時合成多種環境音效與提示音**，完全不依賴任何外部音源資源或 CDN。

---

## 專案資料夾結構

```text
專案2_影音番茄鐘專注圖文計時器/
├── index.html      # 網頁主結構 (含 RWD 佈局、SVG 圓形進度條)
├── style.css       # 介面視覺設計 (含深淺主題切換、毛玻璃質感、發光特效)
├── app.js          # 核心功能邏輯 (含 Web Audio API 合成器、LocalStorage、任務清單)
└── README.md       # 本專案說明文件 (本檔案)
```

---

## 核心功能特點

1. **倒數計時與模式**：
   - 專注模式（25 分鐘）、短休息（5 分鐘）、長休息（15 分鐘）。
   - 支援開始、暫停、重置與手動跳過。
   - 每完成 4 個專注番茄鐘，系統會自動切換至長休息。
   - 視覺化圓形 SVG 進度條，細緻呈現時間推移。

2. **Web Audio API 本地音效合成**：
   - **計時結束提示音**：以正弦波 (Sine Wave) 合成輕快響亮的雙音 chime 提示聲。
   - **五種背景環境音**：
     - **雨聲 (Rain)**：褐噪音濾波 + 隨機雨滴滴答聲。
     - **森林 (Forest)**：粉紅噪音風聲 + 隨機合成鳥鳴。
     - **海浪 (Ocean)**：粉紅噪音 + 8 秒週期 LFO 增益調變（潮汐效果）。
     - **咖啡廳 (Cafe)**：低音噪聲底噪 + 隨機餐具碰撞 Sine 波 + 偶發敲擊聲。
     - **營火 (Campfire)**：營火底噪 + 隨機高通噪聲脈衝（噼啪柴火聲）。
   - 提供**音量滑桿**，可即時調整環境音大小。

3. **任務清單 (Todo List)**：
   - 支援新增任務、標記完成、刪除任務。
   - 可點擊任務設為「當前專注任務」，顯示於計時器正下方，提升專注度。

4. **數據統計與 LocalStorage**：
   - 自動記錄：已完成番茄鐘數、累計專注分鐘數、連續專注天數（Streak）。
   - 自動保存使用者自訂時間設定、任務清單、統計數據及主題喜好。

5. **系統通知與彈窗**：
   - 支援瀏覽器原生 `Notification` 推播（在背景執行時也能接收到結束通知）。
   - 頁面內精美 Toast 彈窗提示。

6. **全螢幕專注模式**：
   - 隱藏所有干擾元素，將計時器放大居中，並伴隨溫和的主題呼吸光暈。

7. **鍵盤快捷鍵**：
   - `Space (空白鍵)`：開始 / 暫停計時
   - `R`：重置計時器
   - `F`：開啟 / 關閉全螢幕模式

---

## Web Audio API 音效合成原理解析（教學與擴充參考）

為了實現完全離線且無版權問題的音效，本專案避開了傳統加載 `.mp3` 的方式，轉而使用瀏覽器的 `AudioContext` 進行數學合成：

### 1. 基礎噪聲生成器 (Noise Generator)
我們在內存中建立一個 2 秒的 `AudioBuffer`，並填入隨機浮點數：
- **白噪音 (White Noise)**：`Math.random() * 2 - 1`，各頻率能量均等，聽起來像收音機雜音。
- **粉紅噪音 (Pink Noise)**：透過濾波演算法使低頻能量較高（每倍頻程衰減 3dB），聽起來更為柔和（像風聲）。
- **褐噪音 (Brown Noise)**：對隨機值進行累加與衰減，使極低頻能量更強（每倍頻程衰減 6dB），聽起來像低沉的瀑布或雨聲。

### 2. 環境音調變 (Modulation)
- **海浪效果**：利用一個 `OscillatorNode` 設定為極低頻率（如 `0.125 Hz`，即 8 秒一週期），輸出波形連接至 `GainNode` 的 `gain.value`。這會使粉紅噪音的音量產生緩慢的潮汐式起伏。
- **鳥鳴聲**：在隨機時間建立一個短暫的 `OscillatorNode`，其頻率（`frequency`）在 0.1 秒內從 `2200Hz` 線性滑動到 `2800Hz`，並伴隨快速衰減的音量包絡線（Envelope），模擬清脆的鳥叫。
- **營火噼啪聲**：以隨機機率發射極短（幾毫秒）的脈衝，通過高通濾波器後輸出，形成木柴燃燒乾裂的爆裂聲。

---

## GitHub Pages 部署說明

若您想將此專案部署至 GitHub Pages 上與他人分享，請按照以下步驟操作：

1. **建立 GitHub 儲存庫 (Repository)**：
   - 登入 GitHub，點擊右上角 `New` 建立新的儲存庫。
   - 命名為例如 `pomodoro-timer`，設為 `Public`，點擊 `Create repository`。

2. **初始化並推送程式碼**：
   打開終端機，進入本專案資料夾並執行：
   ```bash
   git init
   git add .
   git commit -m "Initialize Pomodoro Focus Timer"
   git branch -M main
   git remote add origin https://github.com/您的帳號/pomodoro-timer.git
   git push -u origin main
   ```

3. **啟用 GitHub Pages**：
   - 前往 GitHub 儲存庫頁面，點擊右上角的 **Settings** (設定)。
   - 在左側選單中找到 **Pages** 頁面。
   - 在 **Build and deployment** 下方的 **Source** 選擇 `Deploy from a branch`。
   - 將 **Branch** 設定為 `main` 且目錄設定為 `/ (root)`，點擊 **Save**。

4. **完成部署**：
   - 等待約 1 到 2 分鐘，重新整理頁面，GitHub Pages 會在頂端顯示部署完成的網址，如：`https://您的帳號.github.io/pomodoro-timer/`。
