/**
 * القرآن الكريم - Main App v3
 * API: alquran.cloud (primary) + fallbacks
 */

'use strict';

// ═══════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════
const CONFIG = {
    API_BASE: 'https://api.alquran.cloud/v1',
    AUDIO_CDN: 'https://cdn.islamic.network/quran/audio',
    CACHE_TTL: 7 * 24 * 60 * 60 * 1000, // 7 days
};

const RECITERS = {
    1: { name: 'عبد الباسط - مرتّل',        folder: 'AbdulSamad_64kbps_QuranExplorer.Com' },
    2: { name: 'عبد الباسط - مجوّد',        folder: 'Abdul_Basit_Murattal_192kbps' },
    3: { name: 'محمود خليل الحصري',          folder: 'Husary_128kbps' },
    4: { name: 'محمد صديق المنشاوي',         folder: 'Minshawy_Murattal_128kbps' },
    5: { name: 'سعد الغامدي',                folder: 'Ghamadi_40kbps' },
    6: { name: 'ماهر المعيقلي',              folder: 'Maher_AlMuaiqly_64kbps' },
    7: { name: 'مشاري راشد العفاسي',         folder: 'Alafasy_128kbps' },
};

// ═══════════════════════════════════════
// STATE
// ═══════════════════════════════════════
const State = {
    currentPage: 'home',
    currentSurah: null,
    currentSurahData: null,
    allSurahs: [],
    surahCache: {},
    translationCache: {},
    settings: {
        theme: 'dark',
        reciter: 1,
        translation: 'none',
        fontSize: 1.6,
        tashkeel: 'on',
    },
    bookmarks: [],
    stats: { sessions: 0, streak: 0, lastDate: null },
    audio: {
        el: null,
        playing: false,
        surahNum: null,
        ayahNum: null,
        autoplay: true,
    },
    selectedAyah: null,
    readingSettingsOpen: false,
};

// ═══════════════════════════════════════
// STORAGE
// ═══════════════════════════════════════
const Store = {
    get(key, def = null) {
        try {
            const v = localStorage.getItem(key);
            return v !== null ? JSON.parse(v) : def;
        } catch { return def; }
    },
    set(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); return true; }
        catch { return false; }
    },
};

// ═══════════════════════════════════════
// API
// ═══════════════════════════════════════
const API = {
    _memCache: {},

    async fetchJSON(url) {
        // Memory cache first
        if (this._memCache[url]) return this._memCache[url];

        // LocalStorage cache
        const cacheKey = 'api_' + btoa(url).slice(0, 50);
        const cached = Store.get(cacheKey);
        if (cached && cached.ts && (Date.now() - cached.ts < CONFIG.CACHE_TTL)) {
            this._memCache[url] = cached.data;
            return cached.data;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            const res = await fetch(url, {
                headers: { 'Accept': 'application/json' },
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (data.status !== 'OK' && data.code !== 200) throw new Error('API error: ' + JSON.stringify(data).slice(0, 100));
            this._memCache[url] = data;
            try { Store.set(cacheKey, { ts: Date.now(), data }); } catch {}
            return data;
        } catch (err) {
            clearTimeout(timer);
            throw err;
        }
    },

    async getAllSurahs() {
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/surah`);
        return data.data;
    },

    async getSurahArabic(surahNum) {
        if (State.surahCache[surahNum]) return State.surahCache[surahNum];
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/surah/${surahNum}/quran-uthmani`);
        const ayahs = data.data.ayahs;
        State.surahCache[surahNum] = ayahs;
        return ayahs;
    },

    async getSurahTranslation(surahNum) {
        if (State.translationCache[surahNum]) return State.translationCache[surahNum];
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/surah/${surahNum}/en.sahih`);
        const ayahs = data.data.ayahs;
        State.translationCache[surahNum] = ayahs;
        return ayahs;
    },

    async search(query, lang = 'ar') {
        const encoded = encodeURIComponent(query);
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/search/${encoded}/all/${lang}`);
        return data.data?.matches || [];
    },

    getAyahAudioUrl(surahNum, ayahNum, reciterId = 1) {
        const reciter = RECITERS[reciterId] || RECITERS[1];
        const s = String(surahNum).padStart(3, '0');
        const a = String(ayahNum).padStart(3, '0');
        return `${CONFIG.AUDIO_CDN}/${reciter.folder}/${s}${a}.mp3`;
    },
};

// ═══════════════════════════════════════
// DOM HELPERS
// ═══════════════════════════════════════
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

function showToast(msg, duration = 2800) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), duration);
}

function updateLoadingBar(pct, status = '') {
    const bar = $('loadingBar');
    const st = $('loadingStatus');
    if (bar) bar.style.width = pct + '%';
    if (st && status) st.textContent = status;
}

// ═══════════════════════════════════════
// NAVIGATION
// ═══════════════════════════════════════
function navigateTo(page, data = null) {
    $$('.page').forEach(p => p.classList.remove('active'));

    const target = $(`${page}Page`);
    if (!target) return;
    target.classList.add('active');
    State.currentPage = page;

    $$('.nav-item, .bnb-item').forEach(item => {
        item.classList.toggle('active', item.dataset.page === page);
    });

    switch (page) {
        case 'home':      setupHomePage();          break;
        case 'surahs':    setupSurahsPage();         break;
        case 'search':    setupSearchPage();         break;
        case 'bookmarks': renderBookmarks();         break;
        case 'settings':  setupSettingsPage();       break;
        case 'reading':   setupReadingPage(data);    break;
    }

    if (page !== 'reading') window.scrollTo(0, 0);
}

// ═══════════════════════════════════════
// HOME PAGE
// ═══════════════════════════════════════
function setupHomePage() {
    renderDailyVerse();
    renderContinueCard();
    renderStats();
    renderQuickSurahs();
}

async function renderDailyVerse() {
    const card = $('dailyVerseCard');
    if (!card) return;
    card.innerHTML = `<div class="dv-loading"><div class="loader-spinner small"></div></div>`;

    const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000);
    const dailySurahs = [1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 18, 19, 20, 23, 24, 25, 29, 31, 32, 33, 36, 37, 39, 40, 41, 55, 56, 67, 76, 78, 112, 113, 114];
    const surahNum = dailySurahs[dayOfYear % dailySurahs.length];

    try {
        const [ayahs, trans] = await Promise.all([
            API.getSurahArabic(surahNum),
            API.getSurahTranslation(surahNum),
        ]);
        const surah = State.allSurahs.find(s => s.number === surahNum);
        const ayahIdx = Math.min(Math.floor(ayahs.length / 3), ayahs.length - 1);
        const ayah = ayahs[ayahIdx];
        const tranAyah = trans[ayahIdx];

        const textSafe = escapeAttr(ayah.text.substring(0, 100));
        card.innerHTML = `
            <div class="dv-surah-info">
                <span class="dv-surah-name">${surah?.englishName || ''} • ${surah?.name || ''}</span>
                <span class="dv-ayah-num">آية ${ayah.numberInSurah}</span>
            </div>
            <div class="dv-text">${ayah.text}</div>
            <div class="dv-translation">${tranAyah?.text || ''}</div>
            <div class="dv-actions">
                <button class="dv-action-btn" onclick="navigateTo('reading', ${surahNum})">📖 اقرأ السورة</button>
                <button class="dv-action-btn" onclick="bookmarkAyah(${surahNum}, ${ayah.numberInSurah}, '${textSafe}')">🔖 حفظ</button>
            </div>`;
    } catch {
        card.innerHTML = `
            <div class="dv-surah-info">
                <span class="dv-surah-name">Al-Fatiha • الفاتحة</span>
                <span class="dv-ayah-num">آية ١</span>
            </div>
            <div class="dv-text">بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ</div>
            <div class="dv-translation">In the name of Allah, the Entirely Merciful, the Especially Merciful.</div>
            <div class="dv-actions">
                <button class="dv-action-btn" onclick="navigateTo('reading', 1)">📖 اقرأ السورة</button>
            </div>`;
    }
}

function renderContinueCard() {
    const lastRead = Store.get('lastRead');
    const section = $('continueSection');
    const card = $('continueCard');
    if (!section || !card) return;
    if (!lastRead || !lastRead.surahNum) { section.style.display = 'none'; return; }

    const surah = State.allSurahs.find(s => s.number === lastRead.surahNum);
    if (!surah) { section.style.display = 'none'; return; }

    section.style.display = 'block';
    const progress = Math.round((lastRead.ayahNum / surah.numberOfAyahs) * 100);
    card.innerHTML = `
        <div class="cc-surah">${surah.name} • ${surah.englishName}</div>
        <div class="cc-info">آخر قراءة: الآية ${lastRead.ayahNum} من ${surah.numberOfAyahs}</div>
        <div class="cc-progress"><div class="cc-progress-fill" style="width:${progress}%"></div></div>`;
    card.onclick = () => navigateTo('reading', lastRead.surahNum);
}

function renderStats() {
    const s = $('statStreak'), ss = $('statSessions'), sb = $('statBookmarks');
    if (s) s.textContent = State.stats.streak;
    if (ss) ss.textContent = State.stats.sessions;
    if (sb) sb.textContent = State.bookmarks.length;
}

function renderQuickSurahs() {
    const container = $('quickSurahs');
    if (!container) return;
    const featured = [1, 2, 18, 36, 55, 67, 78, 112, 113, 114];
    const surahs = featured.map(n => State.allSurahs.find(s => s.number === n)).filter(Boolean);
    container.innerHTML = surahs.map(s => `
        <div class="qs-item" onclick="navigateTo('reading', ${s.number})">
            <div class="qs-num">${s.number}</div>
            <div class="qs-name">${s.name}</div>
            <div class="qs-ayahs">${s.numberOfAyahs} آية</div>
        </div>`).join('');
}

// ═══════════════════════════════════════
// SURAHS PAGE
// ═══════════════════════════════════════
let surahsFilter = 'all';

function setupSurahsPage() {
    renderSurahsGrid(State.allSurahs);
    surahsFilter = 'all';

    // Reset filter tabs
    $$('.filter-tab').forEach(t => t.classList.toggle('active', t.dataset.filter === 'all'));

    const searchEl = $('surahSearch');
    if (searchEl) {
        searchEl.value = '';
        searchEl.oninput = debounce(() => filterAndRenderSurahs(searchEl.value.trim()), 250);
    }

    $$('.filter-tab').forEach(tab => {
        tab.onclick = () => {
            $$('.filter-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            surahsFilter = tab.dataset.filter;
            filterAndRenderSurahs($('surahSearch')?.value?.trim() || '');
        };
    });
}

function filterAndRenderSurahs(query) {
    let surahs = State.allSurahs;
    if (surahsFilter !== 'all') {
        surahs = surahs.filter(s => s.revelationType === surahsFilter);
    }
    if (query) {
        const q = query.toLowerCase();
        surahs = surahs.filter(s =>
            s.name.includes(query) ||
            s.englishName.toLowerCase().includes(q) ||
            s.englishNameTranslation.toLowerCase().includes(q) ||
            String(s.number) === q
        );
    }
    renderSurahsGrid(surahs);
}

function renderSurahsGrid(surahs) {
    const grid = $('surahsList');
    if (!grid) return;
    if (!surahs.length) {
        grid.innerHTML = '<div class="empty-state"><div class="empty-icon">🔍</div><p>لا توجد نتائج</p></div>';
        return;
    }
    grid.innerHTML = surahs.map(s => `
        <div class="surah-card" onclick="navigateTo('reading', ${s.number})">
            <div class="sc-num">
                <span>${s.number}</span>
                <span class="sc-type-badge">${s.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}</span>
            </div>
            <div class="sc-name-ar">${s.name}</div>
            <div class="sc-name-en">${s.englishName}</div>
            <div class="sc-ayahs">${s.numberOfAyahs} آية</div>
        </div>`).join('');
}

// ═══════════════════════════════════════
// READING PAGE
// ═══════════════════════════════════════
async function setupReadingPage(surahNum) {
    if (!surahNum) surahNum = State.currentSurah || 1;
    surahNum = parseInt(surahNum);
    if (isNaN(surahNum) || surahNum < 1 || surahNum > 114) surahNum = 1;

    State.currentSurah = surahNum;

    const surah = State.allSurahs.find(s => s.number === surahNum);
    if (!surah) return;

    // Update header info
    const nameEl = $('readingSurahName');
    const countEl = $('readingAyahCount');
    if (nameEl) nameEl.textContent = `${surah.name} • ${surah.englishName}`;
    if (countEl) countEl.textContent = `${surah.numberOfAyahs} آية • ${surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}`;

    // Update nav buttons state
    ['prevSurahBtn', 'prevSurahBtn2'].forEach(id => {
        const btn = $(id);
        if (btn) btn.disabled = surahNum <= 1;
    });
    ['nextSurahBtn', 'nextSurahBtn2'].forEach(id => {
        const btn = $(id);
        if (btn) btn.disabled = surahNum >= 114;
    });

    // Bookmark button state
    const bkBtn = $('bookmarkSurahBtn');
    if (bkBtn) {
        bkBtn.classList.toggle('active',
            State.bookmarks.some(b => b.surahNum === surahNum && b.ayahNum === 0)
        );
    }

    // Close reading settings panel
    const panel = $('readingSettingsPanel');
    if (panel) panel.style.display = 'none';
    State.readingSettingsOpen = false;
    $('readingSettingsBtn')?.classList.remove('active');

    // Stop audio
    stopAudio();
    const strip = $('audioStrip');
    if (strip) strip.style.display = 'none';

    // Show loading
    const container = $('ayahsContainer');
    if (!container) return;
    container.innerHTML = `
        <div class="reading-loader">
            <div class="loader-spinner"></div>
            <p>جاري تحميل سورة ${surah.name}...</p>
        </div>`;

    // Save last read
    Store.set('lastRead', { surahNum, ayahNum: 1 });

    try {
        const promises = [API.getSurahArabic(surahNum)];
        if (State.settings.translation === 'en') {
            promises.push(API.getSurahTranslation(surahNum));
        }
        const results = await Promise.all(promises);
        const ayahs = results[0];
        const translations = results[1] || [];

        State.currentSurahData = { surah, ayahs, translations };
        renderAyahs(surahNum, ayahs, translations, surah);
        updateStats();

        // Sync reading settings UI
        syncReadingSettingsUI();
    } catch (err) {
        console.error('Error loading surah:', err);
        container.innerHTML = `
            <div class="error-state">
                <div style="font-size:2.5rem;margin-bottom:1rem">⚠️</div>
                <p>تعذّر تحميل السورة</p>
                <small>${navigator.onLine ? 'تحقق من اتصالك بالإنترنت وأعد المحاولة' : 'أنت غير متصل بالإنترنت'}</small>
                <button class="retry-btn" onclick="setupReadingPage(${surahNum})">↻ إعادة المحاولة</button>
            </div>`;
    }
}

function renderAyahs(surahNum, ayahs, translations, surah) {
    const container = $('ayahsContainer');
    if (!container) return;

    const showTranslation = State.settings.translation === 'en' && translations.length > 0;
    const fontSize = State.settings.fontSize;
    const noTashkeel = State.settings.tashkeel === 'off';

    let html = '';

    // Bismillah (except surah 9 Al-Tawbah, and surah 1 starts with it in the text)
    if (surahNum !== 9 && surahNum !== 1) {
        html += `<div class="bismillah-banner">بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ</div>`;
    }

    ayahs.forEach((ayah, i) => {
        const isBookmarked = State.bookmarks.some(
            b => b.surahNum === surahNum && b.ayahNum === ayah.numberInSurah
        );
        const trans = translations[i];
        let text = noTashkeel ? removeTashkeel(ayah.text) : ayah.text;

        html += `
        <div class="ayah-item${isBookmarked ? ' bookmarked' : ''}"
             id="ayah-${ayah.numberInSurah}"
             data-surah="${surahNum}"
             data-ayah="${ayah.numberInSurah}"
             data-text="${escapeAttr(ayah.text)}"
             onclick="onAyahClick(event, this)">
            <div class="ayah-header">
                <div class="ayah-number">${ayah.numberInSurah}</div>
                <div class="ayah-actions">
                    <button class="ayah-action-mini" title="استمع" onclick="event.stopPropagation();playAyahDirect(${surahNum},${ayah.numberInSurah})">🔊</button>
                    <button class="ayah-action-mini${isBookmarked ? ' bookmarked-btn' : ''}" title="حفظ" onclick="event.stopPropagation();bookmarkAyah(${surahNum},${ayah.numberInSurah},'${escapeAttr(ayah.text.substring(0,80))}')">🔖</button>
                </div>
            </div>
            <div class="ayah-text${noTashkeel ? ' no-tashkeel' : ''}" style="font-size:${fontSize}rem">${text}</div>
            ${showTranslation && trans ? `<div class="ayah-translation">${trans.text}</div>` : ''}
        </div>`;
    });

    container.innerHTML = html;

    // Scroll to saved position
    const lastRead = Store.get('lastRead');
    if (lastRead?.surahNum === surahNum && lastRead.ayahNum > 1) {
        const el = document.getElementById(`ayah-${lastRead.ayahNum}`);
        if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    } else {
        // Scroll to top of reading page
        const readingPage = $('readingPage');
        if (readingPage) readingPage.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

function onAyahClick(event, el) {
    // Don't trigger if clicking on action buttons
    if (event.target.classList.contains('ayah-action-mini')) return;

    const surahNum = parseInt(el.dataset.surah);
    const ayahNum = parseInt(el.dataset.ayah);
    const text = el.dataset.text;

    $$('.ayah-item').forEach(a => a.classList.remove('active'));
    el.classList.add('active');
    State.selectedAyah = { surahNum, ayahNum, text };
    Store.set('lastRead', { surahNum, ayahNum });

    showAyahMenu(event, surahNum, ayahNum, text);
}

function showAyahMenu(event, surahNum, ayahNum, text) {
    const menu = $('ayahMenu');
    if (!menu) return;

    menu.style.display = 'block';

    // Smart positioning
    const menuW = 170, menuH = 180;
    let x = event.clientX;
    let y = event.clientY + 10;
    if (x + menuW > window.innerWidth) x = window.innerWidth - menuW - 10;
    if (y + menuH > window.innerHeight) y = event.clientY - menuH - 10;
    if (y < 60) y = 60;

    menu.style.left = x + 'px';
    menu.style.top = y + 'px';

    $('menuPlay').onclick = () => { playAyahDirect(surahNum, ayahNum); closeAyahMenu(); };
    $('menuBookmark').onclick = () => { bookmarkAyah(surahNum, ayahNum, text.substring(0, 100)); closeAyahMenu(); };
    $('menuShare').onclick = () => { shareAyah(surahNum, ayahNum, text); closeAyahMenu(); };
    $('menuCopy').onclick = () => { copyText(text); closeAyahMenu(); };
    $('menuClose').onclick = closeAyahMenu;
}

function closeAyahMenu() {
    const menu = $('ayahMenu');
    if (menu) menu.style.display = 'none';
}

// ═══════════════════════════════════════
// AUDIO PLAYER
// ═══════════════════════════════════════
function initAudio() {
    if (State.audio.el) return;

    State.audio.el = new Audio();
    State.audio.el.preload = 'none';

    State.audio.el.addEventListener('ended', () => {
        if (State.audio.autoplay) playNextAyah();
        else setPlayIcon(false);
    });

    State.audio.el.addEventListener('timeupdate', () => {
        const fill = $('audioProgressFill');
        const time = $('audioTime');
        const el = State.audio.el;
        if (!el.duration || !fill) return;
        fill.style.width = (el.currentTime / el.duration * 100) + '%';
        if (time) time.textContent = formatTime(el.currentTime);
    });

    State.audio.el.addEventListener('play', () => setPlayIcon(true));
    State.audio.el.addEventListener('pause', () => setPlayIcon(false));
    State.audio.el.addEventListener('waiting', () => {
        const btn = $('audioPlayBtn');
        if (btn) btn.textContent = '⏳';
    });
    State.audio.el.addEventListener('canplay', () => setPlayIcon(State.audio.playing));
    State.audio.el.addEventListener('error', (e) => {
        console.warn('Audio error:', e);
        showToast('⚠️ تعذّر تشغيل هذه الآية، جاري الانتقال للتالية...');
        setPlayIcon(false);
        // Try next ayah after a short delay
        if (State.audio.autoplay) setTimeout(playNextAyah, 1500);
    });
}

function setPlayIcon(playing) {
    State.audio.playing = playing;
    const btn = $('audioPlayBtn');
    if (btn) {
        btn.textContent = playing ? '⏸' : '▶';
        btn.classList.toggle('playing', playing);
    }
}

function playAudioForSurah(surahNum) {
    initAudio();
    const strip = $('audioStrip');
    if (strip) strip.style.display = 'flex';

    const reciter = RECITERS[State.settings.reciter] || RECITERS[1];
    const reciterEl = $('audioReciterName');
    if (reciterEl) reciterEl.textContent = reciter.name;

    playAyahAudio(surahNum, 1);
}

function playAyahDirect(surahNum, ayahNum) {
    initAudio();
    const strip = $('audioStrip');
    if (strip) strip.style.display = 'flex';

    const reciter = RECITERS[State.settings.reciter] || RECITERS[1];
    const reciterEl = $('audioReciterName');
    if (reciterEl) reciterEl.textContent = reciter.name;

    playAyahAudio(surahNum, ayahNum);
}

function playAyahAudio(surahNum, ayahNum) {
    initAudio();
    State.audio.surahNum = surahNum;
    State.audio.ayahNum = ayahNum;

    const url = API.getAyahAudioUrl(surahNum, ayahNum, State.settings.reciter);
    State.audio.el.src = url;
    State.audio.el.load();

    const playPromise = State.audio.el.play();
    if (playPromise) {
        playPromise.catch(err => {
            if (err.name !== 'AbortError') {
                console.warn('Audio play failed:', err);
                showToast('⚠️ تعذّر تشغيل الصوت');
                setPlayIcon(false);
            }
        });
    }

    // Highlight playing ayah
    $$('.ayah-item').forEach(el => el.classList.remove('playing'));
    const ayahEl = document.getElementById(`ayah-${ayahNum}`);
    if (ayahEl) {
        ayahEl.classList.add('playing');
        ayahEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        Store.set('lastRead', { surahNum, ayahNum });
    }

    // Update audio info
    const surah = State.allSurahs.find(s => s.number === surahNum);
    const infoEl = $('audioAyahInfo');
    if (infoEl && surah) infoEl.textContent = `${surah.name} • ${surahNum}:${ayahNum}`;
}

function playNextAyah() {
    if (!State.currentSurahData || !State.audio.surahNum) return;
    const ayahs = State.currentSurahData.ayahs;
    const next = State.audio.ayahNum + 1;

    if (next <= ayahs.length) {
        playAyahAudio(State.audio.surahNum, next);
    } else if (State.audio.surahNum < 114) {
        const nextSurah = State.audio.surahNum + 1;
        navigateTo('reading', nextSurah);
        setTimeout(() => playAudioForSurah(nextSurah), 800);
    } else {
        setPlayIcon(false);
        showToast('✅ انتهت التلاوة');
    }
}

function playPrevAyah() {
    if (!State.audio.ayahNum) return;
    const prev = State.audio.ayahNum - 1;
    if (prev >= 1) {
        playAyahAudio(State.audio.surahNum, prev);
    }
}

function toggleAudio() {
    initAudio();
    if (!State.audio.el.src || State.audio.el.src === location.href) {
        playAudioForSurah(State.currentSurah);
        return;
    }
    if (State.audio.playing) {
        State.audio.el.pause();
    } else {
        State.audio.el.play().catch(() => showToast('⚠️ تعذّر تشغيل الصوت'));
    }
}

function stopAudio() {
    if (State.audio.el) {
        State.audio.el.pause();
        State.audio.el.removeAttribute('src');
        State.audio.el.load();
        State.audio.playing = false;
        State.audio.surahNum = null;
        State.audio.ayahNum = null;
    }
    $$('.ayah-item.playing').forEach(el => el.classList.remove('playing'));
    setPlayIcon(false);
}

// ═══════════════════════════════════════
// SEARCH PAGE
// ═══════════════════════════════════════
function setupSearchPage() {
    const input = $('mainSearchInput');
    if (!input) return;
    input.focus();

    const doSearch = () => {
        const q = input.value.trim();
        if (q.length < 2) { showToast('أدخل كلمتين على الأقل'); return; }
        performSearch(q);
    };

    input.onkeydown = (e) => { if (e.key === 'Enter') doSearch(); };
    $('searchBtn').onclick = doSearch;
}

async function performSearch(query) {
    const results = $('searchResults');
    if (!results) return;

    results.innerHTML = `<div class="search-loading"><div class="loader-spinner small" style="margin:0 auto 1rem"></div>جاري البحث عن "${query}"...</div>`;

    try {
        const [arResults, enResults] = await Promise.allSettled([
            API.search(query, 'ar'),
            API.search(query, 'en'),
        ]);

        const ar = arResults.status === 'fulfilled' ? arResults.value : [];
        const en = enResults.status === 'fulfilled' ? enResults.value : [];

        const seen = new Set();
        const merged = [...ar, ...en].filter(r => {
            const key = `${r.surah?.number}-${r.numberInSurah}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        }).slice(0, 40);

        if (!merged.length) {
            results.innerHTML = `<div class="search-no-results">
                <div class="empty-icon">🔍</div>
                <p>لم يتم العثور على نتائج لـ «${query}»</p>
                <small>جرّب كلمات أخرى</small>
            </div>`;
            return;
        }

        results.innerHTML = `<div class="search-count">${merged.length} نتيجة</div>` +
            merged.map(r => {
                const surahName = r.surah?.name || '';
                const surahEnName = r.surah?.englishName || '';
                const surahNum = r.surah?.number || 1;
                const ayahNum = r.numberInSurah || 1;
                return `
                <div class="search-result-card" onclick="navigateTo('reading', ${surahNum})">
                    <div class="src-meta">${surahName} (${surahEnName}) • ${surahNum}:${ayahNum}</div>
                    <div class="src-text">${r.text || ''}</div>
                </div>`;
            }).join('');

    } catch (err) {
        results.innerHTML = `<div class="search-no-results">
            <div class="empty-icon">⚠️</div>
            <p>حدث خطأ أثناء البحث</p>
            <small>تحقق من اتصالك بالإنترنت</small>
        </div>`;
        console.error('Search error:', err);
    }
}

// ═══════════════════════════════════════
// BOOKMARKS
// ═══════════════════════════════════════
function bookmarkAyah(surahNum, ayahNum, text) {
    const idx = State.bookmarks.findIndex(b => b.surahNum === surahNum && b.ayahNum === ayahNum);
    if (idx !== -1) {
        State.bookmarks.splice(idx, 1);
        showToast('تمت إزالة الآية من المحفوظات');
    } else {
        const surah = State.allSurahs.find(s => s.number === surahNum);
        State.bookmarks.unshift({
            surahNum, ayahNum,
            text: text || '',
            surahName: surah?.name || `سورة ${surahNum}`,
            date: new Date().toLocaleDateString('ar-EG'),
        });
        if (State.bookmarks.length > 300) State.bookmarks.pop();
        showToast('✅ تمت إضافة الآية للمحفوظات');
    }
    Store.set('bookmarks', State.bookmarks);
    renderStats();

    // Update icon in reading page
    const el = document.querySelector(`.ayah-item[data-surah="${surahNum}"][data-ayah="${ayahNum}"]`);
    if (el) {
        const isNowBookmarked = State.bookmarks.some(b => b.surahNum === surahNum && b.ayahNum === ayahNum);
        el.classList.toggle('bookmarked', isNowBookmarked);
        const btn = el.querySelector('.ayah-action-mini:last-child');
        if (btn) btn.classList.toggle('bookmarked-btn', isNowBookmarked);
    }
}

function renderBookmarks() {
    const list = $('bookmarksList');
    if (!list) return;

    if (!State.bookmarks.length) {
        list.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">🔖</div>
                <p>لا توجد محفوظات بعد</p>
                <small>اضغط على أي آية أثناء القراءة لإضافتها</small>
            </div>`;
        return;
    }

    list.innerHTML = State.bookmarks.map((b, i) => `
        <div class="bookmark-card" onclick="navigateTo('reading', ${b.surahNum})">
            <div class="bk-icon">🔖</div>
            <div class="bk-content">
                <div class="bk-title">${b.surahName} • ${b.surahNum}:${b.ayahNum}</div>
                <div class="bk-preview">${b.text || 'انقر للقراءة'}</div>
                <div class="bk-date">${b.date}</div>
            </div>
            <button class="bk-remove" onclick="event.stopPropagation();removeBookmark(${i})">✕</button>
        </div>`).join('');
}

function removeBookmark(index) {
    State.bookmarks.splice(index, 1);
    Store.set('bookmarks', State.bookmarks);
    renderBookmarks();
    renderStats();
    showToast('تمت الإزالة');
}

// ═══════════════════════════════════════
// SETTINGS
// ═══════════════════════════════════════
function setupSettingsPage() {
    const darkSwitch = $('darkModeSwitch');
    if (darkSwitch) {
        darkSwitch.checked = State.settings.theme === 'dark';
        darkSwitch.onchange = () => {
            State.settings.theme = darkSwitch.checked ? 'dark' : 'light';
            applyTheme(); saveSettings();
        };
    }

    const reciterSel = $('reciterSelect');
    if (reciterSel) {
        reciterSel.value = State.settings.reciter;
        reciterSel.onchange = () => {
            State.settings.reciter = parseInt(reciterSel.value);
            saveSettings();
            showToast('✅ تم تغيير القارئ');
            // If audio playing, restart with new reciter
            if (State.audio.playing && State.audio.surahNum) {
                stopAudio();
                setTimeout(() => playAudioForSurah(State.audio.surahNum || State.currentSurah), 300);
            }
        };
    }

    $('exportDataBtn')?.addEventListener('click', exportData);
    $('clearDataBtn')?.addEventListener('click', () => {
        if (confirm('هل أنت متأكد من حذف جميع البيانات؟ لا يمكن التراجع.')) {
            localStorage.clear();
            showToast('✅ تم مسح جميع البيانات');
            setTimeout(() => location.reload(), 1000);
        }
    });
}

function applyTheme() {
    document.body.dataset.theme = State.settings.theme;
    const icon = $('themeIcon');
    const label = $('themeLabel');
    if (icon) icon.textContent = State.settings.theme === 'dark' ? '☀️' : '🌙';
    if (label) label.textContent = State.settings.theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي';
}

function saveSettings() { Store.set('settings', State.settings); }

function exportData() {
    const data = {
        bookmarks: State.bookmarks,
        stats: State.stats,
        settings: State.settings,
        exportDate: new Date().toISOString(),
        version: '3.0',
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `quran-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('✅ تم تصدير البيانات');
}

// ═══════════════════════════════════════
// READING SETTINGS PANEL
// ═══════════════════════════════════════
function setupReadingSettings() {
    const btn = $('readingSettingsBtn');
    const panel = $('readingSettingsPanel');
    if (!btn || !panel) return;

    btn.onclick = () => {
        State.readingSettingsOpen = !State.readingSettingsOpen;
        panel.style.display = State.readingSettingsOpen ? 'block' : 'none';
        btn.classList.toggle('active', State.readingSettingsOpen);
    };
}

function syncReadingSettingsUI() {
    $$('[data-size]').forEach(el => el.classList.toggle('active', parseFloat(el.dataset.size) === State.settings.fontSize));
    $$('[data-trans]').forEach(el => el.classList.toggle('active', el.dataset.trans === State.settings.translation));
    $$('[data-tashkeel]').forEach(el => el.classList.toggle('active', el.dataset.tashkeel === State.settings.tashkeel));
}

function bindReadingSettingsBtns() {
    $$('[data-size]').forEach(el => {
        el.onclick = () => {
            $$('[data-size]').forEach(b => b.classList.remove('active'));
            el.classList.add('active');
            State.settings.fontSize = parseFloat(el.dataset.size);
            saveSettings();
            $$('.ayah-text').forEach(a => a.style.fontSize = State.settings.fontSize + 'rem');
        };
    });

    $$('[data-trans]').forEach(el => {
        el.onclick = async () => {
            if (el.dataset.trans === State.settings.translation) return;
            $$('[data-trans]').forEach(b => b.classList.remove('active'));
            el.classList.add('active');
            State.settings.translation = el.dataset.trans;
            saveSettings();
            if (State.currentSurah) await setupReadingPage(State.currentSurah);
        };
    });

    $$('[data-tashkeel]').forEach(el => {
        el.onclick = async () => {
            if (el.dataset.tashkeel === State.settings.tashkeel) return;
            $$('[data-tashkeel]').forEach(b => b.classList.remove('active'));
            el.classList.add('active');
            State.settings.tashkeel = el.dataset.tashkeel;
            saveSettings();
            if (State.currentSurah) await setupReadingPage(State.currentSurah);
        };
    });
}

// ═══════════════════════════════════════
// STATS
// ═══════════════════════════════════════
function updateStats() {
    const today = new Date().toDateString();
    if (State.stats.lastDate !== today) {
        State.stats.sessions++;
        const yesterday = new Date(Date.now() - 86400000).toDateString();
        State.stats.streak = (State.stats.lastDate === yesterday) ? State.stats.streak + 1 : 1;
        State.stats.lastDate = today;
        Store.set('stats', State.stats);
        renderStats();
    }
}

// ═══════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════
function debounce(fn, delay) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
}

function formatTime(secs) {
    if (!secs || isNaN(secs)) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function escapeAttr(str) {
    return (str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function removeTashkeel(text) {
    return text.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED]/g, '');
}

function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => showToast('✅ تم النسخ'));
    } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); showToast('✅ تم النسخ'); }
        catch { showToast('⚠️ فشل النسخ'); }
        ta.remove();
    }
}

function shareAyah(surahNum, ayahNum, text) {
    const surah = State.allSurahs.find(s => s.number === surahNum);
    const shareText = `${text}\n\n﴿ ${surah?.name || ''} ${surahNum}:${ayahNum} ﴾\nالقرآن الكريم`;
    if (navigator.share) {
        navigator.share({ title: 'آية قرآنية', text: shareText })
            .catch(() => copyText(shareText));
    } else {
        copyText(shareText);
    }
}

function updateOnlineStatus() {
    const dot = $('onlineStatus');
    if (!dot) return;
    if (navigator.onLine) {
        dot.className = 'online-dot online';
        dot.title = 'متصل بالإنترنت';
    } else {
        dot.className = 'online-dot offline';
        dot.title = 'غير متصل';
        showToast('⚠️ غير متصل بالإنترنت');
    }
}

// ═══════════════════════════════════════
// EVENT LISTENERS
// ═══════════════════════════════════════
function setupEventListeners() {
    const menuToggle = $('menuToggle');
    const sidebar = $('sidebar');
    const overlay = $('sidebarOverlay');

    function closeSidebar() {
        sidebar?.classList.remove('open');
        overlay?.classList.remove('show');
        menuToggle?.classList.remove('open');
    }

    menuToggle?.addEventListener('click', () => {
        sidebar.classList.toggle('open');
        overlay.classList.toggle('show');
        menuToggle.classList.toggle('open');
    });
    overlay?.addEventListener('click', closeSidebar);

    $$('.nav-item, .bnb-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const page = item.dataset.page;
            if (page) { navigateTo(page); closeSidebar(); }
        });
    });

    $('backBtn')?.addEventListener('click', () => navigateTo('surahs'));

    ['prevSurahBtn', 'prevSurahBtn2'].forEach(id => {
        $(id)?.addEventListener('click', () => {
            if (State.currentSurah > 1) navigateTo('reading', State.currentSurah - 1);
        });
    });

    ['nextSurahBtn', 'nextSurahBtn2'].forEach(id => {
        $(id)?.addEventListener('click', () => {
            if (State.currentSurah < 114) navigateTo('reading', State.currentSurah + 1);
        });
    });

    $('playAudioBtn')?.addEventListener('click', () => {
        const strip = $('audioStrip');
        if (!strip) return;
        if (strip.style.display === 'none' || strip.style.display === '') {
            strip.style.display = 'flex';
            playAudioForSurah(State.currentSurah);
        } else {
            toggleAudio();
        }
    });

    $('audioPlayBtn')?.addEventListener('click', toggleAudio);
    $('audioPrevBtn')?.addEventListener('click', playPrevAyah);
    $('audioNextBtn')?.addEventListener('click', playNextAyah);
    $('audioCloseBtn')?.addEventListener('click', () => {
        stopAudio();
        const strip = $('audioStrip');
        if (strip) strip.style.display = 'none';
    });

    $('audioProgressBar')?.addEventListener('click', (e) => {
        if (!State.audio.el?.duration) return;
        const rect = e.currentTarget.getBoundingClientRect();
        State.audio.el.currentTime = ((e.clientX - rect.left) / rect.width) * State.audio.el.duration;
    });

    $('bookmarkSurahBtn')?.addEventListener('click', () => {
        if (!State.currentSurah) return;
        const surah = State.allSurahs.find(s => s.number === State.currentSurah);
        bookmarkAyah(State.currentSurah, 0, surah?.name || '');
        $('bookmarkSurahBtn').classList.toggle('active',
            State.bookmarks.some(b => b.surahNum === State.currentSurah && b.ayahNum === 0)
        );
    });

    $('clearBookmarksBtn')?.addEventListener('click', () => {
        if (!State.bookmarks.length) return;
        if (confirm('هل تريد مسح جميع المحفوظات؟')) {
            State.bookmarks = [];
            Store.set('bookmarks', []);
            renderBookmarks(); renderStats();
            showToast('✅ تم مسح المحفوظات');
        }
    });

    $('themeToggleBtn')?.addEventListener('click', () => {
        State.settings.theme = State.settings.theme === 'dark' ? 'light' : 'dark';
        applyTheme(); saveSettings();
    });

    // Close ayah menu on outside click
    document.addEventListener('click', (e) => {
        const menu = $('ayahMenu');
        if (menu?.style.display !== 'none' && !menu.contains(e.target)) closeAyahMenu();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { closeAyahMenu(); }
        if (State.currentPage !== 'reading') return;
        if (e.key === 'ArrowLeft' && State.currentSurah < 114) navigateTo('reading', State.currentSurah + 1);
        if (e.key === 'ArrowRight' && State.currentSurah > 1) navigateTo('reading', State.currentSurah - 1);
        if (e.key === ' ') { e.preventDefault(); toggleAudio(); }
    });

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
}

// ═══════════════════════════════════════
// INIT
// ═══════════════════════════════════════
async function init() {
    updateLoadingBar(10, 'تهيئة التطبيق...');

    // Load saved state
    const savedSettings = Store.get('settings');
    if (savedSettings) Object.assign(State.settings, savedSettings);
    State.bookmarks = Store.get('bookmarks', []);
    State.stats = Store.get('stats', { sessions: 0, streak: 0, lastDate: null });

    applyTheme();
    updateLoadingBar(25, 'تحميل قائمة السور...');

    try {
        State.allSurahs = await API.getAllSurahs();
        updateLoadingBar(80, 'تجهيز الواجهة...');
    } catch (err) {
        console.error('Failed to load surahs:', err);
        State.allSurahs = FALLBACK_SURAHS;
        updateLoadingBar(80, 'تعذّر الاتصال، تحميل بيانات افتراضية...');
        showToast('⚠️ تحميل جزئي – تحقق من الإنترنت');
    }

    setupEventListeners();
    setupReadingSettings();
    bindReadingSettingsBtns();
    syncReadingSettingsUI();

    updateLoadingBar(100, 'جاهز!');
    await new Promise(r => setTimeout(r, 400));

    $('loadingScreen').classList.add('hide');
    $('app').style.display = 'flex';

    navigateTo('home');
    updateOnlineStatus();

    // Handle URL param
    const urlParams = new URLSearchParams(location.search);
    const surahParam = urlParams.get('surah');
    if (surahParam) {
        const n = parseInt(surahParam);
        if (n >= 1 && n <= 114) setTimeout(() => navigateTo('reading', n), 200);
    }
}

// ═══════════════════════════════════════
// FALLBACK DATA
// ═══════════════════════════════════════
const FALLBACK_SURAHS = [
    { number: 1,   name: 'الفاتحة',  englishName: 'Al-Fatiha',   englishNameTranslation: 'The Opening',       numberOfAyahs: 7,   revelationType: 'Meccan' },
    { number: 2,   name: 'البقرة',   englishName: 'Al-Baqarah',  englishNameTranslation: 'The Cow',           numberOfAyahs: 286, revelationType: 'Medinan' },
    { number: 3,   name: 'آل عمران', englishName: "Ali 'Imran",  englishNameTranslation: 'Family of Imran',   numberOfAyahs: 200, revelationType: 'Medinan' },
    { number: 4,   name: 'النساء',   englishName: 'An-Nisa',     englishNameTranslation: 'The Women',         numberOfAyahs: 176, revelationType: 'Medinan' },
    { number: 5,   name: 'المائدة',  englishName: 'Al-Maidah',   englishNameTranslation: 'The Table Spread',  numberOfAyahs: 120, revelationType: 'Medinan' },
    { number: 6,   name: 'الأنعام',  englishName: 'Al-Anam',     englishNameTranslation: 'The Cattle',        numberOfAyahs: 165, revelationType: 'Meccan' },
    { number: 7,   name: 'الأعراف',  englishName: 'Al-Araf',     englishNameTranslation: 'The Heights',       numberOfAyahs: 206, revelationType: 'Meccan' },
    { number: 9,   name: 'التوبة',   englishName: 'At-Tawbah',   englishNameTranslation: 'The Repentance',    numberOfAyahs: 129, revelationType: 'Medinan' },
    { number: 12,  name: 'يوسف',     englishName: 'Yusuf',       englishNameTranslation: 'Joseph',            numberOfAyahs: 111, revelationType: 'Meccan' },
    { number: 18,  name: 'الكهف',    englishName: 'Al-Kahf',     englishNameTranslation: 'The Cave',          numberOfAyahs: 110, revelationType: 'Meccan' },
    { number: 19,  name: 'مريم',     englishName: 'Maryam',      englishNameTranslation: 'Mary',              numberOfAyahs: 98,  revelationType: 'Meccan' },
    { number: 36,  name: 'يس',       englishName: 'Ya-Sin',      englishNameTranslation: 'Ya Sin',            numberOfAyahs: 83,  revelationType: 'Meccan' },
    { number: 55,  name: 'الرحمن',   englishName: 'Ar-Rahman',   englishNameTranslation: 'The Beneficent',    numberOfAyahs: 78,  revelationType: 'Medinan' },
    { number: 56,  name: 'الواقعة',  englishName: 'Al-Waqiah',   englishNameTranslation: 'The Inevitable',    numberOfAyahs: 96,  revelationType: 'Meccan' },
    { number: 67,  name: 'الملك',    englishName: 'Al-Mulk',     englishNameTranslation: 'The Sovereignty',   numberOfAyahs: 30,  revelationType: 'Meccan' },
    { number: 76,  name: 'الإنسان',  englishName: 'Al-Insan',    englishNameTranslation: 'The Human',         numberOfAyahs: 31,  revelationType: 'Medinan' },
    { number: 78,  name: 'النبأ',    englishName: 'An-Naba',     englishNameTranslation: 'The Tidings',       numberOfAyahs: 40,  revelationType: 'Meccan' },
    { number: 112, name: 'الإخلاص',  englishName: 'Al-Ikhlas',   englishNameTranslation: 'The Sincerity',     numberOfAyahs: 4,   revelationType: 'Meccan' },
    { number: 113, name: 'الفلق',    englishName: 'Al-Falaq',    englishNameTranslation: 'The Daybreak',      numberOfAyahs: 5,   revelationType: 'Meccan' },
    { number: 114, name: 'الناس',    englishName: 'An-Nas',      englishNameTranslation: 'Mankind',           numberOfAyahs: 6,   revelationType: 'Meccan' },
];

// ═══════════════════════════════════════
// EXPOSE GLOBALS
// ═══════════════════════════════════════
window.navigateTo = navigateTo;
window.bookmarkAyah = bookmarkAyah;
window.removeBookmark = removeBookmark;
window.closeAyahMenu = closeAyahMenu;
window.playAyahDirect = playAyahDirect;

document.addEventListener('DOMContentLoaded', init);