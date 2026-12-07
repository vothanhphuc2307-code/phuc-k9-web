/* ============================================================================
 * PHÚC K9 — MUSIC STUDIO & 4K WALLPAPER ENGINE (V78)
 * - Dedicated full-page tab (#tab-music): V-Pop Hot, Funk/Phonk Hot, Lofi & Piano
 * - Hybrid Engine: YouTube IFrame API + HTML5 MP3 Stream + Offline Web Audio Synth + Rain Layer
 * - Features: 3-state Loop (All/One/Off), Shuffle, Favorites, Sleep Timer, MV Toggle,
 *   Diacritic-free instant search, Online YouTube Music Search, YouTube URL Paste & Save
 * - Persistent Cross-Tab Mini Player + Headphone Welcome Modal + 4K Wallpaper Switcher
 * ============================================================================ */
(function () {
  'use strict';

  const STORAGE_WP_KEY = 'pk9_wallpaper_v77';
  const STORAGE_MUSIC_KEY = 'pk9_music_pref_v78';
  const STORAGE_FAVS_KEY = 'pk9_music_favs_v1';
  const STORAGE_CUSTOM_KEY = 'pk9_music_custom_v1';
  const STORAGE_WELCOME_KEY = 'pk9_headphone_notice_v77_seen';

  const WALLPAPER_PRESETS = [
    { id: 'auto', name: 'Tự động theo Sáng / Tối', sub: 'Tự chuyển Nền trời xanh / Cực quang 4K', preview: '/assets/wallpapers/wp-sky-light.webp', url: null },
    { id: 'sky', name: 'Bầu Trời Quang Đãng 4K', sub: 'Sáng nhẹ, thoáng mắt ôn bài', preview: '/assets/wallpapers/wp-sky-light.webp', url: '/assets/wallpapers/wp-sky-light.webp', darkText: false },
    { id: 'aurora', name: 'Cực Quang Bắc Cực 4K', sub: 'Tập trung sâu ban đêm', preview: '/assets/wallpapers/wp-aurora-dark.webp', url: '/assets/wallpapers/wp-aurora-dark.webp', darkText: true },
    { id: 'tokyo', name: 'Phố Đêm Neon 4K', sub: 'LoFi Chill Cyberpunk', preview: '/assets/wallpapers/wp-tokyo-night.webp', url: '/assets/wallpapers/wp-tokyo-night.webp', darkText: true },
    { id: 'nebula', name: 'Tinh Vân Vũ Trụ 4K', sub: 'Đấu trường Xếp Hạng', preview: '/assets/wallpapers/wp-nebula-bxh.webp', url: '/assets/wallpapers/wp-nebula-bxh.webp', darkText: true },
    { id: 'mountain', name: 'Đỉnh Núi Bình Minh 4K', sub: 'Khí thế Chinh Phục 9+', preview: '/assets/wallpapers/wp-mountain-exam.webp', url: '/assets/wallpapers/wp-mountain-exam.webp', darkText: false },
    { id: 'forest', name: 'Rừng Xanh Tĩnh Lặng 4K', sub: 'Giảm mỏi mắt ôn lâu', preview: '/assets/wallpapers/wp-forest-calm.webp', url: '/assets/wallpapers/wp-forest-calm.webp', darkText: true },
    { id: 'sunset', name: 'Hoàng Hôn Rực Cháy 4K', sub: 'Bứt tốc 30 ngày cuối', preview: '/assets/wallpapers/wp-sunset-fire.webp', url: '/assets/wallpapers/wp-sunset-fire.webp', darkText: true }
  ];

  const CATEGORY_META = [
    { id: 'all', label: '🔥 Tất cả', desc: 'Toàn bộ kho nhạc tuyển chọn' },
    { id: 'vpop', label: '🇻🇳 Nhạc Việt Hot', desc: 'V-Pop đang thịnh hành' },
    { id: 'funk', label: '⚡ Funk / Phonk', desc: 'Cày đề tốc độ & kéo mood' },
    { id: 'lofi', label: '☕ Lofi Không Lời', desc: 'Êm dịu, tập trung sâu' },
    { id: 'piano', label: '🎹 Piano & Anime', desc: 'Nhạc không lời bất hủ' },
    { id: 'usuk', label: '🌍 US-UK & EDM', desc: 'Hit quốc tế & EDM kéo mood' },
    { id: 'fav', label: '❤️ Yêu thích', desc: 'Bài bạn đã thả tim' },
    { id: 'custom', label: '📌 Đã lưu', desc: 'Link YouTube / Tìm kiếm đã lưu' }
  ];

  const CURATED_TRACKS = [
    // === V-POP HOT TREND (32) ===
    { id: 'vp-1', title: 'Đừng Làm Trái Tim Anh Đau', artist: 'Sơn Tùng M-TP', cat: 'vpop', type: 'yt', ytId: 'abPmZCZZrFA', duration: '04:39', tag: 'Hot Trend', color: '#0ea5e9' },
    { id: 'vp-2', title: 'Chúng Ta Của Tương Lai', artist: 'Sơn Tùng M-TP', cat: 'vpop', type: 'yt', ytId: 'zoEtcR5EW08', duration: '04:09', tag: 'Top Chart', color: '#6366f1' },
    { id: 'vp-3', title: 'Mất Kết Nối', artist: 'Dương Domic', cat: 'vpop', type: 'yt', ytId: '7ig2lXjozdw', duration: '03:28', tag: 'Viral', color: '#3b82f6' },
    { id: 'vp-4', title: 'Tràn Bộ Nhớ', artist: 'Dương Domic', cat: 'vpop', type: 'yt', ytId: 'GpmOn4RyzZI', duration: '02:55', tag: 'Viral', color: '#8b5cf6' },
    { id: 'vp-5', title: 'Lệ Lưu Ly', artist: 'Vũ Phụng Tiên x DT Tập Rap', cat: 'vpop', type: 'yt', ytId: '1OJQdxT6WHE', duration: '03:21', tag: 'TikTok Hit', color: '#ec4899' },
    { id: 'vp-6', title: 'Cắt Đôi Nỗi Sầu', artist: 'Tăng Duy Tân', cat: 'vpop', type: 'yt', ytId: '5PvzGDU8WjM', duration: '03:03', tag: 'Remix Mood', color: '#f43f5e' },
    { id: 'vp-7', title: 'Bật Tình Yêu Lên', artist: 'Tăng Duy Tân x Hòa Minzy', cat: 'vpop', type: 'yt', ytId: 'zepHPnUDROE', duration: '03:44', tag: 'Chill Pop', color: '#f97316' },
    { id: 'vp-8', title: 'Chịu Cách Mình Nói Thua', artist: 'RHYDER (feat. BAN, COOLKID)', cat: 'vpop', type: 'yt', ytId: 'fyMgBQioTLo', duration: '03:27', tag: 'Rap Việt', color: '#a855f7' },
    { id: 'vp-9', title: 'Không Ra Gì', artist: 'Trúc Nhân', cat: 'vpop', type: 'yt', ytId: 'dm5-tn1Rug0', duration: '04:10', tag: 'Mới Hot', color: '#eab308' },
    { id: 'vp-10', title: 'Id 072019', artist: 'W/n', cat: 'vpop', type: 'yt', ytId: 'vPz8ftK_4bk', duration: '04:32', tag: '3107 Vibe', color: '#14b8a6' },
    { id: 'vp-11', title: 'Nâng Chén Tiêu Sầu', artist: 'Bích Phương', cat: 'vpop', type: 'yt', ytId: 'XmC2wvVsVDk', duration: '03:38', tag: 'Cổ Phong', color: '#ef4444' },
    { id: 'vp-12', title: 'Đừng Ai Nhắc Về Anh Ấy', artist: 'Trà My Idol', cat: 'vpop', type: 'yt', ytId: 'ukHK1GVyr0I', duration: '04:35', tag: 'Ballad', color: '#64748b' },
    { id: 'vp-13', title: 'Ngáo Ngơ', artist: 'Anh Trai "Say Hi"', cat: 'vpop', type: 'yt', ytId: 'SeWt7IpZ0CA', duration: '04:40', tag: 'Hot Hit', color: '#06b6d4' },
    { id: 'vp-14', title: 'See Tình', artist: 'Hoàng Thùy Linh', cat: 'vpop', type: 'yt', ytId: 'okz5RIZRT0U', duration: '03:05', tag: 'Global Hit', color: '#ec4899' },
    { id: 'vp-15', title: 'Không Thể Say', artist: 'HIEUTHUHAI', cat: 'vpop', type: 'yt', ytId: 'i0nd3NPJ4MI', duration: '04:21', tag: 'Rap/Pop', color: '#3b82f6' },
    { id: 'vp-16', title: 'Ngủ Một Mình (ft. Negav)', artist: 'HIEUTHUHAI', cat: 'vpop', type: 'yt', ytId: 'STjzkjnLlZ4', duration: '03:41', tag: 'Hot Trend', color: '#8b5cf6' },
    { id: 'vp-17', title: 'Thủy Triều (Live)', artist: 'Quang Hùng MasterD', cat: 'vpop', type: 'yt', ytId: 'yJZ8TN1eBHU', duration: '03:37', tag: 'Viral', color: '#06b6d4' },
    { id: 'vp-18', title: 'Catch Me If You Can', artist: 'Quang Hùng MasterD x Negav', cat: 'vpop', type: 'yt', ytId: 'j9bX4Nvtk9M', duration: '05:30', tag: 'Say Hi', color: '#0ea5e9' },
    { id: 'vp-19', title: 'Giá Như', artist: 'SOOBIN', cat: 'vpop', type: 'yt', ytId: 'Vxm7pGMPics', duration: '03:00', tag: 'R&B Hot', color: '#6366f1' },
    { id: 'vp-20', title: 'Từng Quen', artist: 'Wren Evans', cat: 'vpop', type: 'yt', ytId: 'Vr57c5fz2i0', duration: '02:55', tag: 'Gen Z Hit', color: '#ec4899' },
    { id: 'vp-21', title: 'Nếu Lúc Đó', artist: 'tlinh', cat: 'vpop', type: 'yt', ytId: 'hMwJggT9WSY', duration: '04:24', tag: 'Top Chart', color: '#f43f5e' },
    { id: 'vp-22', title: 'Chìm Sâu (ft. Trung Trần)', artist: 'RPT MCK', cat: 'vpop', type: 'yt', ytId: 'Yw9Ra2UiVLw', duration: '02:39', tag: 'Rap Việt', color: '#8b5cf6' },
    { id: 'vp-23', title: 'Đánh Đổi (ft. MCK)', artist: 'Obito', cat: 'vpop', type: 'yt', ytId: 'EYSegIgigd4', duration: '03:52', tag: 'Rap Chill', color: '#f97316' },
    { id: 'vp-24', title: 'An Thần (ft. Thắng)', artist: 'Low G', cat: 'vpop', type: 'yt', ytId: 'J7eYhM6wXPo', duration: '03:36', tag: 'Rap Việt', color: '#10b981' },
    { id: 'vp-25', title: 'Những Lời Hứa Bỏ Quen', artist: 'Vũ. x Dear Jane', cat: 'vpop', type: 'yt', ytId: 'h6RONxjPBf4', duration: '04:19', tag: 'Indie Chill', color: '#0ea5e9' },
    { id: 'vp-26', title: 'Bước Qua Nhau', artist: 'Vũ.', cat: 'vpop', type: 'yt', ytId: 'ixdSsW5n2rI', duration: '05:37', tag: 'Indie Hit', color: '#6366f1' },
    { id: 'vp-27', title: 'Nàng Thơ', artist: 'Hoàng Dũng', cat: 'vpop', type: 'yt', ytId: 'Zzn9-ATB9aU', duration: '05:06', tag: 'Ballad', color: '#14b8a6' },
    { id: 'vp-28', title: 'Mang Tiền Về Cho Mẹ', artist: 'Đen Vâu ft. Nguyên Thảo', cat: 'vpop', type: 'yt', ytId: 'UVbv-PJXm14', duration: '06:42', tag: 'Rap Việt', color: '#eab308' },
    { id: 'vp-29', title: 'Vùng Ký Ức', artist: 'Chillies', cat: 'vpop', type: 'yt', ytId: 'T0sHaz4H9MQ', duration: '05:29', tag: 'Indie Rock', color: '#3b82f6' },
    { id: 'vp-30', title: 'Thanh Xuân', artist: 'Da LAB', cat: 'vpop', type: 'yt', ytId: 'GgQFO8dL5XQ', duration: '04:01', tag: 'Youth Hit', color: '#06b6d4' },
    { id: 'vp-31', title: 'Hãy Trao Cho Anh (ft. Snoop Dogg)', artist: 'Sơn Tùng M-TP', cat: 'vpop', type: 'yt', ytId: 'knW7-x7Y7RE', duration: '04:23', tag: 'Siêu Hit', color: '#f97316' },
    { id: 'vp-32', title: 'Vũ Trụ Có Anh (ft. Pháo)', artist: 'Phương Mỹ Chi x DTAP', cat: 'vpop', type: 'yt', ytId: 'V1ah6tmNUz8', duration: '04:39', tag: 'Folk Pop', color: '#ec4899' },

    // === FUNK / PHONK HOT (25) ===
    { id: 'fk-1', title: 'SLAY!', artist: 'Eternxlkz', cat: 'funk', type: 'yt', ytId: 'A3xxG5zHuCA', duration: '01:56', tag: 'Brazilian Funk', color: '#ef4444' },
    { id: 'fk-2', title: 'MONTAGEM TOMADA', artist: 'MXZI', cat: 'funk', type: 'yt', ytId: 'KgayxOF4Y7E', duration: '01:21', tag: 'Top Phonk', color: '#f97316' },
    { id: 'fk-3', title: 'PASSO BEM SOLTO', artist: 'ATLXS', cat: 'funk', type: 'yt', ytId: 'CsrsR_sC2jE', duration: '01:55', tag: 'TikTok Viral', color: '#eab308' },
    { id: 'fk-4', title: 'AUTOMOTIVO BIBI FOGOSA', artist: 'Bibi Babydoll', cat: 'funk', type: 'yt', ytId: 'u6I2rJm0Xhc', duration: '01:35', tag: 'High Energy', color: '#f43f5e' },
    { id: 'fk-5', title: 'MTG QUERO TE VER', artist: 'DJ JZ', cat: 'funk', type: 'yt', ytId: 'dJM5DN1mMls', duration: '02:10', tag: 'Funk Bass', color: '#a855f7' },
    { id: 'fk-6', title: 'MONTAGEM XONADA', artist: 'MXZI x Dj Samir', cat: 'funk', type: 'yt', ytId: 'Y28Y1iLki5o', duration: '01:28', tag: 'Edit Trend', color: '#6366f1' },
    { id: 'fk-7', title: 'FUNK DO BOUNCE', artist: 'Ariis', cat: 'funk', type: 'yt', ytId: 'f8-L-l889qM', duration: '01:42', tag: 'Speedrun', color: '#06b6d4' },
    { id: 'fk-8', title: 'DANÇA DO VERÃO', artist: 'Phonk Brasil', cat: 'funk', type: 'yt', ytId: 'qlzcHe_gusE', duration: '01:52', tag: 'Hype', color: '#10b981' },
    { id: 'fk-9', title: 'MONTAGEM PR FUNK', artist: 'S3BZS', cat: 'funk', type: 'yt', ytId: '-dhx7Hnu-wo', duration: '01:48', tag: 'Phonk', color: '#8b5cf6' },
    { id: 'fk-10', title: 'METAMORPHOSIS', artist: 'INTERWORLD', cat: 'funk', type: 'yt', ytId: 'w-sQRS-Lc9k', duration: '02:23', tag: 'Classic Phonk', color: '#64748b' },
    { id: 'fk-11', title: 'RAPTURE', artist: 'INTERWORLD', cat: 'funk', type: 'yt', ytId: 'ao4RCon11eY', duration: '02:45', tag: 'Dark Focus', color: '#334155' },
    { id: 'fk-12', title: 'Masha Ultrafunk', artist: 'HISTED x TXVSTERPLAYA', cat: 'funk', type: 'yt', ytId: 'PTZgxW_3LIQ', duration: '01:54', tag: 'Ultra Funk', color: '#e11d48' },
    { id: 'fk-13', title: 'MURDER IN MY MIND (1H Loop)', artist: 'KORDHELL', cat: 'funk', type: 'yt', ytId: 'm88ylzoRZ9M', duration: '60:27', tag: 'Phonk Hit', color: '#ef4444' },
    { id: 'fk-14', title: 'Close Eyes (Slowed + Reverb)', artist: 'DVRST', cat: 'funk', type: 'yt', ytId: 'S8-z26rBPLw', duration: '02:24', tag: 'Drift Phonk', color: '#6366f1' },
    { id: 'fk-15', title: 'Sahara', artist: 'Hensonn', cat: 'funk', type: 'yt', ytId: 'pIZ0QRWK0zg', duration: '02:52', tag: 'Phonk Classic', color: '#f97316' },
    { id: 'fk-16', title: 'RAVE', artist: 'Dxrk ダーク', cat: 'funk', type: 'yt', ytId: 'Hhiau791v0w', duration: '02:50', tag: 'Gym/Study', color: '#a855f7' },
    { id: 'fk-17', title: 'NEON BLADE', artist: 'MoonDeity', cat: 'funk', type: 'yt', ytId: 'dvQJIgjlR3I', duration: '04:27', tag: 'Phonk', color: '#ec4899' },
    { id: 'fk-18', title: 'vendetta!', artist: 'MUPP & Sadfriendd', cat: 'funk', type: 'yt', ytId: 'fuUbfIg8lgc', duration: '01:48', tag: 'Speed Phonk', color: '#f43f5e' },
    { id: 'fk-19', title: 'MONTAGEM CORAL', artist: 'DJ Holanda x MC GW', cat: 'funk', type: 'yt', ytId: 'yxzHzspf3RU', duration: '02:26', tag: 'Brazilian Funk', color: '#eab308' },
    { id: 'fk-20', title: 'FUNK UNIVERSO', artist: 'Irokz', cat: 'funk', type: 'yt', ytId: 'sOHPHVJBvf4', duration: '02:07', tag: 'Funk Viral', color: '#0ea5e9' },
    { id: 'fk-21', title: 'AVANGARD (Slowed)', artist: 'LONOWN', cat: 'funk', type: 'yt', ytId: 'qwzZ5ViZans', duration: '03:19', tag: 'Dark Phonk', color: '#334155' },
    { id: 'fk-22', title: 'Life In Rio', artist: 'Slowboy x NUEKI', cat: 'funk', type: 'yt', ytId: 'lg7Qe6VoLFE', duration: '01:35', tag: 'Rio Funk', color: '#10b981' },
    { id: 'fk-23', title: 'PRINCE OF DARKNESS', artist: 'SHADXWBXRN x KXNVRA', cat: 'funk', type: 'yt', ytId: '59fzO8BIwDg', duration: '02:04', tag: 'Phonk', color: '#64748b' },
    { id: 'fk-24', title: 'MONTAGEM PR FUNK (Slowed)', artist: 'S3BZS', cat: 'funk', type: 'yt', ytId: '2ujKX1tQmI0', duration: '01:24', tag: 'Funk Bass', color: '#8b5cf6' },
    { id: 'fk-25', title: 'Disaster', artist: 'KSLV', cat: 'funk', type: 'yt', ytId: 'Pnq1_3BXIqA', duration: '01:25', tag: 'High Energy', color: '#ef4444' },

    // === LOFI KHÔNG LỜI (18) ===
    { id: 'lf-1', title: 'Shuttle — Đêm Ôn Thi', artist: 'Slxt Sync • Không lời', cat: 'lofi', type: 'mp3', src: 'https://archive.org/download/jamendo-612992/01-2274653-Slxt%20Sync-Shuttle.mp3', thumb: '/assets/wallpapers/wp-tokyo-night.webp', duration: '02:26', tag: 'MP3 Mượt', color: '#0284c7' },
    { id: 'lf-2', title: 'Full Moon — Lofi Tĩnh Lặng', artist: 'Slxt Sync • Không lời', cat: 'lofi', type: 'mp3', src: 'https://archive.org/download/jamendo-612992/03-2274652-Slxt%20Sync-full%20moon.mp3', thumb: '/assets/wallpapers/wp-aurora-dark.webp', duration: '02:21', tag: 'MP3 Mượt', color: '#6366f1' },
    { id: 'lf-3', title: 'Chill Carpet — Cafe Sáng', artist: 'Slxt Sync • Không lời', cat: 'lofi', type: 'mp3', src: 'https://archive.org/download/jamendo-612992/05-2274650-Slxt%20Sync-chill%20carpet.mp3', thumb: '/assets/wallpapers/wp-coastal-study.webp', duration: '02:20', tag: 'MP3 Mượt', color: '#0ea5e9' },
    { id: 'lf-4', title: 'Green Background — Tập Trung', artist: 'Slxt Sync • Không lời', cat: 'lofi', type: 'mp3', src: 'https://archive.org/download/jamendo-612992/02-2274654-Slxt%20Sync-green%20background.mp3', thumb: '/assets/wallpapers/wp-forest-calm.webp', duration: '02:22', tag: 'MP3 Mượt', color: '#10b981' },
    { id: 'lf-5', title: 'Elevation Flow — Giải Toán', artist: 'Slxt Sync • Không lời', cat: 'lofi', type: 'mp3', src: 'https://archive.org/download/jamendo-612992/04-2274651-Slxt%20Sync-elevation.mp3', thumb: '/assets/wallpapers/wp-mountain-exam.webp', duration: '02:49', tag: 'MP3 Mượt', color: '#8b5cf6' },
    { id: 'lf-6', title: '1 A.M Study Session (Lofi Mix)', artist: 'Lofi Girl • Không lời', cat: 'lofi', type: 'yt', ytId: 'lTRiuFIWV54', duration: '61:15', tag: 'Deep Focus', color: '#f59e0b' },
    { id: 'lf-7', title: '3 A.M Coding & Study Lofi', artist: 'Lofi Girl • Không lời', cat: 'lofi', type: 'yt', ytId: 'CLeZyIID9Bo', duration: '60:00', tag: 'Night Desk', color: '#3b82f6' },
    { id: 'lf-8', title: 'Rainy Night Coffee Lofi Beats', artist: 'Cozy Lofi Studio • Không lời', cat: 'lofi', type: 'yt', ytId: '9kzE8isXlQY', duration: '58:20', tag: 'Mưa Rơi', color: '#06b6d4' },
    { id: 'lf-9', title: 'Midnight Library Study Chill', artist: 'Chill Studio • Không lời', cat: 'lofi', type: 'yt', ytId: 'Q74YUAxqs00', duration: '45:00', tag: 'Library', color: '#7c3aed' },
    { id: 'lf-10', title: 'Sóng Alpha Piano & Mưa (Offline)', artist: 'Phúc K9 Audio Synth • Không quảng cáo', cat: 'lofi', type: 'synth', thumb: '/assets/wallpapers/wp-sakura-dusk.webp', duration: '∞', tag: 'Offline 0ms', color: '#14b8a6' },
    { id: 'lf-11', title: '1 Hour Relax & Study Lofi', artist: 'Chill Pills Studio • Không lời', cat: 'lofi', type: 'yt', ytId: 'vWjl07A3rZg', duration: '60:04', tag: 'Lofi Study', color: '#0ea5e9' },
    { id: 'lf-12', title: '90s Japanese Lofi Hip Hop', artist: 'LoFi Tokyo • Không lời', cat: 'lofi', type: 'yt', ytId: 'AMcVJmb5mvk', duration: '182:18', tag: 'Japan Lofi', color: '#f97316' },
    { id: 'lf-13', title: 'Synthwave Study Session', artist: 'Vaporwave FM • Không lời', cat: 'lofi', type: 'yt', ytId: 'utT6c323pxo', duration: '47:27', tag: 'Synthwave', color: '#a855f7' },
    { id: 'lf-14', title: 'Rainy Jazz Coffee Shop', artist: 'Coffee Shop Vibes • Không lời', cat: 'lofi', type: 'yt', ytId: 'NJuSStkIZBg', duration: '214:00', tag: 'Cozy Jazz', color: '#14b8a6' },
    { id: 'lf-15', title: 'Piano Học Bài & Thư Giãn', artist: 'Alice Piano • Lofi Việt', cat: 'lofi', type: 'yt', ytId: 'goaMCzXDFWk', duration: '134:35', tag: 'Lofi Việt', color: '#3b82f6' },
    { id: 'lf-16', title: 'Late Night Chill Lofi', artist: 'Lofi Tone Art • Không lời', cat: 'lofi', type: 'yt', ytId: 'IvNDR1wJJKQ', duration: '709:59', tag: 'Midnight', color: '#6366f1' },
    { id: 'lf-17', title: 'Ghibli Lofi Hip Hop Beats', artist: 'Flow Music • Không lời', cat: 'lofi', type: 'yt', ytId: '3nNhbQ0Lp_0', duration: '76:07', tag: 'Ghibli Lofi', color: '#10b981' },
    { id: 'lf-18', title: 'Deep Space Ambient Focus', artist: 'Space Focus • Không lời', cat: 'lofi', type: 'yt', ytId: 'HN2HNmpx0Tc', duration: '183:04', tag: 'Deep Focus', color: '#334155' },

    // === PIANO & ANIME KHÔNG LỜI (16) ===
    { id: 'pn-1', title: 'River Flows in You', artist: 'Yiruma • Piano Solo', cat: 'piano', type: 'yt', ytId: '7maJOI3QMu0', duration: '03:08', tag: 'Bất Hủ', color: '#0284c7' },
    { id: 'pn-2', title: 'Kiss the Rain', artist: 'Yiruma • Piano Solo', cat: 'piano', type: 'yt', ytId: 'imGaOIm5HOk', duration: '04:15', tag: 'Thư Giãn', color: '#6366f1' },
    { id: 'pn-3', title: 'Nắng Ấm Xa Dần (Piano Cover)', artist: 'Piano Việt • Không lời', cat: 'piano', type: 'yt', ytId: 'etbtS0rTvZg', duration: '03:42', tag: 'V-Pop Piano', color: '#f59e0b' },
    { id: 'pn-4', title: "One Summer's Day (Spirited Away)", artist: 'Joe Hisaishi • Ghibli Piano', cat: 'piano', type: 'yt', ytId: '0kfdim-wLds', duration: '04:02', tag: 'Ghibli', color: '#10b981' },
    { id: 'pn-5', title: 'Merry-Go-Round of Life', artist: 'Joe Hisaishi • Ghibli Waltz', cat: 'piano', type: 'yt', ytId: 'arkD2mFTGMo', duration: '05:10', tag: 'Anime Classic', color: '#8b5cf6' },
    { id: 'pn-6', title: 'Suzume (Piano Instrumental)', artist: 'RADWIMPS • Anime Piano', cat: 'piano', type: 'yt', ytId: 'kbdOQF3XjKI', duration: '03:56', tag: 'Anime OST', color: '#06b6d4' },
    { id: 'pn-7', title: 'Sparkle (Your Name OST)', artist: 'Animenz Piano • Anime', cat: 'piano', type: 'yt', ytId: 'cKgnDmpb4BU', duration: '06:35', tag: 'Anime Piano', color: '#0ea5e9' },
    { id: 'pn-8', title: 'Always With Me (Spirited Away)', artist: 'PianiCast • Ghibli Piano', cat: 'piano', type: 'yt', ytId: '7VzMIw--sQQ', duration: '04:03', tag: 'Ghibli Piano', color: '#10b981' },
    { id: 'pn-9', title: 'Sadness and Sorrow (Naruto)', artist: 'Patrik Pietschmann • Piano', cat: 'piano', type: 'yt', ytId: 'Kk60F8a7-Jw', duration: '03:12', tag: 'Anime OST', color: '#6366f1' },
    { id: 'pn-10', title: 'Kamado Tanjiro no Uta (Demon Slayer)', artist: 'Animenz Piano • Anime', cat: 'piano', type: 'yt', ytId: '1x6n44EcJI8', duration: '05:50', tag: 'Anime OST', color: '#f43f5e' },
    { id: 'pn-11', title: 'Canon in D (Piano 1H)', artist: 'Pachelbel • Classical', cat: 'piano', type: 'yt', ytId: '7tsiFrHM0q0', duration: '90:07', tag: 'Classical', color: '#eab308' },
    { id: 'pn-12', title: 'Nocturne Op. 9 No. 2', artist: 'Chopin • Rousseau', cat: 'piano', type: 'yt', ytId: 'p29JUpsOSTE', duration: '04:57', tag: 'Classical', color: '#8b5cf6' },
    { id: 'pn-13', title: 'Clair de Lune', artist: 'Debussy • Rousseau', cat: 'piano', type: 'yt', ytId: 'WNcsUNKlAKw', duration: '05:14', tag: 'Classical', color: '#3b82f6' },
    { id: 'pn-14', title: "Mariage d'Amour", artist: 'Richard Clayderman • Piano Solo', cat: 'piano', type: 'yt', ytId: 'fy1esxfjb6c', duration: '02:39', tag: 'Piano Solo', color: '#ec4899' },
    { id: 'pn-15', title: 'Flower Dance (Piano Cover)', artist: 'DJ Okawari • PianiCast', cat: 'piano', type: 'yt', ytId: 'rA_2B7Yj4QE', duration: '04:47', tag: 'Chill Piano', color: '#14b8a6' },
    { id: 'pn-16', title: 'Nuvole Bianche', artist: 'Ludovico Einaudi • Piano', cat: 'piano', type: 'yt', ytId: '4VR-6AS0-l4', duration: '06:41', tag: 'Neoclassical', color: '#06b6d4' },

    // === US-UK & EDM (12) ===
    { id: 'uk-1', title: 'Faded', artist: 'Alan Walker', cat: 'usuk', type: 'yt', ytId: '60ItHLz5WEA', duration: '03:33', tag: 'EDM Classic', color: '#0ea5e9' },
    { id: 'uk-2', title: 'Alone', artist: 'Alan Walker', cat: 'usuk', type: 'yt', ytId: '1-xGerv5FOk', duration: '02:44', tag: 'EDM', color: '#3b82f6' },
    { id: 'uk-3', title: 'Unity', artist: 'TheFatRat', cat: 'usuk', type: 'yt', ytId: 'n8X9_MgEdCg', duration: '04:09', tag: 'Gaming/Study', color: '#f97316' },
    { id: 'uk-4', title: 'Xenogenesis', artist: 'TheFatRat', cat: 'usuk', type: 'yt', ytId: '2Ax_EIb1zks', duration: '03:56', tag: 'Epic Outro', color: '#6366f1' },
    { id: 'uk-5', title: 'Monody (ft. Laura Brehm)', artist: 'TheFatRat', cat: 'usuk', type: 'yt', ytId: '5HwEy5ue9nY', duration: '04:51', tag: 'EDM Focus', color: '#10b981' },
    { id: 'uk-6', title: 'golden hour', artist: 'JVKE', cat: 'usuk', type: 'yt', ytId: 'PEM0Vs8jf1w', duration: '03:52', tag: 'US-UK Hit', color: '#eab308' },
    { id: 'uk-7', title: 'Blinding Lights', artist: 'The Weeknd', cat: 'usuk', type: 'yt', ytId: 'fHI8X4OXluQ', duration: '03:24', tag: 'Synth Pop', color: '#ef4444' },
    { id: 'uk-8', title: 'BIRDS OF A FEATHER', artist: 'Billie Eilish', cat: 'usuk', type: 'yt', ytId: 'V9PVRfjEBTI', duration: '03:51', tag: 'US-UK Hot', color: '#06b6d4' },
    { id: 'uk-9', title: 'Die With A Smile', artist: 'Lady Gaga & Bruno Mars', cat: 'usuk', type: 'yt', ytId: 'kPa7bsKwL-c', duration: '04:13', tag: 'Global #1', color: '#f43f5e' },
    { id: 'uk-10', title: 'APT.', artist: 'ROSÉ & Bruno Mars', cat: 'usuk', type: 'yt', ytId: 'ekr2nIex040', duration: '02:54', tag: 'Global Viral', color: '#ec4899' },
    { id: 'uk-11', title: 'Attention', artist: 'Charlie Puth', cat: 'usuk', type: 'yt', ytId: 'nfs8NYg7yQM', duration: '03:52', tag: 'Pop Groove', color: '#8b5cf6' },
    { id: 'uk-12', title: 'Believer', artist: 'Imagine Dragons', cat: 'usuk', type: 'yt', ytId: '7wtfhZwyrcc', duration: '03:37', tag: 'Motivation', color: '#f59e0b' }
  ];

  // Hydrate YouTube thumbs
  CURATED_TRACKS.forEach((t) => {
    if (t.type === 'yt' && !t.thumb) {
      t.thumb = `https://i.ytimg.com/vi/${t.ytId}/hqdefault.jpg`;
    }
  });

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  const savedPref = loadJson(STORAGE_MUSIC_KEY, {});
  const state = {
    wpId: localStorage.getItem(STORAGE_WP_KEY) || 'auto',
    cat: savedPref.cat || 'all',
    query: '',
    trackId: savedPref.trackId || 'lf-1',
    playing: false,
    hasStarted: false,
    volume: typeof savedPref.volume === 'number' ? savedPref.volume : 0.65,
    loopMode: ['all', 'one', 'off'].includes(savedPref.loopMode) ? savedPref.loopMode : 'all',
    shuffle: !!savedPref.shuffle,
    rainOn: !!savedPref.rainOn,
    mvOpen: false,
    sleepUntil: 0,
    sleepMinutes: 0,
    curTime: 0,
    durTime: 0,
    favs: Array.isArray(loadJson(STORAGE_FAVS_KEY, [])) ? loadJson(STORAGE_FAVS_KEY, []) : [],
    customTracks: Array.isArray(loadJson(STORAGE_CUSTOM_KEY, [])) ? loadJson(STORAGE_CUSTOM_KEY, []) : [],
    onlineResults: [],
    onlineLoading: false,
    onlineQuery: '',
    onlineError: '',
    consecutiveFailures: 0,
    toast: ''
  };

  let audioEl = null;
  let audioCtx = null;
  let masterGain = null;
  let rainNode = null;
  let rainGain = null;
  let synthTimer = null;
  let synthStep = 0;

  let ytPlayer = null;
  let ytApiLoading = false;
  let ytApiReady = false;
  let ytPendingVideo = null;
  let ytHostEl = null;
  let lastYtEndedAt = 0;
  let tickerId = null;
  let sleepIntervalId = null;
  let toastTimer = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function fmtSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    if (!isFinite(s) || s <= 0) return '00:00';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function extractYouTubeId(input) {
    const raw = String(input || '').trim();
    if (!raw) return '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
    try {
      const u = new URL(raw);
      if (u.hostname.includes('youtu.be')) {
        const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
        if (/^[a-zA-Z0-9_-]{11}$/.test(seg)) return seg;
      }
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    } catch (_) {}
    return '';
  }

  function savePref() {
    saveJson(STORAGE_MUSIC_KEY, {
      cat: state.cat,
      trackId: state.trackId,
      volume: state.volume,
      loopMode: state.loopMode,
      shuffle: state.shuffle,
      rainOn: state.rainOn
    });
  }

  function showToast(msg) {
    state.toast = msg;
    const el = document.getElementById('pk9-ms-toast');
    if (el) {
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        state.toast = '';
        el.classList.remove('show');
      }, 2600);
    }
  }

  function allLibraryTracks() {
    const map = new Map();
    CURATED_TRACKS.forEach((t) => map.set(t.id, t));
    state.customTracks.forEach((t) => map.set(t.id, t));
    state.onlineResults.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    return Array.from(map.values());
  }

  function getTrackById(id) {
    return allLibraryTracks().find((t) => t.id === id) || CURATED_TRACKS[0];
  }

  function getFilteredTracks() {
    const base = [...CURATED_TRACKS, ...state.customTracks];
    let list = base;
    if (state.cat === 'fav') {
      list = base.filter((t) => state.favs.includes(t.id));
    } else if (state.cat === 'custom') {
      list = state.customTracks.slice();
    } else if (state.cat !== 'all') {
      list = base.filter((t) => t.cat === state.cat);
    }
    const q = normText(state.query);
    if (q) {
      list = list.filter((t) => normText(`${t.title} ${t.artist} ${t.tag || ''}`).includes(q));
    }
    return list;
  }

  function isMusicTabActive() {
    const pane = document.getElementById('tab-music');
    return !!(pane && pane.classList.contains('active'));
  }

  // ==================== 4K WALLPAPER ENGINE ====================
  function getWpUrl(wpId) {
    if (!wpId || wpId === 'auto') return null;
    const found = WALLPAPER_PRESETS.find((w) => w.id === wpId);
    return found ? found.url : null;
  }

  function applyWallpaper(wpId, persist) {
    const target = WALLPAPER_PRESETS.some((w) => w.id === wpId) ? wpId : 'auto';
    state.wpId = target;
    if (persist) {
      try { localStorage.setItem(STORAGE_WP_KEY, target); } catch (_) {}
    }
    const url = getWpUrl(target);
    const root = document.documentElement;
    if (url) {
      root.style.setProperty('--pk9-custom-wp', `url("${url}")`);
      root.setAttribute('data-pk9-wp', target);
    } else {
      root.style.removeProperty('--pk9-custom-wp');
      root.setAttribute('data-pk9-wp', 'auto');
    }
    document.querySelectorAll('[data-wp-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-wp-choice') === target);
    });
  }

  // ==================== WEB AUDIO (RAIN + OFFLINE SYNTH) ====================
  function ensureAudioContext() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      audioCtx = new AC();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = state.volume;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function startRainLayer() {
    const ctx = ensureAudioContext();
    if (!ctx || rainNode) return;
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.03 * white) / 1.03;
      data[i] = lastOut * 2.1;
    }
    rainNode = ctx.createBufferSource();
    rainNode.buffer = buffer;
    rainNode.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1050;
    rainGain = ctx.createGain();
    rainGain.gain.value = Math.max(0.05, state.volume * 0.28);
    rainNode.connect(lp);
    lp.connect(rainGain);
    rainGain.connect(ctx.destination);
    rainNode.start();
  }

  function stopRainLayer() {
    if (rainNode) {
      try { rainNode.stop(); rainNode.disconnect(); } catch (_) {}
      rainNode = null;
    }
    if (rainGain) {
      try { rainGain.disconnect(); } catch (_) {}
      rainGain = null;
    }
  }

  function playPianoNote(freq, durSec) {
    const ctx = ensureAudioContext();
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.18, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0008, now + durSec);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + durSec + 0.04);
  }

  function startSynthPlayback() {
    stopSynthPlayback();
    ensureAudioContext();
    const notes = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 349.23, 440.0, 523.25, 440.0, 349.23];
    synthStep = 0;
    playPianoNote(notes[0], 1.5);
    synthTimer = setInterval(() => {
      synthStep = (synthStep + 1) % notes.length;
      playPianoNote(notes[synthStep], 1.55);
    }, 820);
  }

  function stopSynthPlayback() {
    if (synthTimer) {
      clearInterval(synthTimer);
      synthTimer = null;
    }
  }

  // ==================== HTML5 MP3 ENGINE ====================
  function ensureHtmlAudio() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = 'auto';
    audioEl.crossOrigin = 'anonymous';
    audioEl.volume = state.volume;
    audioEl.addEventListener('timeupdate', () => {
      if (getTrackById(state.trackId).type === 'mp3') {
        state.curTime = audioEl.currentTime || 0;
        state.durTime = audioEl.duration || 0;
        updateProgressUiOnly();
      }
    });
    audioEl.addEventListener('loadedmetadata', () => {
      if (getTrackById(state.trackId).type === 'mp3') {
        state.durTime = audioEl.duration || 0;
        updateProgressUiOnly();
      }
    });
    audioEl.addEventListener('ended', () => {
      if (getTrackById(state.trackId).type === 'mp3') {
        handleTrackEnded();
      }
    });
    audioEl.addEventListener('error', () => {
      if (getTrackById(state.trackId).type === 'mp3' && state.playing) {
        handlePlaybackFailure('Không tải được luồng MP3, chuyển bài tiếp theo...');
      }
    });
    return audioEl;
  }

  // ==================== PERSISTENT YOUTUBE IFRAME ENGINE ====================
  function ensureYtHost() {
    if (ytHostEl && document.body.contains(ytHostEl)) return ytHostEl;
    ytHostEl = document.createElement('div');
    ytHostEl.id = 'pk9-yt-audio-host';
    ytHostEl.className = 'pk9-yt-host-hidden';
    ytHostEl.innerHTML = '<div id="pk9-yt-player-mount"></div>';
    document.body.appendChild(ytHostEl);
    return ytHostEl;
  }

  function positionYtHost() {
    const host = ensureYtHost();
    const track = getTrackById(state.trackId);
    const slot = document.getElementById('pk9-ms-video-slot');
    if (isMusicTabActive() && state.mvOpen && track.type === 'yt' && slot) {
      const rect = slot.getBoundingClientRect();
      if (rect.width > 80 && rect.height > 60) {
        host.classList.remove('pk9-yt-host-hidden');
        host.classList.add('pk9-yt-host-visible');
        host.style.left = `${Math.round(rect.left)}px`;
        host.style.top = `${Math.round(rect.top)}px`;
        host.style.width = `${Math.round(rect.width)}px`;
        host.style.height = `${Math.round(rect.height)}px`;
        return;
      }
    }
    host.classList.remove('pk9-yt-host-visible');
    host.classList.add('pk9-yt-host-hidden');
    host.style.left = '';
    host.style.top = '';
    host.style.width = '';
    host.style.height = '';
  }

  function loadYouTubeApi(videoId) {
    ytPendingVideo = videoId;
    ensureYtHost();
    if (window.YT && typeof window.YT.Player === 'function') {
      ytApiReady = true;
      createOrLoadYtPlayer(videoId);
      return;
    }
    if (ytApiLoading) return;
    ytApiLoading = true;
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (typeof prevReady === 'function') {
        try { prevReady(); } catch (_) {}
      }
      ytApiReady = true;
      if (ytPendingVideo) {
        createOrLoadYtPlayer(ytPendingVideo);
      }
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    document.head.appendChild(tag);
  }

  function createOrLoadYtPlayer(videoId) {
    ensureYtHost();
    if (!window.YT || typeof window.YT.Player !== 'function') return;
    if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
      try {
        ytPlayer.setVolume(Math.round(state.volume * 100));
        ytPlayer.loadVideoById(videoId);
        return;
      } catch (_) {}
    }
    ytPlayer = new window.YT.Player('pk9-yt-player-mount', {
      width: '100%',
      height: '100%',
      videoId,
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        enablejsapi: 1,
        origin: window.location.origin
      },
      events: {
        onReady(e) {
          try {
            e.target.setVolume(Math.round(state.volume * 100));
            if (state.playing) e.target.playVideo();
          } catch (_) {}
        },
        onStateChange(e) {
          const YTState = window.YT && window.YT.PlayerState;
          if (!YTState) return;
          const activeTrack = getTrackById(state.trackId);
          if (activeTrack.type !== 'yt') return;
          if (e.data === YTState.PLAYING) {
            state.playing = true;
            state.consecutiveFailures = 0;
            try { state.durTime = ytPlayer.getDuration() || 0; } catch (_) {}
            syncControlsUi();
          } else if (e.data === YTState.PAUSED) {
            if (state.playing) {
              // Keep state consistent if user paused inside MV iframe
              state.playing = false;
              syncControlsUi();
            }
          } else if (e.data === YTState.ENDED) {
            const now = Date.now();
            if (now - lastYtEndedAt > 800) {
              lastYtEndedAt = now;
              handleTrackEnded();
            }
          }
        },
        onError() {
          if (getTrackById(state.trackId).type === 'yt' && state.playing) {
            handlePlaybackFailure('Video bị hạn chế nhúng, đang chuyển bài khác...');
          }
        }
      }
    });
  }

  function stopNonActiveEngines(nextType) {
    if (nextType !== 'mp3' && audioEl) {
      try { audioEl.pause(); } catch (_) {}
    }
    if (nextType !== 'synth') {
      stopSynthPlayback();
    }
    if (nextType !== 'yt' && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try { ytPlayer.pauseVideo(); } catch (_) {}
    }
  }

  function handlePlaybackFailure(msg) {
    state.consecutiveFailures += 1;
    showToast(msg);
    if (state.consecutiveFailures >= 3) {
      state.consecutiveFailures = 0;
      playTrack('lf-10'); // Offline Web Audio Synth guaranteed fallback
      return;
    }
    nextTrack(true);
  }

  function startProgressTicker() {
    if (tickerId) return;
    tickerId = setInterval(() => {
      if (!state.playing) return;
      const track = getTrackById(state.trackId);
      if (track.type === 'yt' && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
        try {
          state.curTime = ytPlayer.getCurrentTime() || 0;
          state.durTime = ytPlayer.getDuration() || 0;
          updateProgressUiOnly();
        } catch (_) {}
      } else if (track.type === 'synth') {
        state.curTime += 0.5;
        state.durTime = 0;
        updateProgressUiOnly();
      }
    }, 500);
  }

  // ==================== PLAYER ACTIONS ====================
  function playTrack(trackId) {
    const track = getTrackById(trackId);
    state.trackId = track.id;
    state.playing = true;
    state.hasStarted = true;
    state.curTime = 0;
    state.durTime = 0;
    savePref();
    stopNonActiveEngines(track.type);
    startProgressTicker();

    if (track.type === 'mp3') {
      const a = ensureHtmlAudio();
      if (a.src !== track.src) {
        a.src = track.src;
      }
      a.currentTime = 0;
      a.volume = state.volume;
      a.play().then(() => {
        state.consecutiveFailures = 0;
      }).catch(() => {
        startSynthPlayback();
        showToast('Đang dùng Sóng Piano dự phòng — bấm Phát lại nếu cần');
      });
    } else if (track.type === 'yt') {
      loadYouTubeApi(track.ytId);
    } else {
      startSynthPlayback();
      state.consecutiveFailures = 0;
    }

    if (state.rainOn) startRainLayer();
    positionYtHost();
    syncControlsUi();
    updatePlaylistActiveRow();
  }

  function pauseMusic(silent) {
    state.playing = false;
    stopSynthPlayback();
    if (audioEl) {
      try { audioEl.pause(); } catch (_) {}
    }
    if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      try { ytPlayer.pauseVideo(); } catch (_) {}
    }
    if (!silent) showToast('⏸ Đã tạm dừng nhạc');
    syncControlsUi();
  }

  function resumeMusic() {
    const track = getTrackById(state.trackId);
    state.playing = true;
    state.hasStarted = true;
    startProgressTicker();

    if (track.type === 'mp3') {
      const a = ensureHtmlAudio();
      if (!a.src || !a.src.includes(track.src)) a.src = track.src;
      a.volume = state.volume;
      a.play().catch(() => {
        playTrack(track.id);
      });
    } else if (track.type === 'yt') {
      if (ytPlayer && typeof ytPlayer.playVideo === 'function') {
        try {
          ytPlayer.setVolume(Math.round(state.volume * 100));
          ytPlayer.playVideo();
        } catch (_) {
          loadYouTubeApi(track.ytId);
        }
      } else {
        loadYouTubeApi(track.ytId);
      }
    } else {
      startSynthPlayback();
    }

    if (state.rainOn) startRainLayer();
    positionYtHost();
    syncControlsUi();
  }

  function togglePlayPause() {
    if (state.playing) pauseMusic(false);
    else resumeMusic();
  }

  function handleTrackEnded() {
    if (state.loopMode === 'one') {
      seekTo(0);
      resumeMusic();
      return;
    }
    if (state.loopMode === 'off') {
      const list = getPlaybackPool();
      const idx = list.findIndex((t) => t.id === state.trackId);
      if (idx === -1 || idx >= list.length - 1) {
        pauseMusic(true);
        showToast('⏹ Đã phát hết danh sách');
        return;
      }
    }
    nextTrack(false);
  }

  function getPlaybackPool() {
    const filtered = getFilteredTracks();
    if (filtered.some((t) => t.id === state.trackId)) return filtered;
    const full = [...CURATED_TRACKS, ...state.customTracks];
    return full.length ? full : CURATED_TRACKS;
  }

  function nextTrack(fromError) {
    const list = getPlaybackPool();
    if (!list.length) return;
    if (state.shuffle && list.length > 1) {
      let pick = list[Math.floor(Math.random() * list.length)];
      if (pick.id === state.trackId) {
        pick = list[(list.indexOf(pick) + 1) % list.length];
      }
      playTrack(pick.id);
      return;
    }
    const idx = list.findIndex((t) => t.id === state.trackId);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % list.length;
    if (!fromError && state.loopMode === 'off' && idx === list.length - 1) {
      pauseMusic(true);
      return;
    }
    playTrack(list[nextIdx].id);
  }

  function prevTrack() {
    if (state.curTime > 4) {
      seekTo(0);
      return;
    }
    const list = getPlaybackPool();
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === state.trackId);
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    playTrack(list[prevIdx].id);
  }

  function cycleLoopMode() {
    const order = ['all', 'one', 'off'];
    const next = order[(order.indexOf(state.loopMode) + 1) % order.length];
    state.loopMode = next;
    savePref();
    const labelMap = { all: '🔁 Lặp cả danh sách', one: '🔂 Lặp lại 1 bài', off: '➡️ Không lặp' };
    showToast(labelMap[next]);
    syncControlsUi();
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    savePref();
    showToast(state.shuffle ? '🔀 Đã bật phát ngẫu nhiên' : '📋 Phát theo thứ tự');
    syncControlsUi();
  }

  function toggleFavorite(trackId) {
    const id = trackId || state.trackId;
    const exists = state.favs.includes(id);
    if (exists) {
      state.favs = state.favs.filter((x) => x !== id);
      showToast('💔 Đã bỏ khỏi Yêu thích');
    } else {
      state.favs = [id, ...state.favs];
      showToast('❤️ Đã thêm vào Yêu thích');
    }
    saveJson(STORAGE_FAVS_KEY, state.favs);
    renderCategoryChipsOnly();
    if (state.cat === 'fav') {
      renderTrackListOnly();
    } else {
      updatePlaylistActiveRow();
    }
    syncControlsUi();
  }

  function setVolume(vol) {
    const v = Math.max(0, Math.min(1, Number(vol) || 0));
    state.volume = v;
    if (audioEl) audioEl.volume = v;
    if (masterGain && audioCtx) masterGain.gain.setTargetAtTime(v, audioCtx.currentTime, 0.05);
    if (rainGain && audioCtx) rainGain.gain.setTargetAtTime(Math.max(0.04, v * 0.28), audioCtx.currentTime, 0.05);
    if (ytPlayer && typeof ytPlayer.setVolume === 'function') {
      try { ytPlayer.setVolume(Math.round(v * 100)); } catch (_) {}
    }
    const volRange = document.getElementById('pk9-ms-vol-range');
    if (volRange) volRange.style.setProperty('--vol-pct', `${Math.round(v * 100)}%`);
    savePref();
    syncControlsUi();
  }

  function seekTo(sec) {
    const track = getTrackById(state.trackId);
    const target = Math.max(0, Number(sec) || 0);
    state.curTime = target;
    if (track.type === 'mp3' && audioEl) {
      try { audioEl.currentTime = target; } catch (_) {}
    } else if (track.type === 'yt' && ytPlayer && typeof ytPlayer.seekTo === 'function') {
      try { ytPlayer.seekTo(target, true); } catch (_) {}
    }
    updateProgressUiOnly();
  }

  function toggleRain() {
    state.rainOn = !state.rainOn;
    if (state.rainOn) {
      startRainLayer();
      showToast('🌧️ Đã bật tiếng mưa dịu nền');
    } else {
      stopRainLayer();
      showToast('🌧️ Đã tắt tiếng mưa');
    }
    savePref();
    syncControlsUi();
  }

  function setSleepTimer(minutes) {
    const mins = Number(minutes) || 0;
    clearInterval(sleepIntervalId);
    if (mins <= 0) {
      state.sleepUntil = 0;
      state.sleepMinutes = 0;
      showToast('⏲️ Đã tắt hẹn giờ ngủ');
      syncControlsUi();
      return;
    }
    state.sleepMinutes = mins;
    state.sleepUntil = Date.now() + mins * 60 * 1000;
    showToast(`⏲️ Hẹn tự tắt nhạc sau ${mins} phút`);
    sleepIntervalId = setInterval(() => {
      if (!state.sleepUntil) return clearInterval(sleepIntervalId);
      if (Date.now() >= state.sleepUntil) {
        state.sleepUntil = 0;
        state.sleepMinutes = 0;
        clearInterval(sleepIntervalId);
        pauseMusic(true);
        stopRainLayer();
        state.rainOn = false;
        showToast('😴 Đã hết giờ hẹn — tạm dừng nhạc');
        syncControlsUi();
      } else {
        const badge = document.getElementById('pk9-ms-sleep-badge');
        if (badge) {
          const leftMin = Math.ceil((state.sleepUntil - Date.now()) / 60000);
          badge.textContent = `⏲️ ${leftMin}p`;
        }
      }
    }, 10000);
    syncControlsUi();
  }

  function toggleMvMode() {
    const track = getTrackById(state.trackId);
    if (track.type !== 'yt') {
      showToast('ℹ️ Bài MP3 / Offline không có video MV');
      return;
    }
    state.mvOpen = !state.mvOpen;
    renderStudioDeckOnly();
    positionYtHost();
  }

  // ==================== SEARCH + ADD YOUTUBE URL ====================
  async function searchOnlineMusic(rawQuery) {
    const q = String(rawQuery || state.query || '').trim();
    if (!q) {
      showToast('Gõ tên bài hát, ca sĩ hoặc dán link YouTube!');
      return;
    }
    const ytId = extractYouTubeId(q);
    if (ytId) {
      await addYouTubeUrlAndPlay(ytId);
      return;
    }

    state.onlineLoading = true;
    state.onlineQuery = q;
    state.onlineError = '';
    renderOnlineResultsSection();

    try {
      const res = await fetch(`/api/reference-docs?action=music-search&q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.onlineResults = Array.isArray(data.items) ? data.items : [];
      if (!state.onlineResults.length) {
        state.onlineError = 'Không tìm thấy kết quả YouTube phù hợp. Bạn thử từ khóa khác hoặc dán link YouTube nhé!';
      }
    } catch (err) {
      state.onlineResults = [];
      state.onlineError = 'Không kết nối được tìm kiếm YouTube trực tuyến lúc này. Thử dán trực tiếp link YouTube!';
    } finally {
      state.onlineLoading = false;
      renderOnlineResultsSection();
    }
  }

  async function addYouTubeUrlAndPlay(ytId) {
    let title = `Video YouTube (${ytId})`;
    let artist = 'YouTube Music';
    try {
      const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}&format=json`);
      if (res.ok) {
        const meta = await res.json();
        if (meta.title) title = meta.title;
        if (meta.author_name) artist = meta.author_name.replace(/\s*-\s*Topic$/i, '').trim();
      }
    } catch (_) {}

    const track = {
      id: `yt-${ytId}`,
      title,
      artist,
      cat: 'custom',
      type: 'yt',
      ytId,
      thumb: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      duration: 'YouTube',
      tag: 'Đã thêm',
      color: '#ef4444'
    };
    saveCustomTrack(track);
    playTrack(track.id);
    showToast(`🎧 Đã thêm & phát: ${title}`);
  }

  function saveCustomTrack(track) {
    const clean = {
      ...track,
      cat: 'custom',
      tag: track.tag || 'Đã lưu'
    };
    state.customTracks = [clean, ...state.customTracks.filter((x) => x.id !== clean.id)].slice(0, 60);
    saveJson(STORAGE_CUSTOM_KEY, state.customTracks);
    if (state.cat === 'custom') renderTrackListOnly();
    renderCategoryChipsOnly();
  }

  // ==================== FULL-PAGE STUDIO UI (#tab-music) ====================
  const ICONS = {
    play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M7.5 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.02 4.29a1 1 0 0 0-1.52.85Z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.4" height="15" rx="1.6"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.6"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="4.5" y="5" width="2.5" height="14" rx="1.2"/><path d="M18.5 5.75v12.5a1 1 0 0 1-1.55.83l-9.2-6.25a1 1 0 0 1 0-1.66l9.2-6.25a1 1 0 0 1 1.55.83Z"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="17" y="5" width="2.5" height="14" rx="1.2"/><path d="M5.5 5.75v12.5a1 1 0 0 0 1.55.83l9.2-6.25a1 1 0 0 0 0-1.66l-9.2-6.25a1 1 0 0 0-1.55.83Z"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
    repeatAll: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    repeatOne: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><path d="M11 10.5l1.5-1.5v6" stroke-width="2.2"/></svg>',
    repeatOff: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14" opacity="0.45"/><polyline points="7 23 3 19 7 15" opacity="0.45"/><path d="M21 13v2a4 4 0 0 1-4 4H3" opacity="0.45"/><line x1="3" y1="3" x2="21" y2="21"/></svg>',
    heart: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"/></svg>',
    heartFilled: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"/></svg>',
    rain: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 19v2"/><path d="M12 17v4"/><path d="M16 19v2"/></svg>',
    volume: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fill-opacity="0.25"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
    disc: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>',
    video: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><polygon points="22 8 16 12 22 16 22 8" fill="currentColor"/></svg>'
  };

  function loopMeta() {
    if (state.loopMode === 'one') return { icon: ICONS.repeatOne, text: 'Lặp 1 bài', active: true };
    if (state.loopMode === 'off') return { icon: ICONS.repeatOff, text: 'Tắt lặp', active: false };
    return { icon: ICONS.repeatAll, text: 'Lặp tất cả', active: true };
  }

  function deckInnerHtml() {
    const track = getTrackById(state.trackId);
    const isFav = state.favs.includes(track.id);
    const lm = loopMeta();
    const progMax = state.durTime > 0 ? Math.floor(state.durTime) : 100;
    const progVal = state.durTime > 0 ? Math.min(progMax, Math.floor(state.curTime)) : 0;
    const seekPct = progMax > 0 ? `${Math.min(100, (progVal / progMax) * 100).toFixed(1)}%` : '0%';
    const volPct = `${Math.round(state.volume * 100)}%`;
    const sleepText = state.sleepUntil ? `${Math.max(1, Math.ceil((state.sleepUntil - Date.now()) / 60000))}p` : 'Hẹn giờ';

    return `
      <div class="pk9-ms-deck-backdrop" style="background-image:url('${esc(track.thumb || '/assets/wallpapers/wp-tokyo-night.webp')}')"></div>
      <div class="pk9-ms-deck-inner">
        <div class="pk9-ms-art-area">
          ${state.mvOpen && track.type === 'yt' ? `
            <div class="pk9-ms-video-slot" id="pk9-ms-video-slot">
              <span>Đang đồng bộ trình phát Video / MV...</span>
            </div>
          ` : `
            <div class="pk9-ms-turntable ${state.playing ? 'playing' : ''}" id="pk9-ms-turntable">
              <div class="pk9-ms-disc-aura" aria-hidden="true"><span></span><span></span></div>
              <div class="pk9-ms-vinyl-wrap ${state.playing ? 'spinning' : ''}" id="pk9-ms-vinyl">
                <div class="pk9-ms-vinyl-grooves" aria-hidden="true"></div>
                <img class="pk9-ms-vinyl-art" src="${esc(track.thumb || '/assets/wallpapers/wp-tokyo-night.webp')}" alt="${esc(track.title)}" loading="eager" />
                <span class="pk9-ms-vinyl-hole"></span>
              </div>
              <div class="pk9-ms-tonearm" aria-hidden="true">
                <span class="pk9-ms-tonearm-base"></span>
                <span class="pk9-ms-tonearm-rod"></span>
                <span class="pk9-ms-tonearm-head"></span>
              </div>
            </div>
          `}
        </div>

        <div class="pk9-ms-track-meta">
          <div class="pk9-ms-track-badges">
            <span class="pk9-ms-tag-pill">${esc(track.tag || 'Music')}</span>
            <span class="pk9-ms-type-pill">${track.type === 'yt' ? 'YouTube HD' : track.type === 'mp3' ? 'Hi-Fi MP3' : 'Offline Synth'}</span>
            ${track.type === 'yt' ? `
              <button type="button" class="pk9-ms-mv-btn ${state.mvOpen ? 'active' : ''}" data-ms-action="toggle-mv">
                ${state.mvOpen ? `${ICONS.disc}<span>Đĩa xoay</span>` : `${ICONS.video}<span>Xem MV</span>`}
              </button>
            ` : ''}
          </div>
          <h2 class="pk9-ms-now-title" id="pk9-ms-now-title">${esc(track.title)}</h2>
          <p class="pk9-ms-now-artist" id="pk9-ms-now-artist">${esc(track.artist)}</p>
        </div>

        <div class="pk9-ms-eq-bars ${state.playing ? 'playing' : ''}" id="pk9-ms-eq-bars" aria-hidden="true">
          ${Array.from({ length: 14 }).map((_, i) => `<span style="animation-delay:${(i * 0.07).toFixed(2)}s"></span>`).join('')}
        </div>

        <div class="pk9-ms-seek-wrap">
          <span class="pk9-ms-time" id="pk9-ms-time-cur">${track.type === 'synth' ? 'LIVE' : fmtSec(state.curTime)}</span>
          <input type="range" class="pk9-ms-seek" id="pk9-ms-seek" min="0" max="${progMax}" value="${progVal}" style="--seek-pct:${seekPct}" ${track.type === 'synth' ? 'disabled' : ''} aria-label="Tua thời gian bài hát" />
          <span class="pk9-ms-time" id="pk9-ms-time-dur">${state.durTime > 0 ? fmtSec(state.durTime) : esc(track.duration || '--:--')}</span>
        </div>

        <div class="pk9-ms-main-controls">
          <button type="button" class="pk9-ms-ctrl-sm ${state.shuffle ? 'active' : ''}" id="pk9-ms-shuffle-btn" data-ms-action="shuffle" title="Trộn bài ngẫu nhiên" aria-label="Trộn bài ngẫu nhiên">${ICONS.shuffle}</button>
          <button type="button" class="pk9-ms-ctrl-md" data-ms-action="prev" title="Bài trước" aria-label="Bài trước">${ICONS.prev}</button>
          <button type="button" class="pk9-ms-ctrl-play ${state.playing ? 'playing' : ''}" id="pk9-ms-play-btn" data-ms-action="toggle" title="Phát / Tạm dừng" aria-label="Phát hoặc tạm dừng">
            ${state.playing ? ICONS.pause : ICONS.play}
          </button>
          <button type="button" class="pk9-ms-ctrl-md" data-ms-action="next" title="Bài tiếp theo" aria-label="Bài tiếp theo">${ICONS.next}</button>
          <button type="button" class="pk9-ms-ctrl-sm ${lm.active ? 'active' : ''}" id="pk9-ms-loop-btn" data-ms-action="loop" data-loop="${esc(state.loopMode)}" title="${esc(lm.text)}" aria-label="${esc(lm.text)}">${lm.icon}</button>
        </div>

        <div class="pk9-ms-sub-controls">
          <button type="button" class="pk9-ms-chip-btn ${isFav ? 'fav' : ''}" id="pk9-ms-fav-btn" data-ms-action="fav">
            ${isFav ? ICONS.heartFilled : ICONS.heart}<span>${isFav ? 'Đã thích' : 'Yêu thích'}</span>
          </button>
          <button type="button" class="pk9-ms-chip-btn ${state.rainOn ? 'active' : ''}" id="pk9-ms-rain-btn" data-ms-action="rain">
            ${ICONS.rain}<span>Mưa ${state.rainOn ? 'Bật' : 'Tắt'}</span>
          </button>
          <div class="pk9-ms-sleep-group">
            <select id="pk9-ms-sleep-select" class="pk9-ms-sleep-select" aria-label="Hẹn giờ tắt nhạc">
              <option value="0" ${!state.sleepUntil ? 'selected' : ''}>⏲ ${state.sleepUntil ? sleepText : 'Hẹn giờ'}</option>
              <option value="15">⏲ 15 phút</option>
              <option value="30">⏲ 30 phút</option>
              <option value="45">⏲ 45 phút</option>
              <option value="60">⏲ 60 phút</option>
            </select>
          </div>
          <div class="pk9-ms-vol-wrap">
            <span class="pk9-ms-vol-ico">${ICONS.volume}</span>
            <input type="range" id="pk9-ms-vol-range" min="0" max="100" value="${Math.round(state.volume * 100)}" style="--vol-pct:${volPct}" aria-label="Âm lượng nhạc" />
          </div>
        </div>
      </div>
    `;
  }

  function trackListHtml() {
    const tracks = getFilteredTracks();
    if (!tracks.length) {
      return `
        <div class="pk9-ms-empty">
          <div style="font-size:2rem;margin-bottom:0.35rem;">🎵</div>
          <strong>${state.cat === 'fav' ? 'Chưa có bài Yêu thích nào' : state.cat === 'custom' ? 'Chưa lưu bài nào từ tìm kiếm / link YouTube' : 'Không tìm thấy trong danh sách có sẵn'}</strong>
          <p>Bạn có thể bấm nút <strong>🌐 Tìm YouTube</strong> ở trên để tìm mọi bài hát bạn thích!</p>
        </div>
      `;
    }
    return tracks.map((t, idx) => {
      const active = t.id === state.trackId;
      const isFav = state.favs.includes(t.id);
      return `
        <div class="pk9-ms-row ${active ? 'active' : ''} ${active && state.playing ? 'playing' : ''}" data-ms-track="${esc(t.id)}">
          <button type="button" class="pk9-ms-row-main" data-ms-play="${esc(t.id)}">
            <span class="pk9-ms-row-num" data-orig-idx="${String(idx + 1).padStart(2, '0')}">${active && state.playing ? '<span class="pk9-ms-row-eq" aria-hidden="true"><i></i><i></i><i></i></span>' : String(idx + 1).padStart(2, '0')}</span>
            <img class="pk9-ms-row-thumb" src="${esc(t.thumb || '/assets/wallpapers/wp-tokyo-night.webp')}" alt="" loading="lazy" />
            <span class="pk9-ms-row-info">
              <strong class="pk9-ms-row-title">${esc(t.title)}</strong>
              <span class="pk9-ms-row-sub">${esc(t.artist)} • <em>${esc(t.tag || t.cat)}</em></span>
            </span>
          </button>
          <span class="pk9-ms-row-dur">${esc(t.duration || '--:--')}</span>
          <button type="button" class="pk9-ms-row-fav ${isFav ? 'active' : ''}" data-ms-fav-id="${esc(t.id)}" title="Thả tim" aria-label="Thả tim">
            ${isFav ? ICONS.heartFilled : ICONS.heart}
          </button>
        </div>
      `;
    }).join('');
  }

  function categoryChipsHtml() {
    return CATEGORY_META.map((c) => {
      let count = 0;
      if (c.id === 'all') count = CURATED_TRACKS.length + state.customTracks.length;
      else if (c.id === 'fav') count = state.favs.length;
      else if (c.id === 'custom') count = state.customTracks.length;
      else count = CURATED_TRACKS.filter((t) => t.cat === c.id).length;

      return `
        <button type="button" class="pk9-ms-cat-chip ${state.cat === c.id ? 'active' : ''}" data-ms-cat="${esc(c.id)}">
          <span>${c.label}</span>
          <span class="pk9-ms-cat-cnt">${count}</span>
        </button>
      `;
    }).join('');
  }

  function onlineResultsHtml() {
    if (state.onlineLoading) {
      return `
        <div class="pk9-ms-online-box">
          <div class="pk9-ms-online-head"><span>🌐 Đang tìm kiếm "${esc(state.onlineQuery)}" trên YouTube...</span></div>
          <div class="pk9-ms-online-skeleton">Đang kiểm tra video phát mượt không lỗi nhúng...</div>
        </div>
      `;
    }
    if (!state.onlineQuery && !state.onlineResults.length) return '';
    return `
      <div class="pk9-ms-online-box">
        <div class="pk9-ms-online-head">
          <strong>🌐 Kết quả YouTube cho "${esc(state.onlineQuery)}" (${state.onlineResults.length})</strong>
          <button type="button" class="pk9-ms-clear-online" data-ms-action="clear-online">✕ Đóng</button>
        </div>
        ${state.onlineError ? `<p class="pk9-ms-online-err">${esc(state.onlineError)}</p>` : `
          <div class="pk9-ms-online-grid">
            ${state.onlineResults.map((item) => {
              const saved = state.customTracks.some((x) => x.id === item.id);
              return `
                <div class="pk9-ms-online-card ${state.trackId === item.id ? 'active' : ''}">
                  <img src="${esc(item.thumb)}" alt="" loading="lazy" />
                  <div class="pk9-ms-online-meta">
                    <strong title="${esc(item.title)}">${esc(item.title)}</strong>
                    <span>${esc(item.artist)} • ${esc(item.duration || 'LIVE')}</span>
                  </div>
                  <div class="pk9-ms-online-acts">
                    <button type="button" class="pk9-ms-btn-mini play" data-ms-online-play="${esc(item.id)}">▶ Phát</button>
                    <button type="button" class="pk9-ms-btn-mini ${saved ? 'saved' : ''}" data-ms-online-save="${esc(item.id)}">${saved ? '✓ Đã lưu' : '＋ Lưu'}</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  function wallpapersHtml() {
    return WALLPAPER_PRESETS.map((w) => `
      <button type="button" class="pk9-ms-wp-card ${state.wpId === w.id ? 'active' : ''}" data-wp-choice="${esc(w.id)}">
        <img src="${esc(w.preview)}" alt="${esc(w.name)}" loading="lazy" />
        <div class="pk9-ms-wp-info">
          <strong>${esc(w.name)}</strong>
          <span>${esc(w.sub)}</span>
        </div>
      </button>
    `).join('');
  }

  function renderStudio() {
    const container = document.getElementById('tab-music');
    if (!container) return;

    const curTrack = getTrackById(state.trackId);
    container.innerHTML = `
      <div class="pk9-ms-shell" id="pk9-ms-shell">
        <div class="pk9-ms-toast" id="pk9-ms-toast">${esc(state.toast)}</div>

        <header class="pk9-ms-hero">
          <div class="pk9-ms-hero-title">
            <span class="pk9-ms-hero-badge">🎧 PHÚC K9 AUDIO STUDIO • ${CURATED_TRACKS.length + state.customTracks.length} BÀI</span>
            <h1>Âm Nhạc Tập Trung &amp; Hình Nền 4K</h1>
            <p>Đeo tai nghe, chọn Nhạc Việt Hot Trend, Funk/Phonk bứt tốc, Lofi Không Lời, Piano &amp; US-UK — phát xuyên suốt mọi tab học tập.</p>
          </div>
          <div class="pk9-ms-search-bar">
            <div class="pk9-ms-search-input-wrap">
              <span class="pk9-ms-search-ico">🔍</span>
              <input type="search" id="pk9-ms-search-input" value="${esc(state.query)}" placeholder="Tìm bài hát, ca sĩ, funk, lofi... hoặc dán link YouTube" autocomplete="off" />
              <button type="button" id="pk9-ms-search-clear" class="pk9-ms-search-clear" title="Xóa từ khóa" ${state.query ? '' : 'hidden'}>✕</button>
            </div>
            <button type="button" class="pk9-ms-search-yt-btn" id="pk9-ms-search-yt-btn">
              🌐 Tìm YouTube
            </button>
          </div>
        </header>

        <div class="pk9-ms-cats" id="pk9-ms-cats">${categoryChipsHtml()}</div>

        <div id="pk9-ms-online-wrap">${onlineResultsHtml()}</div>

        <div class="pk9-ms-grid">
          <section class="pk9-ms-deck" id="pk9-ms-deck" data-track-id="${esc(curTrack.id)}" data-mv-open="${state.mvOpen ? '1' : '0'}" aria-label="Trình phát nhạc chính">
            ${deckInnerHtml()}
          </section>

          <section class="pk9-ms-library" aria-label="Danh sách bài hát">
            <div class="pk9-ms-lib-head">
              <div>
                <strong>📋 Danh sách phát (${getFilteredTracks().length} bài)</strong>
                <span id="pk9-ms-loop-summary">${esc(loopMeta().text)}${state.shuffle ? ' • 🔀 Trộn bài' : ''}</span>
              </div>
              <button type="button" class="pk9-ms-quick-play-cat" data-ms-action="play-first">
                ▶ Phát từ đầu
              </button>
            </div>
            <div class="pk9-ms-track-list" id="pk9-ms-track-list">
              ${trackListHtml()}
            </div>
          </section>
        </div>

        <section class="pk9-ms-wp-section" aria-label="Kho hình nền 4K">
          <div class="pk9-ms-wp-head">
            <div>
              <strong>🖼️ Kho Hình Nền 4K Tối Ưu Mắt Học</strong>
              <span>Áp dụng toàn bộ hệ sinh thái Phúc K9 — giữ độ tương phản sắc nét 60fps</span>
            </div>
          </div>
          <div class="pk9-ms-wp-grid" id="pk9-ms-wp-grid">
            ${wallpapersHtml()}
          </div>
        </section>
      </div>
    `;

    positionYtHost();
    syncTopbarAndMiniBar();
  }

  function renderStudioDeckOnly() {
    const deck = document.getElementById('pk9-ms-deck');
    if (!deck) return;
    const track = getTrackById(state.trackId);
    const sameMount =
      deck.getAttribute('data-track-id') === track.id &&
      deck.getAttribute('data-mv-open') === (state.mvOpen ? '1' : '0') &&
      !!deck.querySelector('#pk9-ms-play-btn');

    if (!sameMount) {
      deck.setAttribute('data-track-id', track.id);
      deck.setAttribute('data-mv-open', state.mvOpen ? '1' : '0');
      deck.innerHTML = deckInnerHtml();
      return;
    }

    // In-place sync preserves vinyl disc rotation angle & tonearm animation cleanly
    const tt = document.getElementById('pk9-ms-turntable');
    if (tt) tt.classList.toggle('playing', state.playing);
    const vinyl = document.getElementById('pk9-ms-vinyl');
    if (vinyl) vinyl.classList.toggle('spinning', state.playing);
    const eq = document.getElementById('pk9-ms-eq-bars');
    if (eq) eq.classList.toggle('playing', state.playing);

    const playBtn = document.getElementById('pk9-ms-play-btn');
    if (playBtn) {
      playBtn.classList.toggle('playing', state.playing);
      playBtn.innerHTML = state.playing ? ICONS.pause : ICONS.play;
    }

    const lm = loopMeta();
    const loopBtn = document.getElementById('pk9-ms-loop-btn');
    if (loopBtn) {
      loopBtn.classList.toggle('active', lm.active);
      loopBtn.setAttribute('data-loop', state.loopMode);
      loopBtn.title = lm.text;
      loopBtn.setAttribute('aria-label', lm.text);
      loopBtn.innerHTML = lm.icon;
    }

    const shufBtn = document.getElementById('pk9-ms-shuffle-btn');
    if (shufBtn) shufBtn.classList.toggle('active', state.shuffle);

    const favBtn = document.getElementById('pk9-ms-fav-btn');
    if (favBtn) {
      const isFav = state.favs.includes(track.id);
      favBtn.classList.toggle('fav', isFav);
      favBtn.innerHTML = `${isFav ? ICONS.heartFilled : ICONS.heart}<span>${isFav ? 'Đã thích' : 'Yêu thích'}</span>`;
    }

    const rainBtn = document.getElementById('pk9-ms-rain-btn');
    if (rainBtn) {
      rainBtn.classList.toggle('active', state.rainOn);
      rainBtn.innerHTML = `${ICONS.rain}<span>Mưa ${state.rainOn ? 'Bật' : 'Tắt'}</span>`;
    }

    const volRange = document.getElementById('pk9-ms-vol-range');
    if (volRange) {
      const pct = Math.round(state.volume * 100);
      volRange.value = String(pct);
      volRange.style.setProperty('--vol-pct', `${pct}%`);
    }
  }

  function renderTrackListOnly() {
    const list = document.getElementById('pk9-ms-track-list');
    if (list) list.innerHTML = trackListHtml();
    const headCount = document.querySelector('.pk9-ms-lib-head strong');
    if (headCount) headCount.textContent = `📋 Danh sách phát (${getFilteredTracks().length} bài)`;
  }

  function renderCategoryChipsOnly() {
    const el = document.getElementById('pk9-ms-cats');
    if (el) el.innerHTML = categoryChipsHtml();
  }

  function renderOnlineResultsSection() {
    const el = document.getElementById('pk9-ms-online-wrap');
    if (el) el.innerHTML = onlineResultsHtml();
  }

  function updatePlaylistActiveRow() {
    document.querySelectorAll('#pk9-ms-track-list .pk9-ms-row').forEach((row) => {
      const id = row.getAttribute('data-ms-track');
      const active = id === state.trackId;
      row.classList.toggle('active', active);
      row.classList.toggle('playing', active && state.playing);
      const favBtn = row.querySelector('[data-ms-fav-id]');
      if (favBtn) {
        const isFav = state.favs.includes(id);
        favBtn.classList.toggle('active', isFav);
        favBtn.innerHTML = isFav ? ICONS.heartFilled : ICONS.heart;
      }
      const numEl = row.querySelector('.pk9-ms-row-num');
      if (numEl) {
        const orig = numEl.getAttribute('data-orig-idx') || numEl.textContent;
        numEl.innerHTML = active && state.playing
          ? '<span class="pk9-ms-row-eq" aria-hidden="true"><i></i><i></i><i></i></span>'
          : esc(orig);
      }
    });
  }

  function updateProgressUiOnly() {
    const cur = document.getElementById('pk9-ms-time-cur');
    const dur = document.getElementById('pk9-ms-time-dur');
    const seek = document.getElementById('pk9-ms-seek');
    const track = getTrackById(state.trackId);
    if (cur) cur.textContent = track.type === 'synth' ? 'LIVE' : fmtSec(state.curTime);
    if (dur && state.durTime > 0) dur.textContent = fmtSec(state.durTime);
    if (seek && track.type !== 'synth') {
      const maxVal = state.durTime > 0 ? Math.floor(state.durTime) : 100;
      const curVal = state.durTime > 0 ? Math.min(maxVal, Math.floor(state.curTime)) : 0;
      seek.max = String(maxVal);
      if (document.activeElement !== seek) {
        seek.value = String(curVal);
      }
      const pct = maxVal > 0 ? Math.min(100, (curVal / maxVal) * 100).toFixed(1) : '0';
      seek.style.setProperty('--seek-pct', `${pct}%`);
    }
    const miniFill = document.getElementById('pk9-mmp-prog-fill');
    if (miniFill && state.durTime > 0) {
      miniFill.style.width = `${Math.min(100, (state.curTime / state.durTime) * 100).toFixed(1)}%`;
    }
  }

  function syncControlsUi() {
    if (isMusicTabActive()) {
      renderStudioDeckOnly();
      const summary = document.getElementById('pk9-ms-loop-summary');
      if (summary) summary.textContent = `${loopMeta().text}${state.shuffle ? ' • 🔀 Trộn bài' : ''}`;
      positionYtHost();
    }
    syncTopbarAndMiniBar();
  }

  // ==================== PERSISTENT TOPBAR & CROSS-TAB MINI BAR ====================
  function ensureMiniPill() {
    let pill = document.getElementById('pk9-music-mini-pill');
    if (pill) return pill;
    pill = document.createElement('div');
    pill.id = 'pk9-music-mini-pill';
    pill.className = 'pk9-music-mini-pill';
    pill.innerHTML = `
      <div class="pk9-mmp-prog"><span id="pk9-mmp-prog-fill"></span></div>
      <div class="pk9-mmp-body">
        <button type="button" class="pk9-mmp-info" data-nav-tab="music" title="Mở Music Studio">
          <span class="pk9-mmp-disc">
            <img id="pk9-mmp-thumb" class="pk9-mmp-thumb" src="/assets/wallpapers/wp-tokyo-night.webp" alt="" />
            <i class="pk9-mmp-disc-hole"></i>
          </span>
          <span class="pk9-mmp-eq" aria-hidden="true"><span></span><span></span><span></span></span>
          <span class="pk9-mmp-text">
            <strong id="pk9-mmp-title">Shuttle — Lofi</strong>
            <small id="pk9-mmp-artist">Phúc K9 Music Studio</small>
          </span>
        </button>
        <div class="pk9-mmp-btns">
          <button type="button" class="pk9-mmp-btn" data-ms-action="loop" id="pk9-mmp-loop" title="Chế độ lặp">${ICONS.repeatAll}</button>
          <button type="button" class="pk9-mmp-btn" data-ms-action="prev" title="Bài trước">${ICONS.prev}</button>
          <button type="button" class="pk9-mmp-btn pk9-mmp-toggle" data-ms-action="toggle" id="pk9-mmp-toggle" title="Phát / Tạm dừng">${ICONS.play}</button>
          <button type="button" class="pk9-mmp-btn" data-ms-action="next" title="Bài sau">${ICONS.next}</button>
        </div>
      </div>
    `;
    document.body.appendChild(pill);
    return pill;
  }

  function syncTopbarAndMiniBar() {
    const topBtn = document.getElementById('pk9-top-music-btn');
    if (topBtn) {
      topBtn.classList.toggle('is-playing', state.playing);
      const lbl = topBtn.querySelector('.pk9-top-music-lbl');
      if (lbl) lbl.textContent = state.playing ? 'Đang phát' : 'Music';
    }

    const pill = ensureMiniPill();
    const track = getTrackById(state.trackId);
    const shouldShow = !isMusicTabActive() && (state.playing || state.hasStarted);
    pill.classList.toggle('visible', shouldShow);
    pill.classList.toggle('playing', state.playing);

    const titleEl = document.getElementById('pk9-mmp-title');
    const artistEl = document.getElementById('pk9-mmp-artist');
    const thumbEl = document.getElementById('pk9-mmp-thumb');
    const togEl = document.getElementById('pk9-mmp-toggle');
    const loopEl = document.getElementById('pk9-mmp-loop');
    const lm = loopMeta();
    if (titleEl) titleEl.textContent = track.title;
    if (artistEl) artistEl.textContent = track.artist;
    if (thumbEl) thumbEl.src = track.thumb || '/assets/wallpapers/wp-tokyo-night.webp';
    if (togEl) togEl.innerHTML = state.playing ? ICONS.pause : ICONS.play;
    if (loopEl) {
      loopEl.innerHTML = lm.icon;
      loopEl.classList.toggle('active', lm.active);
      loopEl.title = lm.text;
    }
  }

  // ==================== HEADPHONE & QUIET PLACE WELCOME MODAL ====================
  function showWelcomeModalIfNeeded(force) {
    if (!force && localStorage.getItem(STORAGE_WELCOME_KEY)) return;
    if (document.getElementById('pk9-audio-welcome-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'pk9-audio-welcome-modal';
    modal.className = 'pk9-audio-welcome-modal';
    modal.innerHTML = `
      <div class="pk9-aw-card" role="dialog" aria-modal="true" aria-labelledby="pk9-aw-title">
        <div class="pk9-aw-banner">
          <div class="pk9-aw-headphone-ring">🎧</div>
          <span class="pk9-aw-badge">TRẢI NGHIỆM PHÚC K9 AUDIO 4K</span>
        </div>
        <div class="pk9-aw-body">
          <h3 id="pk9-aw-title">Đeo tai nghe &amp; tìm nơi yên tĩnh nhé!</h3>
          <p>
            Hãy <strong>đeo tai nghe</strong> và ngồi ở <strong>nơi yên tĩnh</strong> để tập trung học bài, làm đề hiệu quả nhất. Kho <strong>Music Studio</strong> mới đã có sẵn <strong>${CURATED_TRACKS.length} bài Nhạc Việt Hot, Funk/Phonk, Lofi, Piano &amp; US-UK</strong> kèm chế độ <strong>Lặp (Loop)</strong> và <strong>Tìm kiếm YouTube</strong>.
          </p>
          <div class="pk9-aw-tips">
            <span>🎧 Âm thanh dịu, không chói tai</span>
            <span>🖼️ Hình nền 4K chống mỏi mắt</span>
            <span>⏸️ Mở khóa / Tạm dừng chỉ 1 chạm</span>
          </div>
          <div class="pk9-aw-actions">
            <button type="button" class="pk9-aw-btn-primary" id="pk9-aw-start-music">
              🎧 Bật Nhạc Tập Trung Ngay
            </button>
            <button type="button" class="pk9-aw-btn-secondary" id="pk9-aw-open-studio">
              🎵 Mở Kho Nhạc Studio
            </button>
            <button type="button" class="pk9-aw-btn-ghost" id="pk9-aw-silent">
              🤫 Vào học không cần nhạc
            </button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    requestAnimationFrame(() => modal.classList.add('open'));

    const closeModal = (mode) => {
      try { localStorage.setItem(STORAGE_WELCOME_KEY, '1'); } catch (_) {}
      modal.classList.remove('open');
      setTimeout(() => modal.remove(), 240);
      if (mode === 'play') {
        playTrack(state.trackId);
      } else if (mode === 'studio') {
        const navBtn = document.querySelector('[data-nav-tab="music"]') || document.getElementById('pk9-top-music-btn');
        if (navBtn) {
          navBtn.click();
        } else if (window.PK9_APP && typeof window.PK9_APP.switchTab === 'function') {
          window.PK9_APP.switchTab('music');
        }
      }
    };

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal('silent');
    });
    modal.querySelector('#pk9-aw-start-music')?.addEventListener('click', () => closeModal('play'));
    modal.querySelector('#pk9-aw-open-studio')?.addEventListener('click', () => closeModal('studio'));
    modal.querySelector('#pk9-aw-silent')?.addEventListener('click', () => closeModal('silent'));
  }

  // ==================== GLOBAL DELEGATED EVENTS ====================
  function bindEvents() {
    document.addEventListener('click', (e) => {
      const playCard = e.target.closest('[data-ms-play]');
      if (playCard) {
        playTrack(playCard.getAttribute('data-ms-play'));
        return;
      }

      const favRow = e.target.closest('[data-ms-fav-id]');
      if (favRow) {
        e.stopPropagation();
        toggleFavorite(favRow.getAttribute('data-ms-fav-id'));
        return;
      }

      const catBtn = e.target.closest('[data-ms-cat]');
      if (catBtn) {
        state.cat = catBtn.getAttribute('data-ms-cat');
        savePref();
        renderCategoryChipsOnly();
        renderTrackListOnly();
        return;
      }

      const wpBtn = e.target.closest('[data-wp-choice]');
      if (wpBtn) {
        applyWallpaper(wpBtn.getAttribute('data-wp-choice'), true);
        showToast('🖼️ Đã đổi hình nền 4K');
        return;
      }

      const onlinePlay = e.target.closest('[data-ms-online-play]');
      if (onlinePlay) {
        const id = onlinePlay.getAttribute('data-ms-online-play');
        const found = state.onlineResults.find((x) => x.id === id);
        if (found) {
          saveCustomTrack(found);
          playTrack(found.id);
          renderOnlineResultsSection();
        }
        return;
      }

      const onlineSave = e.target.closest('[data-ms-online-save]');
      if (onlineSave) {
        const id = onlineSave.getAttribute('data-ms-online-save');
        const found = state.onlineResults.find((x) => x.id === id);
        if (found) {
          saveCustomTrack(found);
          renderOnlineResultsSection();
          showToast(`📌 Đã lưu "${found.title}" vào mục Đã lưu`);
        }
        return;
      }

      if (e.target.closest('#pk9-ms-search-yt-btn')) {
        const inp = document.getElementById('pk9-ms-search-input');
        searchOnlineMusic(inp ? inp.value : state.query);
        return;
      }

      if (e.target.closest('#pk9-ms-search-clear')) {
        state.query = '';
        const inp = document.getElementById('pk9-ms-search-input');
        if (inp) inp.value = '';
        const clearBtn = document.getElementById('pk9-ms-search-clear');
        if (clearBtn) clearBtn.hidden = true;
        renderTrackListOnly();
        return;
      }

      const actionBtn = e.target.closest('[data-ms-action]');
      if (actionBtn) {
        const act = actionBtn.getAttribute('data-ms-action');
        if (act === 'toggle') togglePlayPause();
        else if (act === 'next') nextTrack(false);
        else if (act === 'prev') prevTrack();
        else if (act === 'loop') cycleLoopMode();
        else if (act === 'shuffle') toggleShuffle();
        else if (act === 'fav') toggleFavorite(state.trackId);
        else if (act === 'rain') toggleRain();
        else if (act === 'toggle-mv') toggleMvMode();
        else if (act === 'play-first') {
          const list = getFilteredTracks();
          if (list.length) playTrack(list[0].id);
        } else if (act === 'clear-online') {
          state.onlineResults = [];
          state.onlineQuery = '';
          state.onlineError = '';
          renderOnlineResultsSection();
        }
        return;
      }

      // Auto-pause study music when user opens lecture video players
      if (e.target.closest('[data-play-video], .pk9-video-play-overlay, .pk9-brand-play-btn')) {
        if (state.playing) pauseMusic(true);
      }
    });

    document.addEventListener('input', (e) => {
      if (e.target.id === 'pk9-ms-search-input') {
        state.query = e.target.value || '';
        const clearBtn = document.getElementById('pk9-ms-search-clear');
        if (clearBtn) clearBtn.hidden = state.query.length === 0;
        renderTrackListOnly();
      } else if (e.target.id === 'pk9-ms-vol-range') {
        setVolume(Number(e.target.value) / 100);
      } else if (e.target.id === 'pk9-ms-seek') {
        seekTo(Number(e.target.value));
      }
    });

    document.addEventListener('change', (e) => {
      if (e.target.id === 'pk9-ms-sleep-select') {
        setSleepTimer(Number(e.target.value));
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.target && e.target.id === 'pk9-ms-search-input' && e.key === 'Enter') {
        e.preventDefault();
        searchOnlineMusic(e.target.value);
      }
    });

    window.addEventListener('resize', () => {
      if (state.mvOpen && isMusicTabActive()) positionYtHost();
    }, { passive: true });

    window.addEventListener('scroll', () => {
      if (state.mvOpen && isMusicTabActive()) positionYtHost();
    }, { passive: true });
  }

  function init() {
    applyWallpaper(state.wpId, false);
    ensureMiniPill();
    syncTopbarAndMiniBar();
    bindEvents();
    if (isMusicTabActive()) {
      renderStudio();
    }
    setTimeout(() => {
      const onboardingActive = !!document.getElementById('pk9-onboarding-overlay');
      if (!onboardingActive) showWelcomeModalIfNeeded(false);
    }, 1500);
  }

  window.PK9_MUSIC = {
    renderStudio,
    onLeaveTab() {
      positionYtHost();
      syncTopbarAndMiniBar();
    },
    playTrack,
    pauseMusic,
    resumeMusic,
    togglePlayPause,
    nextTrack: () => nextTrack(false),
    prevTrack,
    cycleLoopMode,
    toggleShuffle,
    toggleFavorite,
    searchOnlineMusic,
    applyWallpaper: (id) => applyWallpaper(id, true),
    showWelcomeModal: () => showWelcomeModalIfNeeded(true),
    getState: () => ({ ...state, totalTracks: CURATED_TRACKS.length + state.customTracks.length })
  };

  window.PK9_AMBIENCE = {
    applyWallpaper: (id) => applyWallpaper(id, true),
    playMusic: () => resumeMusic(),
    pauseMusic,
    toggleMusic: togglePlayPause,
    toggleRain,
    showWelcomeModal: () => showWelcomeModalIfNeeded(true),
    WALLPAPER_PRESETS,
    MUSIC_TRACKS: CURATED_TRACKS
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
