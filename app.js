/**
 * ==========================================================================
 * 影音番茄鐘專注計時器 - 核心邏輯控制系統 (app.js)
 * ==========================================================================
 * 本檔案包含四大核心類別與主要事件監聽器：
 * 1. SoundSynthesizer: 基於 Web Audio API 實現本地噪聲與環境音即時數學合成。
 * 2. Timer: 處理高精度倒數計時器、進度條 SVG 計算、模式切換及背景防飄移。
 * 3. TodoManager: 待辦任務清單管理（CRUD、LocalStorage 連線與當前任務選取）。
 * 4. StatsManager: 統計數據分析（番茄數、專注時間、連續專注天數邏輯）。
 */

// ==========================================================================
// 1. Web Audio API 音效合成器 (SoundSynthesizer)
// ==========================================================================

class SoundSynthesizer {
    constructor() {
        this.audioCtx = null;
        this.masterGain = null;
        this.activeSound = null; // 目前播放中的環境音名稱 ('rain', 'forest' 等)
        this.volume = 0.5; // 預設音量為 50%
        
        // 音效節點儲存，便於關閉與清空
        this.soundSources = [];
        this.intervals = [];
        
        // 預先產生噪聲 Buffer，避免重複計算
        this.whiteNoiseBuffer = null;
        this.pinkNoiseBuffer = null;
        this.brownNoiseBuffer = null;
    }

    /**
     * 初始化 AudioContext（瀏覽器安全性限制：必須由使用者互動觸發，如點擊按鈕）
     */
    init() {
        if (this.audioCtx) return;

        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        this.audioCtx = new AudioContextClass();
        
        // 建立主音量控制節點並連接至揚聲器
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
        this.masterGain.connect(this.audioCtx.destination);

        // 初始化三大噪聲資料快取 (AudioBuffer)
        this.initNoiseBuffers();
    }

    /**
     * 建立噪聲快取 buffer
     */
    initNoiseBuffers() {
        const sampleRate = this.audioCtx.sampleRate;
        const bufferSize = sampleRate * 2; // 2 秒的循環長度

        // 1. 白噪聲 (White Noise): 純隨機數
        this.whiteNoiseBuffer = this.audioCtx.createBuffer(1, bufferSize, sampleRate);
        const whiteData = this.whiteNoiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            whiteData[i] = Math.random() * 2 - 1;
        }

        // 2. 粉紅噪聲 (Pink Noise): 低頻稍重，自然界風聲
        this.pinkNoiseBuffer = this.audioCtx.createBuffer(1, bufferSize, sampleRate);
        const pinkData = this.pinkNoiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
            const white = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            pinkData[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
            pinkData[i] *= 0.11; // 修正振幅，避免破音
            b6 = white * 0.115926;
        }

        // 3. 褐噪聲 (Brown Noise): 重低音，瀑布或豪雨聲
        this.brownNoiseBuffer = this.audioCtx.createBuffer(1, bufferSize, sampleRate);
        const brownData = this.brownNoiseBuffer.getChannelData(0);
        let lastOut = 0.0;
        for (let i = 0; i < bufferSize; i++) {
            const white = Math.random() * 2 - 1;
            brownData[i] = (lastOut + (0.02 * white)) / 1.02;
            lastOut = brownData[i];
            brownData[i] *= 3.5; // 放大低頻以補償能量損失
        }
    }

    /**
     * 設定主音量大小
     */
    setVolume(value) {
        this.volume = value / 100;
        if (this.masterGain && this.audioCtx) {
            this.masterGain.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
        }
    }

    /**
     * 停止當前播放中的所有環境音效與計時器
     */
    stopActiveSound() {
        // 停止所有 Web Audio Buffer 訊號源
        this.soundSources.forEach(src => {
            try { src.stop(); } catch(e) {}
        });
        this.soundSources = [];

        // 清空所有計時器（如鳥叫、爆裂聲生成器）
        this.intervals.forEach(interval => clearInterval(interval));
        this.intervals = [];

        this.activeSound = null;
    }

    /**
     * 播放特定環境音效
     */
    playSound(soundName) {
        this.init(); // 確保已初始化 AudioContext
        
        // 若點擊的是已在播放的音效，則停止播放（切換開關效果）
        if (this.activeSound === soundName) {
            this.stopActiveSound();
            return false;
        }

        // 先清理之前的音效
        this.stopActiveSound();
        this.activeSound = soundName;

        const now = this.audioCtx.currentTime;

        switch (soundName) {
            case 'rain':
                this.synthesizeRain(now);
                break;
            case 'forest':
                this.synthesizeForest(now);
                break;
            case 'waves':
                this.synthesizeWaves(now);
                break;
            case 'cafe':
                this.synthesizeCafe(now);
                break;
            case 'campfire':
                this.synthesizeCampfire(now);
                break;
        }
        return true;
    }

    // ================= 環境音效合成細節演算法 =================

    /**
     * 1. 窗外雨聲 (Rain)
     * 原理：將褐噪聲（重低音）通過低通濾波器，濾除刺耳高頻，模擬雨水落在窗戶上的聲音。
     */
    synthesizeRain(startTime) {
        const source = this.audioCtx.createBufferSource();
        source.buffer = this.brownNoiseBuffer;
        source.loop = true;

        const filter = this.audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(800, startTime); // 濾掉 800Hz 以上音頻

        const gainNode = this.audioCtx.createGain();
        gainNode.gain.setValueAtTime(0.7, startTime); // 設定合適的雨聲音量

        source.connect(filter);
        filter.connect(gainNode);
        gainNode.connect(this.masterGain);

        source.start(startTime);
        this.soundSources.push(source);
    }

    /**
     * 2. 森林微風與鳥鳴 (Forest)
     * 原理：用粉紅噪聲通過緩慢調變的濾波器模擬風聲；
     * 再透過隨機計時器在隨機位置合成高頻快速向上掃描的 Sine 波（鳥鳴聲）。
     */
    synthesizeForest(startTime) {
        // --- A. 微風底噪 ---
        const windSrc = this.audioCtx.createBufferSource();
        windSrc.buffer = this.pinkNoiseBuffer;
        windSrc.loop = true;

        const windFilter = this.audioCtx.createBiquadFilter();
        windFilter.type = 'lowpass';
        windFilter.frequency.setValueAtTime(500, startTime);

        // 建立低頻調變 (LFO) 讓風聲有強弱起伏感
        const lfo = this.audioCtx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.08, startTime); // 週期為 12.5 秒的極慢震盪

        const lfoGain = this.audioCtx.createGain();
        lfoGain.gain.setValueAtTime(200, startTime); // 濾波器截止頻率在 300Hz ~ 700Hz 之間震盪

        lfo.connect(lfoGain);
        lfoGain.connect(windFilter.frequency);

        const windGain = this.audioCtx.createGain();
        windGain.gain.setValueAtTime(0.4, startTime);

        windSrc.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(this.masterGain);

        windSrc.start(startTime);
        lfo.start(startTime);
        
        this.soundSources.push(windSrc);
        this.soundSources.push(lfo);

        // --- B. 隨機合成鳥鳴聲 ---
        const triggerBirdChirp = () => {
            if (this.activeSound !== 'forest') return;
            const now = this.audioCtx.currentTime;
            const numChirps = Math.floor(Math.random() * 3) + 1; // 連續叫 1-3 聲
            let chirpTime = now;

            for (let i = 0; i < numChirps; i++) {
                const osc = this.audioCtx.createOscillator();
                const chirpGain = this.audioCtx.createGain();
                
                osc.type = 'sine';
                // 鳥鳴頻率從 2400Hz 快速滑動到 3200Hz
                osc.frequency.setValueAtTime(2400 + Math.random() * 300, chirpTime);
                osc.frequency.exponentialRampToValueAtTime(3400 + Math.random() * 300, chirpTime + 0.08);

                // 聲音漸強並快速衰減
                chirpGain.gain.setValueAtTime(0, chirpTime);
                chirpGain.gain.linearRampToValueAtTime(0.03, chirpTime + 0.01);
                chirpGain.gain.exponentialRampToValueAtTime(0.0001, chirpTime + 0.08);

                osc.connect(chirpGain);
                chirpGain.connect(this.masterGain);

                osc.start(chirpTime);
                osc.stop(chirpTime + 0.09);

                chirpTime += 0.12 + Math.random() * 0.08; // 每聲之間的小間隔
            }
        };

        // 每隔 4 到 8 秒隨機播放一次鳥鳴
        const scheduleNextChirp = () => {
            const delay = 4000 + Math.random() * 4000;
            const timer = setTimeout(() => {
                if (this.activeSound === 'forest') {
                    triggerBirdChirp();
                    scheduleNextChirp();
                }
            }, delay);
            this.intervals.push(timer);
        };
        
        triggerBirdChirp(); // 啟動時先叫一聲
        scheduleNextChirp();
    }

    /**
     * 3. 潮汐海浪 (Waves)
     * 原理：使用粉紅噪聲，並以一個超低頻振盪器 (LFO, 0.12Hz ≈ 8 秒一週期) 去控制 GainNode 音量，
     * 做出海浪緩慢湧上沙灘再退下的潮汐波動。
     */
    synthesizeWaves(startTime) {
        const source = this.audioCtx.createBufferSource();
        source.buffer = this.pinkNoiseBuffer;
        source.loop = true;

        const filter = this.audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(400, startTime); // 海浪低沉感

        // 潮汐 LFO 控制音量
        const lfo = this.audioCtx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.12, startTime); // 8.3 秒一個呼吸

        const lfoGain = this.audioCtx.createGain();
        lfoGain.gain.setValueAtTime(0.3, startTime); // 震盪振幅 0.3

        // 由於 Gain 不能小於 0，我們需要一個基本的偏置音量 (0.35)
        const waveGain = this.audioCtx.createGain();
        waveGain.gain.setValueAtTime(0.35, startTime);

        lfo.connect(lfoGain);
        lfoGain.connect(waveGain.gain); // 讓 LFO 動態改變 waveGain 的增益值 (在 0.05 到 0.65 之間波動)

        source.connect(filter);
        filter.connect(waveGain);
        waveGain.connect(this.masterGain);

        source.start(startTime);
        lfo.start(startTime);

        this.soundSources.push(source);
        this.soundSources.push(lfo);
    }

    /**
     * 4. 午後咖啡館 (Cafe)
     * 原理：使用低頻噪聲為底（嘈雜的人聲 murmur）；
     * 隨機時間合成高頻短促 Sine 波（杯碟餐具碰撞聲），並在低頻合成短促低沉音（椅子拉動或腳步聲）。
     */
    synthesizeCafe(startTime) {
        // A. 背景人聲雜音
        const murmur = this.audioCtx.createBufferSource();
        murmur.buffer = this.brownNoiseBuffer;
        murmur.loop = true;

        const murmurFilter = this.audioCtx.createBiquadFilter();
        murmurFilter.type = 'bandpass';
        murmurFilter.frequency.setValueAtTime(350, startTime); // 中低頻人聲帶通
        murmurFilter.Q.setValueAtTime(1.0, startTime);

        const murmurGain = this.audioCtx.createGain();
        murmurGain.gain.setValueAtTime(0.4, startTime);

        murmur.connect(murmurFilter);
        murmurFilter.connect(murmurGain);
        murmurGain.connect(this.masterGain);

        murmur.start(startTime);
        this.soundSources.push(murmur);

        // B. 隨機杯碟清脆碰撞聲 (Clink)
        const triggerClink = () => {
            if (this.activeSound !== 'cafe') return;
            const now = this.audioCtx.currentTime;
            
            const osc = this.audioCtx.createOscillator();
            const clinkGain = this.audioCtx.createGain();
            
            osc.type = 'sine';
            // 杯盤碰撞是 4500Hz 以上的極高頻
            osc.frequency.setValueAtTime(4000 + Math.random() * 2500, now);
            
            clinkGain.gain.setValueAtTime(0, now);
            clinkGain.gain.linearRampToValueAtTime(0.015, now + 0.002);
            clinkGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05); // 極快衰減

            osc.connect(clinkGain);
            clinkGain.connect(this.masterGain);
            osc.start(now);
            osc.stop(now + 0.06);
        };

        // C. 隨機咖啡機或拖椅子的低沉聲 (Thud)
        const triggerThud = () => {
            if (this.activeSound !== 'cafe') return;
            const now = this.audioCtx.currentTime;
            
            const osc = this.audioCtx.createOscillator();
            const thudGain = this.audioCtx.createGain();
            
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(60 + Math.random() * 40, now); // 60-100Hz 低音
            
            thudGain.gain.setValueAtTime(0, now);
            thudGain.gain.linearRampToValueAtTime(0.06, now + 0.02);
            thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

            osc.connect(thudGain);
            thudGain.connect(this.masterGain);
            osc.start(now);
            osc.stop(now + 0.35);
        };

        // 註冊隨機計時器
        const clinkTimer = setInterval(() => {
            if (Math.random() > 0.4) triggerClink();
        }, 1200);

        const thudTimer = setInterval(() => {
            if (Math.random() > 0.7) triggerThud();
        }, 3000);

        this.intervals.push(clinkTimer);
        this.intervals.push(thudTimer);
    }

    /**
     * 5. 深夜營火 (Campfire)
     * 原理：以褐噪聲為底（微風與柴火熱氣的呼呼聲）；
     * 以極高頻率（一秒約 8-15 次）隨機觸發極短的、經過高通濾波的 Pop 脈衝，模擬木柴噼啪乾裂聲。
     */
    synthesizeCampfire(startTime) {
        // A. 營火燃燒底噪音
        const fireBase = this.audioCtx.createBufferSource();
        fireBase.buffer = this.brownNoiseBuffer;
        fireBase.loop = true;

        const baseFilter = this.audioCtx.createBiquadFilter();
        baseFilter.type = 'lowpass';
        baseFilter.frequency.setValueAtTime(250, startTime); // 沉悶溫暖的低頻

        const baseGain = this.audioCtx.createGain();
        baseGain.gain.setValueAtTime(0.6, startTime);

        fireBase.connect(baseFilter);
        baseFilter.connect(baseGain);
        baseGain.connect(this.masterGain);

        fireBase.start(startTime);
        this.soundSources.push(fireBase);

        // B. 劈啪爆裂聲 (Crackle Pop)
        const triggerPop = () => {
            if (this.activeSound !== 'campfire') return;
            const now = this.audioCtx.currentTime;

            const osc = this.audioCtx.createOscillator();
            const popGain = this.audioCtx.createGain();
            const filter = this.audioCtx.createBiquadFilter();

            filter.type = 'highpass';
            // 高通濾波，保留極高頻的乾裂感
            filter.frequency.setValueAtTime(1500 + Math.random() * 2000, now);

            osc.type = 'triangle';
            osc.frequency.setValueAtTime(100 + Math.random() * 200, now);

            // 爆裂聲音非常短暫且隨機
            const duration = 0.003 + Math.random() * 0.008;
            popGain.gain.setValueAtTime(0.06, now);
            popGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

            osc.connect(filter);
            filter.connect(popGain);
            popGain.connect(this.masterGain);

            osc.start(now);
            osc.stop(now + 0.02);
        };

        // 快速輪詢，隨機觸發爆裂
        const fireTimer = setInterval(() => {
            const firesPerCycle = Math.floor(Math.random() * 3);
            for(let i=0; i<firesPerCycle; i++) {
                if (Math.random() > 0.3) {
                    // 加一點點極微小的隨機延遲，聽起來更自然
                    setTimeout(triggerPop, Math.random() * 80);
                }
            }
        }, 150);

        this.intervals.push(fireTimer);
    }

    /**
     * 播放計時結束雙音提示音 (Chime Chime)
     * 原理：疊加兩個和弦（C5 與 E5）的正弦波，套用鐘聲包絡線，生成叮咚聲。
     */
    playEndChime() {
        this.init();
        const now = this.audioCtx.currentTime;
        
        // 建立兩個音訊源 (和弦 C5 = 523.25Hz, E5 = 659.25Hz)
        const osc1 = this.audioCtx.createOscillator();
        const osc2 = this.audioCtx.createOscillator();
        const chimeGain = this.audioCtx.createGain();
        
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(523.25, now);
        
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(659.25, now);
        
        // 套用「叮咚」鐘聲包絡線 (快速漸強，緩慢淡出)
        chimeGain.gain.setValueAtTime(0, now);
        chimeGain.gain.linearRampToValueAtTime(0.4, now + 0.02);
        chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
        
        osc1.connect(chimeGain);
        osc2.connect(chimeGain);
        chimeGain.connect(this.audioCtx.destination); // 直接連接至真實輸出，不受環境音 volume 滑桿限制
        
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 1.9);
        osc2.stop(now + 1.9);
    }
}

// 建立全域音效單例
const soundSynth = new SoundSynthesizer();


// ==========================================================================
// 2. 計時器控制模組 (Timer)
// ==========================================================================

class Timer {
    constructor() {
        this.modes = {
            focus: 25,       // 預設專注 25 分鐘
            shortBreak: 5,   // 預設短休息 5 分鐘
            longBreak: 15    // 預設長休息 15 分鐘
        };
        this.currentMode = 'focus'; // 當前模式
        this.isPaused = true;       // 是否暫停
        this.secondsRemaining = 25 * 60; // 剩餘秒數
        this.expectedEndTime = null;     // 預計結束時間戳 (防漂移關鍵)
        this.timerInterval = null;       // 輪詢定時器 ID
        this.pomodoroCount = 0;          // 本次運行的番茄計數，用於自動切換長休息
        this.autoLongBreak = true;       // 每 4 個番茄鐘自動長休息
        
        // 圓形進度條參數
        this.progressRing = document.querySelector('.progress-ring-bar');
        this.circumference = 2 * Math.PI * 135; // 半徑 135px，周長約 848.23px
        
        this.initProgressRing();
    }

    /**
     * 初始化進度條 SVG 屬性
     */
    initProgressRing() {
        if (this.progressRing) {
            this.progressRing.style.strokeDasharray = `${this.circumference} ${this.circumference}`;
            this.setProgress(100);
        }
    }

    /**
     * 更新圓形進度條百分比
     * @param {number} percent 0 - 100
     */
    setProgress(percent) {
        if (this.progressRing) {
            // stroke-dashoffset 越小，進度條越長
            const offset = this.circumference - (percent / 100) * this.circumference;
            this.progressRing.style.strokeDashoffset = offset;
        }
    }

    /**
     * 更新畫面的文字與圓圈進度
     */
    updateUI() {
        const minutes = Math.floor(this.secondsRemaining / 60);
        const seconds = this.secondsRemaining % 60;
        
        // 格式化為 MM:SS
        const timeStr = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        
        // 更新網頁內數字
        document.getElementById('timer-countdown').textContent = timeStr;
        
        // 同步更新瀏覽器分頁標題，讓使用者在別的分頁也能看見時間
        const modeLabel = this.currentMode === 'focus' ? '專注中' : '休息中';
        document.title = `(${timeStr}) ${modeLabel} | 專注番茄鐘`;

        // 計算百分比並更新 SVG 進度圈
        const totalSeconds = this.modes[this.currentMode] * 60;
        const percent = (this.secondsRemaining / totalSeconds) * 100;
        this.setProgress(percent);
    }

    /**
     * 切換計時器模式 (Focus / Short Break / Long Break)
     */
    switchMode(mode) {
        this.pause();
        this.currentMode = mode;
        this.secondsRemaining = this.modes[mode] * 60;
        
        // 更新 Body 樣式以套用不同的 CSS 主題色
        document.body.classList.remove('mode-focus', 'mode-short-break', 'mode-long-break');
        if (mode === 'focus') {
            document.body.classList.add('mode-focus');
            document.getElementById('timer-state-label').textContent = '保持專注';
        } else if (mode === 'shortBreak') {
            document.body.classList.add('mode-short-break');
            document.getElementById('timer-state-label').textContent = '稍作休息';
        } else {
            document.body.classList.add('mode-long-break');
            document.getElementById('timer-state-label').textContent = '深呼吸休息';
        }

        // 更新 Tabs 按鈕的高亮狀態
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });

        this.updateUI();
        
        // 切換模式時，隨機更換勵志語錄
        quotesManager.showRandomQuote();
    }

    /**
     * 計時器 Tick 核心：比對真實系統時間，防瀏覽器後台降頻漂移
     */
    tick() {
        if (this.isPaused) return;

        const timeDiff = this.expectedEndTime - Date.now();
        
        if (timeDiff <= 0) {
            // 倒數結束
            this.secondsRemaining = 0;
            this.updateUI();
            this.handleTimeUp();
        } else {
            this.secondsRemaining = Math.ceil(timeDiff / 1000);
            this.updateUI();
        }
    }

    /**
     * 開始計時
     */
    start() {
        if (!this.isPaused) return;

        this.isPaused = false;
        // 計算未來精確的結束時間戳
        this.expectedEndTime = Date.now() + this.secondsRemaining * 1000;
        
        // 每 200 毫秒輪詢一次，確保毫秒級精確度
        this.timerInterval = setInterval(() => this.tick(), 200);

        // 切換 Play / Pause 按鈕圖示
        document.querySelector('.play-icon').classList.add('hidden');
        document.querySelector('.pause-icon').classList.remove('hidden');

        // 初始化 AudioContext (處理瀏覽器阻擋)
        soundSynth.init();
    }

    /**
     * 暫停計時
     */
    pause() {
        if (this.isPaused) return;

        this.isPaused = true;
        clearInterval(this.timerInterval);
        
        // 重新存檔剩餘秒數
        const timeDiff = this.expectedEndTime - Date.now();
        this.secondsRemaining = Math.max(0, Math.ceil(timeDiff / 1000));

        // 切換 Play / Pause 按鈕圖示
        document.querySelector('.play-icon').classList.remove('hidden');
        document.querySelector('.pause-icon').classList.add('hidden');
    }

    /**
     * 重置計時器
     */
    reset() {
        this.pause();
        this.secondsRemaining = this.modes[this.currentMode] * 60;
        this.updateUI();
        quotesManager.showRandomQuote();
        showToast('計時器已重置');
    }

    /**
     * 跳過當前計時階段
     */
    skip() {
        this.pause();
        showToast('已跳過當前階段');
        this.autoSwitchNextMode();
    }

    /**
     * 倒數結束處理機制
     */
    handleTimeUp() {
        this.pause();
        
        // 1. 播放本地叮咚 Chime
        soundSynth.playEndChime();

        // 2. 發送系統推播通知
        this.sendNotification();

        // 3. 更新統計數據
        if (this.currentMode === 'focus') {
            this.pomodoroCount++;
            statsManager.recordFocusSession(this.modes.focus);
            showToast('🎉 太棒了！您完成了一個專注番茄鐘！', 5000);
        } else {
            showToast('☕ 休息時間結束，準備開始專注吧！', 5000);
        }

        // 4. 自動切換下一個階段
        this.autoSwitchNextMode();
    }

    /**
     * 自動判斷並切換至下一模式（包含 4 番茄長休息邏輯）
     */
    autoSwitchNextMode() {
        if (this.currentMode === 'focus') {
            // 剛完成專專注
            if (this.autoLongBreak && this.pomodoroCount >= 4) {
                this.pomodoroCount = 0; // 重置番茄計數
                this.switchMode('longBreak');
            } else {
                this.switchMode('shortBreak');
            }
        } else {
            // 剛休息完，自動回專注
            this.switchMode('focus');
        }
    }

    /**
     * 瀏覽器推播通知
     */
    sendNotification() {
        const title = this.currentMode === 'focus' ? '專注時間結束！' : '休息時間結束！';
        const body = this.currentMode === 'focus' 
            ? '做得好！是時候讓眼睛休息一下，動一動身體了。' 
            : '休息充足了嗎？讓我們點擊開始，繼續下一階段的專注！';

        if (Notification.permission === 'granted') {
            new Notification(title, {
                body: body,
                icon: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="64" height="64"><circle cx="12" cy="12" r="10" fill="%23ff5252"/><text x="12" y="16" font-size="12" text-anchor="middle" fill="white" font-weight="bold">🍅</text></svg>'
            });
        }
    }
}

// 建立全域計時器單例
const timer = new Timer();


// ==========================================================================
// 3. 待辦任務清單模組 (TodoManager)
// ==========================================================================

class TodoManager {
    constructor() {
        this.todos = [];
        this.activeTodoId = null; // 當前選中正在專注的任務 ID
        
        this.todoListElement = document.getElementById('todo-list');
        this.todoForm = document.getElementById('todo-form');
        this.todoInput = document.getElementById('todo-input');
        this.currentTaskNameElement = document.getElementById('current-task-name');

        this.loadFromLocalStorage();
        this.initEvents();
        this.render();
    }

    initEvents() {
        this.todoForm.addEventListener('submit', (e) => {
            e.preventDefault();
            this.addTodo(this.todoInput.value.trim());
            this.todoInput.value = '';
        });
    }

    loadFromLocalStorage() {
        const saved = localStorage.getItem('pomodoro_todos');
        if (saved) {
            try {
                this.todos = JSON.parse(saved);
            } catch(e) {
                this.todos = [];
            }
        }
        this.activeTodoId = localStorage.getItem('pomodoro_active_todo_id') || null;
    }

    saveToLocalStorage() {
        localStorage.setItem('pomodoro_todos', JSON.stringify(this.todos));
        if (this.activeTodoId) {
            localStorage.setItem('pomodoro_active_todo_id', this.activeTodoId);
        } else {
            localStorage.removeItem('pomodoro_active_todo_id');
        }
    }

    /**
     * 新增任務
     */
    addTodo(text) {
        if (!text) return;
        const newTodo = {
            id: 'todo_' + Date.now() + '_' + Math.floor(Math.random()*1000),
            text: text,
            completed: false
        };
        this.todos.push(newTodo);
        
        // 若當前無選中任務，自動將新任務設為選中
        if (!this.activeTodoId) {
            this.selectActiveTodo(newTodo.id);
        }

        this.saveToLocalStorage();
        this.render();
        showToast('已新增任務');
    }

    /**
     * 刪除任務
     */
    deleteTodo(id, event) {
        event.stopPropagation(); // 防止觸發 click 設為當前任務
        this.todos = this.todos.filter(t => t.id !== id);
        
        // 若刪除的是當前選中任務
        if (this.activeTodoId === id) {
            this.activeTodoId = this.todos.length > 0 ? this.todos[0].id : null;
        }

        this.saveToLocalStorage();
        this.render();
        showToast('已刪除任務');
    }

    /**
     * 勾選或取消勾選任務
     */
    toggleComplete(id, event) {
        event.stopPropagation(); // 防止觸發點擊選取
        const todo = this.todos.find(t => t.id === id);
        if (todo) {
            todo.completed = !todo.completed;
            this.saveToLocalStorage();
            this.render();
            showToast(todo.completed ? '任務已完成！👏' : '任務重啟');
        }
    }

    /**
     * 選擇目前正在執行的專注任務
     */
    selectActiveTodo(id) {
        const todo = this.todos.find(t => t.id === id);
        if (todo && !todo.completed) {
            this.activeTodoId = id;
        } else {
            this.activeTodoId = null;
        }
        this.saveToLocalStorage();
        this.updateActiveDisplay();
        
        // 更新 DOM 高亮狀態，不需重畫整個清單
        document.querySelectorAll('.todo-item').forEach(item => {
            item.classList.toggle('active', item.dataset.id === this.activeTodoId);
        });
    }

    /**
     * 更新計時器卡片下方的「當前任務」顯示
     */
    updateActiveDisplay() {
        const activeTodo = this.todos.find(t => t.id === this.activeTodoId);
        if (activeTodo && !activeTodo.completed) {
            this.currentTaskNameElement.textContent = activeTodo.text;
            this.currentTaskNameElement.classList.remove('no-task');
        } else {
            this.currentTaskNameElement.textContent = '尚未選擇任務';
            this.currentTaskNameElement.classList.add('no-task');
            this.activeTodoId = null;
        }
    }

    /**
     * 繪製任務清單
     */
    render() {
        this.todoListElement.innerHTML = '';
        
        if (this.todos.length === 0) {
            this.todoListElement.innerHTML = `<li class="todo-empty" style="text-align:center; padding: 20px; color: var(--text-muted); font-size: 13px;">目前沒有任務，新增一個吧！</li>`;
            this.updateActiveDisplay();
            return;
        }

        this.todos.forEach(todo => {
            const li = document.createElement('li');
            li.className = `todo-item ${todo.completed ? 'completed' : ''} ${todo.id === this.activeTodoId ? 'active' : ''}`;
            li.dataset.id = todo.id;
            
            // 點擊卡片將其設為當前任務
            li.addEventListener('click', () => {
                if (!todo.completed) {
                    this.selectActiveTodo(todo.id);
                }
            });

            // 結構：Checkbox + Text + Delete Button
            li.innerHTML = `
                <div class="todo-item-left">
                    <div class="todo-checkbox" title="${todo.completed ? '設為未完成' : '標記完成'}">
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="4">
                            <polyline points="20 6 9 17 4 12"/>
                        </svg>
                    </div>
                    <span class="todo-item-text" title="${todo.text}">${todo.text}</span>
                </div>
                <div class="todo-item-actions">
                    <button class="todo-action-btn delete-btn" title="刪除任務">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                            <line x1="10" y1="11" x2="10" y2="17"/>
                            <line x1="14" y1="11" x2="14" y2="17"/>
                        </svg>
                    </button>
                </div>
            `;

            // 註冊內部按鈕事件
            li.querySelector('.todo-checkbox').addEventListener('click', (e) => this.toggleComplete(todo.id, e));
            li.querySelector('.delete-btn').addEventListener('click', (e) => this.deleteTodo(todo.id, e));

            this.todoListElement.appendChild(li);
        });

        this.updateActiveDisplay();
    }
}


// ==========================================================================
// 4. 數據統計管理器 (StatsManager)
// ==========================================================================

class StatsManager {
    constructor() {
        this.pomodoros = 0;
        this.minutes = 0;
        this.streak = 0;
        this.lastCompletedDate = ""; // 格式 YYYY-MM-DD

        this.loadFromLocalStorage();
        this.updateDisplay();
    }

    loadFromLocalStorage() {
        this.pomodoros = parseInt(localStorage.getItem('stats_pomodoros') || '0', 10);
        this.minutes = parseInt(localStorage.getItem('stats_minutes') || '0', 10);
        this.streak = parseInt(localStorage.getItem('stats_streak') || '0', 10);
        this.lastCompletedDate = localStorage.getItem('stats_last_date') || "";
        
        // 檢查連續天數是否過期（若今天與上次完成番茄鐘相差超過 1 天，重置 streak）
        this.checkStreakExpiry();
    }

    saveToLocalStorage() {
        localStorage.setItem('stats_pomodoros', this.pomodoros);
        localStorage.setItem('stats_minutes', this.minutes);
        localStorage.setItem('stats_streak', this.streak);
        localStorage.setItem('stats_last_date', this.lastCompletedDate);
    }

    /**
     * 每次開啟程式時，檢查連續專注天數是否已經中斷
     */
    checkStreakExpiry() {
        if (!this.lastCompletedDate) return;

        const todayStr = this.getTodayDateString();
        if (this.lastCompletedDate === todayStr) return;

        const lastDate = new Date(this.lastCompletedDate);
        const today = new Date(todayStr);
        const diffTime = Math.abs(today - lastDate);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        // 如果相隔大於 1 天，代表昨天沒完成番茄鐘，連續紀錄中斷
        if (diffDays > 1) {
            this.streak = 0;
            this.saveToLocalStorage();
        }
    }

    /**
     * 完成一個專注番茄鐘時，寫入累計數據
     */
    recordFocusSession(minutesFocused) {
        this.pomodoros++;
        this.minutes += minutesFocused;

        const todayStr = this.getTodayDateString();
        
        if (this.lastCompletedDate === "") {
            // 第一次完成
            this.streak = 1;
        } else if (this.lastCompletedDate === todayStr) {
            // 今天已經完成過，連續天數維持，不用加
        } else {
            // 上次完成是過去某天
            const lastDate = new Date(this.lastCompletedDate);
            const today = new Date(todayStr);
            const diffTime = Math.abs(today - lastDate);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays === 1) {
                // 剛好是隔天，連續天數加一
                this.streak++;
            } else {
                // 超過一天，連續天數重新起算
                this.streak = 1;
            }
        }

        this.lastCompletedDate = todayStr;
        this.saveToLocalStorage();
        this.updateDisplay();
    }

    updateDisplay() {
        document.getElementById('stat-pomodoros').textContent = this.pomodoros;
        document.getElementById('stat-minutes').textContent = this.minutes;
        document.getElementById('stat-streak').textContent = this.streak;
    }

    /**
     * 取得格式為 YYYY-MM-DD 的今日本地日期字串
     */
    getTodayDateString() {
        const d = new Date();
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
}

// 建立全域統計管理器單例
let statsManager;


// ==========================================================================
// 5. 隨機勵志語錄管理器 (QuotesManager)
// ==========================================================================

class QuotesManager {
    constructor() {
        this.quotes = [
            "「專注是所有成功的秘密。」— 艾默生",
            "「一步一步走，再長的路也能走完。」",
            "「最痛苦的不是失敗，而是我本可以。」",
            "「種一棵樹最好的時間是十年前，其次是現在。」",
            "「不積跬步，無以至千里。」",
            "「專注當下，其餘的交給時間。」",
            "「成功的秘訣在於對目標的執著。」",
            "「不要去等機會，而要自己去創造機會。」",
            "「你的努力，終將被時間看見。」",
            "「少說多做，讓行動去證明一切。」"
        ];
        this.quoteElement = document.getElementById('quote-text');
    }

    showRandomQuote() {
        const idx = Math.floor(Math.random() * this.quotes.length);
        if (this.quoteElement) {
            this.quoteElement.style.opacity = 0;
            setTimeout(() => {
                this.quoteElement.textContent = this.quotes[idx];
                this.quoteElement.style.opacity = 0.85;
            }, 200);
        }
    }
}

const quotesManager = new QuotesManager();


// ==========================================================================
// 6. Toast 精美彈窗提示
// ==========================================================================

function showToast(message, duration = 3000) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;

    container.appendChild(toast);

    // 依據 CSS 動畫淡出後自動移除 DOM
    setTimeout(() => {
        toast.remove();
    }, duration + 1000);
}


// ==========================================================================
// 7. 全螢幕控制系統 (Fullscreen)
// ==========================================================================

function toggleFullscreen() {
    const container = document.querySelector('.app-container');
    const btn = document.getElementById('btn-fullscreen');

    if (!document.fullscreenElement) {
        // 開啟全螢幕
        container.requestFullscreen().then(() => {
            container.classList.add('fullscreen-active');
            btn.innerHTML = `
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 14h6v6m10-6h-6v6M4 10h6V4m10 6h-6V4"/>
                </svg>
            `;
            showToast('已開啟全螢幕專注模式');
        }).catch(err => {
            showToast('無法進入全螢幕模式: ' + err.message);
        });
    } else {
        // 退出全螢幕
        document.exitFullscreen().then(() => {
            container.classList.remove('fullscreen-active');
            btn.innerHTML = `
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                </svg>
            `;
            showToast('已關閉全螢幕專注模式');
        });
    }
}

// 監聽鍵盤 Esc 或系統退出全螢幕事件，保持 class 同步
document.addEventListener('fullscreenchange', () => {
    const container = document.querySelector('.app-container');
    const btn = document.getElementById('btn-fullscreen');
    if (!document.fullscreenElement) {
        container.classList.remove('fullscreen-active');
        btn.innerHTML = `
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
            </svg>
        `;
    }
});


// ==========================================================================
// 8. 專案引導與 DOM 初始化
// ==========================================================================

document.addEventListener('DOMContentLoaded', () => {
    // 實例化統計數據
    statsManager = new StatsManager();
    
    // 實例化代辦任務
    const todoManager = new TodoManager();

    // 加載本地 LocalStorage 設定
    loadSavedSettings();

    // 模式切換按鈕綁定
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            timer.switchMode(btn.dataset.mode);
        });
    });

    // 計時器主控按鈕綁定
    const playPauseBtn = document.getElementById('btn-play-pause');
    const resetBtn = document.getElementById('btn-reset');
    const skipBtn = document.getElementById('btn-skip');

    playPauseBtn.addEventListener('click', () => {
        if (timer.isPaused) {
            timer.start();
        } else {
            timer.pause();
        }
    });

    resetBtn.addEventListener('click', () => {
        timer.reset();
    });

    skipBtn.addEventListener('click', () => {
        timer.skip();
    });

    // 環境音效按鈕綁定
    const soundButtons = document.querySelectorAll('.sound-btn');
    soundButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const sound = btn.dataset.sound;
            const isActive = soundSynth.playSound(sound);
            
            // 更新按鈕樣式
            soundButtons.forEach(b => b.classList.remove('active'));
            if (isActive) {
                btn.classList.add('active');
                showToast(`已開啟環境音：${btn.title}`);
            } else {
                showToast('已關閉環境音效');
            }
        });
    });

    // 音量滑桿
    const volumeSlider = document.getElementById('volume-slider');
    volumeSlider.addEventListener('input', (e) => {
        soundSynth.setVolume(e.target.value);
    });

    // 全螢幕按鈕
    document.getElementById('btn-fullscreen').addEventListener('click', toggleFullscreen);

    // ================= Modals 彈窗控制 =================
    
    // A. 快捷鍵說明彈窗
    const shortcutsModal = document.getElementById('modal-shortcuts');
    document.getElementById('btn-shortcuts-info').addEventListener('click', () => {
        shortcutsModal.classList.add('open');
    });
    document.getElementById('btn-shortcuts-close').addEventListener('click', () => {
        shortcutsModal.classList.remove('open');
    });

    // B. 時間設定彈窗
    const settingsModal = document.getElementById('modal-settings');
    const settingsForm = document.getElementById('settings-form');
    
    document.getElementById('btn-settings').addEventListener('click', () => {
        // 在打開彈窗時，填入目前的設定值
        document.getElementById('input-focus').value = timer.modes.focus;
        document.getElementById('input-short').value = timer.modes.shortBreak;
        document.getElementById('input-long').value = timer.modes.longBreak;
        document.getElementById('input-auto-long').checked = timer.autoLongBreak;
        document.getElementById('input-desktop-notify').checked = Notification.permission === 'granted';
        
        settingsModal.classList.add('open');
    });

    document.getElementById('btn-settings-close').addEventListener('click', () => {
        settingsModal.classList.remove('open');
    });

    // 點擊彈窗外部背景自動關閉
    window.addEventListener('click', (e) => {
        if (e.target === shortcutsModal) shortcutsModal.classList.remove('open');
        if (e.target === settingsModal) settingsModal.classList.remove('open');
    });

    // 儲存設定
    settingsForm.addEventListener('submit', (e) => {
        e.preventDefault();
        
        const focusMin = parseInt(document.getElementById('input-focus').value, 10);
        const shortMin = parseInt(document.getElementById('input-short').value, 10);
        const longMin = parseInt(document.getElementById('input-long').value, 10);
        const autoLong = document.getElementById('input-auto-long').checked;
        const enableNotify = document.getElementById('input-desktop-notify').checked;

        // 寫入 timer 單例
        timer.modes.focus = focusMin;
        timer.modes.shortBreak = shortMin;
        timer.modes.longBreak = longMin;
        timer.autoLongBreak = autoLong;

        // 儲存至 LocalStorage
        localStorage.setItem('settings_focus', focusMin);
        localStorage.setItem('settings_short', shortMin);
        localStorage.setItem('settings_long', longMin);
        localStorage.setItem('settings_auto_long', autoLong);

        // 處理桌面推播授權
        if (enableNotify && Notification.permission !== 'granted') {
            Notification.requestPermission().then(permission => {
                if (permission === 'granted') {
                    showToast('🔔 成功啟用桌面推播通知！');
                } else {
                    showToast('⚠️ 推播通知權限已被拒絕。');
                }
            });
        }

        // 重置當前計時器以套用新時間
        timer.switchMode(timer.currentMode);
        
        settingsModal.classList.remove('open');
        showToast('設定已儲存並套用');
    });

    // C. 深淺色主題切換
    const themeToggleBtn = document.getElementById('btn-theme-toggle');
    themeToggleBtn.addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        
        document.documentElement.setAttribute('data-theme', newTheme);
        localStorage.setItem('app_theme', newTheme);
        
        showToast(`已切換為 ${newTheme === 'dark' ? '深色' : '淺色'} 主題`);
    });

    // ================= 鍵盤快捷鍵監聽器 (Keyboard Shortcuts) =================
    
    window.addEventListener('keydown', (e) => {
        // 如果使用者正在輸入框打字，則不觸發快捷鍵，避免干擾
        if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') {
            return;
        }

        const key = e.key.toLowerCase();

        if (e.code === 'Space' || e.key === ' ') {
            e.preventDefault(); // 防止空白鍵把網頁往下捲
            playPauseBtn.click();
        } else if (key === 'r') {
            resetBtn.click();
        } else if (key === 'f') {
            toggleFullscreen();
        } else if (e.key === 'Escape') {
            // 按 Esc 關閉所有開啟的彈窗
            shortcutsModal.classList.remove('open');
            settingsModal.classList.remove('open');
        }
    });

    // 初始化讀取 LocalStorage 中的設定值
    function loadSavedSettings() {
        // 讀取時間設定
        const sFocus = localStorage.getItem('settings_focus');
        const sShort = localStorage.getItem('settings_short');
        const sLong = localStorage.getItem('settings_long');
        const sAutoLong = localStorage.getItem('settings_auto_long');
        
        if (sFocus) timer.modes.focus = parseInt(sFocus, 10);
        if (sShort) timer.modes.shortBreak = parseInt(sShort, 10);
        if (sLong) timer.modes.longBreak = parseInt(sLong, 10);
        if (sAutoLong) timer.autoLongBreak = sAutoLong === 'true';

        // 讀取主題設定
        const savedTheme = localStorage.getItem('app_theme');
        if (savedTheme) {
            document.documentElement.setAttribute('data-theme', savedTheme);
        }

        // 初始化更新一次倒數計時與語錄
        timer.switchMode('focus');
    }
});
