# Karaoke Studio

[Tiếng Việt](#tiếng-việt) | [English](#english)

---

## Tiếng Việt

Phần mềm làm phụ đề karaoke chạy trên PC (Electron + React + Canvas), mô phỏng quy trình của
Sayatoo SubtitleMaker 2: nạp nhạc, nạp ảnh/video nền, nhập lời, canh thời gian bằng tap sync,
xem trước hiệu ứng chạy chữ theo từng âm tiết, rồi xuất video hoặc SRT/LRC/TTML.

Toàn bộ xử lý diễn ra cục bộ trên máy — không upload file lên server nào.

### Chức năng

**Màn hình chào & thư viện dự án**
- Mở app là thấy **Welcome** với các thao tác nhanh: tạo dự án mới, duyệt YouTube, nhập audio/video/lời,
  mở file project; bên phải là danh sách dự án.
- **Dự án đã lưu**: `File → Save project` (hoặc `Ctrl+S`) ghi vào **thư viện trên máy** (IndexedDB), kèm
  nhạc và ảnh/video nền, nên mở lại là đầy đủ, không cần file ngoài. Danh sách hiện tên, số dòng, tên
  nhạc/nền, thời điểm lưu; bấm **Open** để mở, **✕** để xoá khỏi máy.
- **Dự án chưa lưu**: bản nháp tự lưu (autosave) hiện thành thẻ *Unsaved autosaved work* với
  **Restore** / **Discard**; dự án đang mở trong cửa sổ hiện thành thẻ *In this window* để quay lại
  bằng **Continue editing**.
- `File → Save a copy as .json…` vẫn xuất file project ra đĩa như trước.
- Xem lại màn hình chào bất cứ lúc nào bằng `File → Welcome / My projects`.

**Tải nhạc / video từ YouTube**
- `File → Browse YouTube…` (hoặc thẻ **Browse YouTube** ở màn hình chào) mở trình duyệt YouTube trong app:
  gõ từ khoá hoặc dán link video/playlist để tìm, xem trước ngay trong cửa sổ, rồi tải.
- Chọn **Audio** (MP3/M4A/WAV/OGG/OPUS/FLAC — dùng làm nhạc nền) hoặc **Video** (MP4/MKV/WEBM, chọn
  độ phân giải tới 4K — dùng làm nền động). Có thanh tiến độ, huỷ giữa chừng, và nút
  **Use as audio** / **Use as background video** để đưa file vừa tải vào project ngay.
- File tải về nằm trong thư mục **Downloads** của máy; nút **Open folder** mở đúng chỗ.
- Tải xuống dùng **yt-dlp** có sẵn trên máy (bản cài bằng `pip install -U yt-dlp` hoặc `yt-dlp.exe` trên
  PATH). App tự dò; nếu không thấy sẽ có nút **Choose yt-dlp.exe…** để chỉ đường một lần (được ghi nhớ).
  Việc chuyển định dạng dùng ffmpeg đi kèm app (hoặc ffmpeg trên PATH).
- Chỉ bản desktop mới tải được; bản chạy trên trình duyệt hiển thị ghi chú và dùng **Import audio/video**.

**Nhập liệu**
- Nhạc nền: MP3, WAV, M4A, OGG, FLAC, AAC (giải mã bằng Web Audio, có waveform thật).
- Ảnh nền (JPG/PNG/WebP/GIF) hoặc video nền (MP4/WebM/MOV tuỳ codec trình duyệt hỗ trợ).
- Lời: dán trực tiếp, hoặc nhập file **SRT, LRC (kể cả enhanced LRC), KRC, TTML/DFXP/XML, KAS, TXT**.
- File **KAS** (project Sayatoo KaraTitleMaker2, JSON UTF-16LE): đọc cả lời theo từng âm tiết lẫn
  style, bố cục 2 hàng và 5 module hiệu ứng; xuất ngược lại giữ nguyên GUID để Sayatoo mở được.
- File **MIDI / KAR** (`.mid`, `.midi`, `.kar`): hộp thoại nhập hiện danh sách **kênh** kèm tên track
  và số nốt — chọn đúng kênh **melody/vocal**; nốt của kênh đó được vẽ đè lên dải sóng âm để bạn
  canh lời với nhạc, và có thể đổi kênh bất cứ lúc nào ở ô **Melody:** dưới timeline.
- **MIDI không tự phát tiếng**: file `.mid/.kar` chỉ để vẽ nốt và lấy lời, muốn nghe vẫn phải có file
  audio như trước. Ở bản desktop, hộp thoại nhập có thêm ô **“Render an audio track from the Windows
  soundfont (gm.dls)”**: app đọc soundfont General MIDI có sẵn trên Windows
  (`C:\Windows\System32\drivers\gm.dls`), tổng hợp toàn bộ kênh (đúng program của từng kênh, kênh 10
  dùng bộ trống GM) ra file WAV rồi nạp vào làm nhạc nền — vẫn là phát file audio chứ không phát MIDI.
  Soundfont không nằm trong bộ cài, chỉ đọc từ máy đang chạy; trình duyệt (bản dev) không có ô này.
- Lời nhúng trong file KAR được nhập luôn, **tự động xuống dòng** ở ranh giới từ khi câu quá dài
  (ngưỡng 42 ký tự), mỗi âm tiết giữ mốc thời gian riêng lấy từ sự kiện lyric của file.
- Văn bản trong file nhạc/lời được giải mã theo BOM → UTF-8 → Windows-1252, kèm bước sửa
  **mojibake** (“Tiáº¿ng Viá»‡t” → “Tiếng Việt”), nên lời tiếng Việt bị lưu bằng bảng mã cũ vẫn đọc được.
- Khi nhập SRT / LRC / TTML / KRC / TXT / MIDI, các dòng **tự luân phiên hàng 1 và hàng 2**
  (câu 1 hàng 1, câu 2 hàng 2, câu 3 hàng 1…) nên không phải bấm chuyển hàng thủ công; dòng nào
  chồng thời gian lên câu trước thì lấy hàng còn trống. Trộn 2 ca sĩ / hai bè thì dùng
  **Edit → Split overlapping lines into 2 rows** hoặc nút ở cột Row để chỉnh tay.
- Mở lại project `.karaoke.json` (đã nhúng sẵn nhạc + ảnh/video nền).
- **Tự lưu (autosave)**: project, nhạc và nền được ghi vào IndexedDB mỗi 15 giây và ngay sau khi
  ngừng sửa ~2,5 giây; khi mở lại app, nếu có bản nháp chưa đóng, hộp thoại
  “Recover autosaved draft” hiện ra để **Restore** hoặc **Discard**.
- **Tệp lưu trên đĩa**: bản desktop còn ghi thêm tệp thật — bản nháp ở
  `saves\autosave.karaoke.json` và mỗi lần `Ctrl+S` một tệp `saves\<tên bài>.karaoke.json` — trong
  `%APPDATA%\Karaoke Studio`, nên tắt máy mở lại vẫn còn. `File → Open save folder` mở thư mục đó;
  `File → Open project file…` mở lại tệp đã lưu.

**Canh thời gian**
- **Line tap**: bấm `Enter` theo nhịp để đóng dấu thời điểm bắt đầu từng dòng.
- **Word tap**: canh từng âm tiết của dòng đang chọn.
- **Syllables**: tự chia dòng thành các âm tiết có mốc thời gian riêng.
- **Auto spread**: dàn đều toàn bộ lời theo độ dài bài nhạc.
- Kéo khối lời trên timeline để dời, kéo mép để cắt; sửa trực tiếp giờ start/end trong bảng lời.
- **Nháy đúp vào ô âm tiết** trên timeline để sửa chữ của âm tiết đó; thời gian các âm tiết trong dòng
  được chia lại theo chữ mới.
- Shift ±0.1s toàn bộ, xoá timing âm tiết, xoá dòng.

**Thông tin bài hát & Structure**
- `Tools → Song info & structure…` mở thẻ thông tin bài hát vẽ ở đầu video: bật/tắt, tên bài, ca sĩ,
  nhà sản xuất, ngôn ngữ, ảnh bìa, thời gian hiện/ẩn, và dòng **Structure** ở góc dưới trái.
- **Structure** là danh sách các đoạn của bài theo thứ tự: Intro, Verse, Pre-Chorus, Chorus,
  Post-Chorus, Hook, Refrain, Bridge, Instrumental, Outro — mỗi đoạn có ảnh tag và thời gian
  start/end. Dòng chữ trên thẻ ghi các đoạn theo thời gian, ví dụ `Structure: Intro – Verse – Chorus`.
- Trên timeline có **thanh Structure** (khối hồng có ảnh tag + tên đoạn, giữa sóng âm và các dòng lời):
  kéo giữa khối để dời cả đoạn, kéo mép để đổi thời gian bắt đầu/kết thúc. Thanh này chỉ dùng để
  chỉnh, không xuất vào video.

**Hiển thị (khớp thông số kiểu Sayatoo)**
- Preset khung hình 1920×1080, 1280×720, 4K, vuông, dọc.
- Font, cỡ chữ, độ đậm, màu chữ, **màu chạy karaoke**, viền (stroke), bóng đổ (shadow).
- Vị trí X/Y, canh trái/giữa/phải, khoảng cách 2 hàng, hiện dòng kế tiếp (thu nhỏ + mờ).
- **Màu riêng cho từng ca sĩ**: mỗi hàng lyric có tên ca sĩ và bộ màu chữ / màu chạy riêng (hàng
  nào không đặt thì dùng màu chung); màu này đi theo cả bản xem trước, video và file ASS/SRT.
- Hiệu ứng: sweep (chạy mượt), per word (nhảy từng chữ), fade in/out, roll, zoom, làm tối nền.
- **Dòng kế tiếp**: dòng mờ chỉ hiện trong khoảng trống giữa hai dòng trên cùng một hàng. Đầu bài,
  hàng để trống hoàn toàn cho đến lúc dòng lời bắt đầu hiện (mặc định trước chữ đầu 5 giây).
- **Piano roll / MIDI**: thay cho thẻ kênh cũ, nốt rơi kiểu video piano cho mọi kênh đang bật, có
  bật/tắt, khung đặt, độ mờ và màu trong panel Style / Settings; có thể xuất vào video.

**Tách vocal / nhạc đệm (chỉ bản PC)**
- `Tools → Separate vocals / instrumental…` tách bài đang mở thành **Vocals** và **Instrumental**
  (MP3 320 kbps), rồi dùng ngay một file làm nhạc nền bằng nút trong hộp thoại.
- **Ultimate Vocal Remover 6**: app tự tìm `UVR_CLI.exe` của bản UVR 6 đã cài trên máy
  (`%LOCALAPPDATA%\Programs\Ultimate Vocal Remover 6\`), lấy danh sách model từ chính UVR 6
  (VR Arc, MDX-Net, Demucs…) và gọi UVR 6 tách. Có nút **Choose UVR_CLI.exe…** nếu cài chỗ khác
  (đường dẫn được ghi nhớ trong `%APPDATA%\Karaoke Studio\stems.json`).
- **Built-in MDX-Net**: các model MDX-Net cổ điển chạy ngay trong app bằng `onnxruntime-node`,
  không cần UVR.
- File kết quả được lưu vào thư mục Downloads theo tên `<tên bài> (Vocals).mp3` /
  `<tên bài> (Instrumental).mp3`. Có thanh tiến độ và nút Cancel.

**Xuất**
- **Video**: `File → Render video…` mở cửa sổ **Export video** để chọn:
  - Độ phân giải: 480p, 720p (HD), 1080p (Full HD), 1440p (2K), 2160p (4K).
  - Tốc độ khung hình: 24, 25, 30, 50, 60 fps.
  - Đuôi tệp: MP4, MOV, MKV (H.264 + AAC) hoặc WebM (VP9 + Opus).
  
  Bấm **Export** rồi chọn nơi lưu; cửa sổ đó thay bằng cửa sổ chờ có **phần trăm đã xuất**, **thanh
  tiến trình**, **thời gian còn lại** ước tính và nút Cancel. Trên bản desktop, từng khung hình được
  vẽ ở đúng độ phân giải đã chọn rồi đẩy thẳng vào **ffmpeg** — không ghi màn hình, không rơi khung,
  chạy được cả khi cửa sổ ở nền. Bản web (dev) vẫn dùng MediaRecorder thời gian thực và ra WebM/MP4
  tuỳ codec.
- **SRT**, **SRT (styled)** (`<font color face>` + `<b>`), **LRC**, **KRC** (karaoke Kugou, từng âm
  tiết), **ASS** (Aegisub, có `\k` từng âm tiết, `\pos`/`\an` theo 2 hàng và style riêng từng ca
  sĩ), **TTML** (có `<span>` cho từng âm tiết khi đã canh word).
- **KAS** (project Sayatoo KaraTitleMaker2, UTF-16LE): xuất đúng `rows`/`element` theo mili-giây và
  giữ nguyên 5 GUID module (Fill, Signals, Mask, Zoom, CrossFade) nên file mở lại được trong Sayatoo.
- **PNG** khung hình hiện tại.
- **Project .karaoke.json**.

### Chạy bản web (dev)

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # build tĩnh vào dist/
```

### Chạy như ứng dụng desktop (PC)

```bash
npm install
npm run build
npm run electron                    # mở cửa sổ app
```

Chế độ dev có hot reload:

```bash
npm run electron:dev
```

Đóng gói bản portable cho Windows:

```bash
npm run dist:win
```

### Quy trình làm một bài (5 bước)

1. **File → Import audio** chọn file nhạc, hoặc **Browse YouTube** để tải bài hát về máy rồi bấm
   **Use as audio**.
2. **File → Import lyrics** (SRT/LRC/KRC/TTML/KAS/**MID|KAR**) hoặc **Paste** dán lời; nếu chỉ có chữ
   trơn thì bật “Spread across the audio”. Với .mid/.kar: chọn kênh melody trong hộp thoại, rồi canh
   giờ lời theo các nốt đã vẽ trên dải sóng.
3. Bấm ▶ nghe và bật **Line tap**, bấm `Enter` đúng lúc mỗi dòng bắt đầu. Nếu bài có 2 ca sĩ /
   hai bè chồng nhau, dùng **Edit → Split overlapping lines into 2 rows** sau khi canh xong.
4. Chọn từng dòng → **Syllables** → bật **Word tap** → bấm `Enter` theo từng chữ để chạy màu
   karaoke thật khớp; nháy đúp ô âm tiết để sửa chữ; tinh chỉnh màu/viền/bóng ở panel bên phải.
5. **File → Render video** → chọn độ phân giải, fps, đuôi tệp → **Export**. Có thể thêm thẻ thông tin
   bài hát và các đoạn Structure trước khi xuất.

Không cần bấm lưu giữa chừng: bản nháp được tự lưu liên tục. Nếu app treo hoặc bị đóng nhầm,
mở lại là thấy hộp thoại khôi phục; chọn **Discard draft** thì bản nháp bị xoá hẳn.

### Phím tắt

| Phím | Tác dụng |
| --- | --- |
| `Space` | Phát / tạm dừng |
| `Enter` | Đóng dấu tap (Line tap / Word tap) |
| `←` / `→` | Tua 1 giây (`Shift` = 5 giây) |
| `Del` | Xoá dòng đang chọn |
| `Ctrl` + `S` | Lưu project |
| `Ctrl` + `N` | Tạo project mới |
| `Ctrl` + `,` | Mở Settings |
| Cuộn chuột trên timeline | Zoom (giữ `Shift` để zoom quanh con trỏ) |

### Cấu trúc mã nguồn

```
src/
  App.tsx                 điều phối toàn bộ ứng dụng
  types.ts                kiểu dữ liệu + style mặc định
  components/Welcome.tsx  màn hình chào: thao tác nhanh + dự án đã lưu / chưa lưu
  components/YouTubeDialog.tsx  duyệt YouTube, xem trước, tải audio/video
  components/StemDialog.tsx     tách vocal/nhạc đệm: model UVR 6 + MDX-Net
  components/SongInfoDialog.tsx thẻ thông tin bài hát + các đoạn Structure
  components/WordEditDialog.tsx sửa chữ của một âm tiết
  components/ExportVideoDialog.tsx chọn độ phân giải/fps/đuôi tệp, cửa sổ chờ xuất
  lib/audioEngine.ts      phát nhạc, đo waveform, xuất audio track cho recorder
  lib/library.ts          thư viện dự án trên máy (IndexedDB: bản đã lưu + media nhúng)
  lib/ytdlp.ts            kiểu dữ liệu + cầu nối tới yt-dlp trong Electron
  lib/stems.ts            kiểu dữ liệu + cầu nối tách vocal trong Electron
  lib/renderer.ts         render khung hình karaoke lên canvas
  lib/songInfo.ts         vẽ thẻ thông tin bài hát, ảnh tag Structure
  lib/midiOverlays.ts     piano roll nốt rơi + đường hướng dẫn cao độ
  lib/parsers.ts          đọc SRT / LRC / KRC / TTML / TXT
  lib/midi.ts             đọc .mid/.kar: kênh + nốt melody, lời KAR tự xuống dòng, sửa mã hoá
  lib/dls.ts              đọc soundfont gm.dls của Windows (instrument, sample, loop)
  lib/midiAudio.ts        render MIDI ra WAV bằng soundfont Windows (synth offline + ghi WAV)
  lib/exporters.ts        ghi SRT / LRC / KRC / TTML / ASS
  lib/kas.ts              đọc / ghi .kas (Sayatoo): UTF-16LE, style, 5 GUID module
  lib/autosave.ts         lưu nháp tự động + khôi phục (IndexedDB, fallback localStorage)
  lib/videoExport.ts      ghi video thời gian thực (MediaRecorder) + xuất PNG
  lib/ffmpegExport.ts     render offline: vẽ từng khung, đẩy raw RGBA sang ffmpeg (desktop)
  components/             MenuBar, Preview, LyricList, Inspector, Timeline, Transport
public/tags/              ảnh tag cho các đoạn Structure (intro, verse, chorus…)
electron/main.cjs         vỏ Electron, IPC render/stems, ffmpeg, gm.dls, UVR 6, YouTube bằng yt-dlp
electron/preload.cjs      cầu contextBridge cho render, stems, soundfont và yt-dlp
```

### Bản Android (điện thoại)

App được gói bằng **Capacitor** (`android/`), dùng chung mã giao diện với bản PC.

```bash
npm install
npm run android:apk     # build web + sync + gradlew assembleDebug
```

APK nằm ở `android/app/build/outputs/apk/debug/app-debug.apk`. Cần JDK 21 và Android SDK
(`ANDROID_HOME` trỏ tới thư mục SDK, `compileSdk 37`, `build-tools 37.0.0`).

**Giao diện điện thoại**: dưới 860px, app chuyển sang một cột và có thanh tab dưới cùng —
**Lyrics / Preview / Style / Timeline**; nút và ô nhập lớn hơn cho ngón tay, menu xổ toàn chiều ngang,
hộp thoại trượt từ đáy, chừa vùng an toàn cho tai thỏ và thanh điều hướng.

**Khác bản PC**: bản điện thoại không có yt-dlp, ffmpeg, tách vocal (UVR) và soundfont Windows.
Video được ghi thời gian thực (MediaRecorder) và tệp xuất ra (SRT/LRC/KRC/KAS/ASS/TTML/PNG/MP4)
được ghi vào bộ nhớ tạm rồi mở bảng chia sẻ của Android để lưu vào Downloads.

### Đóng gói thành file .exe cho Windows

```bash
npm install
npm run dist:win
```

Kết quả: `release/Karaoke-Studio-<phiên bản>.exe` — một file chạy trực tiếp (portable, không cần cài
đặt). Bản chưa ký số nên lần đầu Windows SmartScreen có thể hiện “More info → Run anyway”.
Thư mục `release/win-unpacked/` chứa bản đã giải nén nếu muốn chạy nhanh hơn hoặc copy đi nơi khác.

### Ghi chú kỹ thuật

- Bản desktop render bằng **ffmpeg** (`ffmpeg-static`, binary ~80 MB đi kèm, giải nén ra
  `app.asar.unpacked`): mỗi khung được vẽ ở đúng thời điểm rồi gửi dưới dạng raw RGBA, ffmpeg mã
  hoá H.264 `-preset veryfast -crf 18` + AAC (MP4/MOV/MKV) hoặc VP9 + Opus (WebM). Không phụ thuộc
  tốc độ ghi màn hình, 1080p30 đo được ~9 ms/khung ở phía renderer. Bản chạy trên trình duyệt
  (không có Electron) vẫn dùng MediaRecorder thời gian thực.
- Độ phân giải xuất được vẽ bằng cách nhân tỉ lệ khung hình gốc (480p → 3840×2160), nên bố cục,
  cỡ chữ và vị trí giữ nguyên so với bản xem trước.
- Video nền được tua đúng khung khi render offline; nếu file nền không seek được, khung đó dùng
  hình đang có (tối đa chờ 0,5 s mỗi lần tua).
- Định dạng MP4 chỉ khả dụng khi codec được hỗ trợ (Chromium mới hỗ trợ H.264/MP4 trong
  MediaRecorder); nếu không, app tự chuyển sang WebM.
- Ảnh/video nền được nhúng vào project để mở lại đầy đủ; video rất lớn (>60 MB) chỉ được lưu
  đường dẫn tạm trong phiên làm việc, không nhúng vào file project.
- Autosave lưu vào IndexedDB (dữ liệu nhạc/nền có thể vài chục MB, vượt hạn mức localStorage);
  nếu IndexedDB không dùng được thì chỉ phần lời + style được giữ trong localStorage. Bản nháp
  chỉ có một bản mới nhất, bị xoá khi chọn Discard hoặc khi tạo project mới.
- Màu/tên ca sĩ của từng hàng nằm trong `style.rows` nên được lưu vào project và dùng cho bản
  xem trước, ASS và SRT styled. File `.kas` không có khái niệm ca sĩ riêng nên khi xuất KAS chỉ
  giữ vị trí/canh lề của 2 hàng.
- `.kas` là JSON của Sayatoo lưu bằng UTF-16LE (BOM `FF FE`), thời gian tính bằng mili-giây,
  màu là số ARGB 32-bit. File nhập vào được giữ nguyên `modules`, `project_setting` và mọi khoá
  style lạ; khi xuất chỉ ghi đè những khoá có thể chỉnh trong app. Sayatoo không có GUID cho hiệu
  ứng Roll nên Roll được ghi thành cross-fade, và các stop màu thứ hai của viền được giữ nguyên.
- Thư viện dự án và bản nháp dùng hai IndexedDB riêng; bản nháp chỉ có một bản mới nhất và bị xoá khi
  lưu dự án, khi Discard hoặc khi tạo project mới. Tên/đường dẫn yt-dlp đã chọn lưu trong
  `%APPDATA%/Karaoke Studio/ytdlp.json`; đường dẫn `UVR_CLI.exe` lưu trong `stems.json` cùng thư mục.
- Tìm kiếm YouTube dùng `yt-dlp "ytsearch…" --dump-json`; tải xuống dùng `-x --audio-format …` cho audio
  và `bv*+ba --merge-output-format` cho video, file tạm được đặt tên riêng để tìm lại chính xác sau khi
  yt-dlp ghép/đổi định dạng.
- Tách bằng **UVR 6**: app chạy `UVR_CLI.exe list-models` để lấy model rồi
  `UVR_CLI.exe separate --method <method> --model <tên> --defaults --format MP3 --set mp3_bit_set=320k --output <thư mục tạm> <file>`,
  sau đó chép file MP3 kết quả sang Downloads và xoá thư mục tạm. Model MDX-Net cổ điển vẫn chạy
  trong tiến trình Electron bằng `onnxruntime-node`.

### Giấy phép

Dự án phát hành theo **GNU General Public License v3.0 (GPL-3.0)**. Xem file [LICENSE](LICENSE)
để đọc toàn bộ nội dung giấy phép.

---

## English

Karaoke subtitle maker for PC (Electron + React + Canvas). It follows the Sayatoo SubtitleMaker 2
workflow: load music, load a background image or video, enter the lyrics, time them with tap sync,
preview the word-by-word karaoke effect, then export a video or SRT/LRC/TTML files.

Everything runs locally on your computer — no file is uploaded to any server.

### Features

**Welcome screen & project library**
- The app opens on **Welcome** with quick actions: new project, browse YouTube, import audio, video
  or lyrics, open a project file; the saved projects are listed on the right.
- **Saved projects**: `File → Save project` (or `Ctrl+S`) writes to the **on-device library** (IndexedDB)
  together with the music and background, so a project reopens complete without external files. The
  list shows the name, line count, audio/background names and save time; press **Open** to open it or
  **✕** to delete it from the computer.
- **Unsaved work**: the autosaved draft appears as an *Unsaved autosaved work* card with **Restore**
  and **Discard**; the project open in the window appears as an *In this window* card with
  **Continue editing**.
- `File → Save a copy as .json…` still writes a project file to disk.
- Return to the welcome screen at any time with `File → Welcome / My projects`.

**Download music / video from YouTube**
- `File → Browse YouTube…` (or the **Browse YouTube** card on the welcome screen) opens an in-app
  YouTube browser: type a keyword or paste a video/playlist link, preview inside the window, then
  download.
- Choose **Audio** (MP3/M4A/WAV/OGG/OPUS/FLAC — for the music track) or **Video** (MP4/MKV/WEBM,
  up to 4K — for a moving background). There is a progress bar, a cancel button, and
  **Use as audio** / **Use as background video** buttons to load the downloaded file right away.
- Files are saved in the computer's **Downloads** folder; **Open folder** opens that folder.
- Downloads use **yt-dlp** installed on the computer (`pip install -U yt-dlp`, or `yt-dlp.exe` on the
  PATH). The app finds it automatically; if it is missing, **Choose yt-dlp.exe…** lets you pick it
  once (the path is remembered). Format conversion uses the ffmpeg bundled with the app (or ffmpeg
  on the PATH).
- Only the desktop build can download; the browser build shows a note and asks you to use
  **Import audio/video**.

**Input**
- Audio: MP3, WAV, M4A, OGG, FLAC, AAC (decoded with Web Audio, real waveform shown).
- Background image (JPG/PNG/WebP/GIF) or background video (MP4/WebM/MOV if the codec is supported).
- Lyrics: paste directly, or import **SRT, LRC (including enhanced LRC), KRC, TTML/DFXP/XML, KAS, TXT**.
- **KAS** files (Sayatoo KaraTitleMaker2 projects, UTF-16LE JSON): read syllable timings, style,
  two-row layout and the five effect modules; export keeps the same GUIDs so Sayatoo can open the file.
- **MIDI / KAR** files (`.mid`, `.midi`, `.kar`): the import dialog lists **channels** with track names
  and note counts — pick the **melody/vocal** channel. Its notes are drawn over the waveform to help
  you time the words, and you can change the channel at any time in the **Melody:** box under the
  timeline.
- **MIDI does not play sound by itself**: `.mid/.kar` files only draw notes and supply lyrics; you still
  need an audio file to listen. In the desktop build the import dialog has a
  **“Render an audio track from the Windows soundfont (gm.dls)”** checkbox: the app reads the General
  MIDI soundfont shipped with Windows (`C:\Windows\System32\drivers\gm.dls`), synthesises every
  channel (using each channel's program, drum kit on channel 10) to a WAV file and loads it as the
  music track — it still plays an audio file, not MIDI. The soundfont is not bundled; it is read from
  the running computer. The browser (dev) build has no such option.
- Lyrics embedded in a KAR file are imported too and **wrap automatically** at word boundaries when a
  line is too long (42-character threshold); each syllable keeps its own time from the file.
- Text in music/lyric files is decoded as BOM → UTF-8 → Windows-1252, with a **mojibake** repair step
  (“Tiáº¿ng Viá»‡t” → “Tiếng Việt”), so Vietnamese lyrics saved in old code pages still read correctly.
- When importing SRT / LRC / TTML / KRC / TXT / MIDI, lines **alternate between row 1 and row 2**
  automatically (line 1 on row 1, line 2 on row 2, line 3 on row 1…), so no manual row switching is
  needed; a line that overlaps the previous one takes the free row. For two singers or two voices
  overlapping, use **Edit → Split overlapping lines into 2 rows** or the Row column button.
- Reopen `.karaoke.json` project files (audio and background are embedded).
- **Autosave**: project, audio and background are written to IndexedDB every 15 seconds and about
  2.5 seconds after editing stops; on the next launch an unfinished draft opens the
  “Recover autosaved draft” dialog with **Restore** and **Discard**.
- **Files on disk**: the desktop build also writes real files — the draft in
  `saves\autosave.karaoke.json` and one `saves\<song name>.karaoke.json` per `Ctrl+S` — inside
  `%APPDATA%\Karaoke Studio`, so they survive a restart. `File → Open save folder` opens that folder;
  `File → Open project file…` reopens a saved file.

**Timing**
- **Line tap**: press `Enter` on the beat to mark the start of each line.
- **Word tap**: time each syllable of the selected line.
- **Syllables**: split a line into syllables with their own times.
- **Auto spread**: spread all lyrics evenly across the length of the song.
- Drag a lyric block on the timeline to move it, drag its edges to trim; edit start/end times
  directly in the lyric table.
- **Double-click a syllable cell** on the timeline to change its text; the syllable times inside the
  line are split again for the new text.
- Shift all lines by ±0.1 s, remove syllable timings, delete a line.

**Song info & Structure**
- `Tools → Song info & structure…` opens the song info card drawn at the start of the video: on/off,
  title, artist, producer, language, cover image, show/hide times, and the **Structure** line in the
  bottom-left corner.
- **Structure** is the ordered list of song parts: Intro, Verse, Pre-Chorus, Chorus, Post-Chorus,
  Hook, Refrain, Bridge, Instrumental, Outro. Each part has a tag image and start/end times. The card
  shows the parts in time order, for example `Structure: Intro – Verse – Chorus`.
- The **Structure track** on the timeline (pink blocks with the tag image and part name, between the
  waveform and the lyric rows) lets you drag a block to move the part and drag its edges to change
  its start/end time. This track is for editing only and is not exported into the video.

**Look (matching Sayatoo parameters)**
- Frame presets: 1920×1080, 1280×720, 4K, square, vertical.
- Font, size, weight, base colour, **karaoke highlight colour**, stroke, shadow.
- X/Y position, left/center/right alignment, row spacing, next-line preview (smaller + dimmed).
- **Per-singer colours**: each lyric row has a singer name and its own base/highlight colours (rows
  without their own colours use the shared ones). The colours apply to the preview, the video and
  ASS/SRT exports.
- Effects: sweep, per word, fade in/out, roll, zoom, background dim.
- **Next line**: the dim preview appears only in gaps between two lines on the same row. At the start
  of the song the row stays completely empty until the line's lead-in starts (default 5 seconds
  before the first word).
- **Piano roll / MIDI**: replaces the old channel card with a falling-notes piano roll for every
  unmuted channel, with on/off, frame position, opacity and colour in the Style / Settings panel; it
  can be included in the exported video.

**Vocal / instrumental separation (PC build only)**
- `Tools → Separate vocals / instrumental…` splits the open song into **Vocals** and
  **Instrumental** (MP3 320 kbps) and lets you load either file as the music track right from the
  dialog.
- **Ultimate Vocal Remover 6**: the app finds `UVR_CLI.exe` from an installed UVR 6
  (`%LOCALAPPDATA%\Programs\Ultimate Vocal Remover 6\`), reads the model list from UVR 6 itself
  (VR Arc, MDX-Net, Demucs…) and asks UVR 6 to separate. **Choose UVR_CLI.exe…** handles a custom
  install location (remembered in `%APPDATA%\Karaoke Studio\stems.json`).
- **Built-in MDX-Net**: classic MDX-Net models run inside the app with `onnxruntime-node`; UVR is
  not needed for them.
- Output files are saved in the Downloads folder as `<song name> (Vocals).mp3` and
  `<song name> (Instrumental).mp3`. Progress is shown, with a Cancel button.

**Export**
- **Video**: `File → Render video…` opens the **Export video** window where you choose:
  - Resolution: 480p, 720p (HD), 1080p (Full HD), 1440p (2K), 2160p (4K).
  - Frame rate: 24, 25, 30, 50, 60 fps.
  - File type: MP4, MOV, MKV (H.264 + AAC) or WebM (VP9 + Opus).
  
  Press **Export** and pick the save location; the same window becomes the waiting window with the
  **exported percentage**, a **progress bar**, the **estimated time left** and a Cancel button. In the
  desktop build every frame is drawn at the chosen resolution and piped straight into **ffmpeg** — no
  screen recording, no dropped frames, and it keeps working while the window is in the background.
  The web (dev) build still records in real time with MediaRecorder and saves WebM/MP4 depending on
  the available codec.
- **SRT**, **SRT (styled)** (`<font color face>` + `<b>`), **LRC**, **KRC** (Kugou karaoke,
  syllable-level), **ASS** (Aegisub, with `\k` per syllable, `\pos`/`\an` for two rows and per-singer
  styles), **TTML** (with `<span>` per syllable once words are timed).
- **KAS** (Sayatoo KaraTitleMaker2 project, UTF-16LE): writes the correct `rows`/`element` in
  milliseconds and keeps the five module GUIDs (Fill, Signals, Mask, Zoom, CrossFade), so Sayatoo can
  open the file again.
- **PNG** of the current frame.
- **Project .karaoke.json**.

### Run the web build (dev)

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # static build into dist/
```

### Run as a desktop app (PC)

```bash
npm install
npm run build
npm run electron                    # open the app window
```

Dev mode with hot reload:

```bash
npm run electron:dev
```

Package the Windows portable build:

```bash
npm run dist:win
```

### Making one song (5 steps)

1. **File → Import audio** to pick the music file, or **Browse YouTube** to download the song and
   press **Use as audio**.
2. **File → Import lyrics** (SRT/LRC/KRC/TTML/KAS/**MID|KAR**) or **Paste** plain lyrics; for plain
   text turn on “Spread across the audio”. For `.mid/.kar`, pick the melody channel in the dialog,
   then time the lyrics against the notes drawn over the waveform.
3. Press ▶ to play and turn on **Line tap**; press `Enter` as each line starts. For two singers or
   two overlapping voices, use **Edit → Split overlapping lines into 2 rows** after timing.
4. Select a line → **Syllables** → turn on **Word tap** → press `Enter` for each word to make the
   colour wipe match the singing; double-click a syllable cell to fix its text; adjust
   colour/stroke/shadow in the right panel.
5. **File → Render video** → choose resolution, fps and file type → **Export**. You can add the song
   info card and Structure parts before exporting.

No manual saving is needed: the draft is autosaved continuously. If the app crashes or is closed by
mistake, the recovery dialog appears on the next launch; **Discard draft** deletes the draft for good.

### Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `Enter` | Place a tap (Line tap / Word tap) |
| `←` / `→` | Seek 1 second (`Shift` = 5 seconds) |
| `Del` | Delete the selected line |
| `Ctrl` + `S` | Save project |
| `Ctrl` + `N` | New project |
| `Ctrl` + `,` | Open Settings |
| Mouse wheel on the timeline | Zoom (hold `Shift` to zoom around the pointer) |

### Source layout

```
src/
  App.tsx                 main application logic
  types.ts                data types + default style
  components/Welcome.tsx  welcome screen: quick actions + saved/unsaved projects
  components/YouTubeDialog.tsx  browse YouTube, preview, download audio/video
  components/StemDialog.tsx     vocal/instrumental separation: UVR 6 + MDX-Net models
  components/SongInfoDialog.tsx song info card + Structure parts
  components/WordEditDialog.tsx edit the text of one syllable
  components/ExportVideoDialog.tsx resolution/fps/file type picker and export progress window
  lib/audioEngine.ts      playback, waveform, audio track capture for the recorder
  lib/library.ts          on-device project library (IndexedDB: saved projects + embedded media)
  lib/ytdlp.ts            data types + bridge to yt-dlp in Electron
  lib/stems.ts            data types + bridge to vocal separation in Electron
  lib/renderer.ts         draw a karaoke frame on the canvas
  lib/songInfo.ts         draw the song info card and Structure tag images
  lib/midiOverlays.ts     falling-notes piano roll + pitch guide
  lib/parsers.ts          read SRT / LRC / KRC / TTML / TXT
  lib/midi.ts             read .mid/.kar: channels + melody notes, KAR lyric wrapping, encoding repair
  lib/dls.ts              read the Windows gm.dls soundfont (instruments, samples, loops)
  lib/midiAudio.ts        render MIDI to WAV with the Windows soundfont (offline synth + WAV writer)
  lib/exporters.ts        write SRT / LRC / KRC / TTML / ASS
  lib/kas.ts              read / write .kas (Sayatoo): UTF-16LE, style, 5 module GUIDs
  lib/autosave.ts         autosave + recovery (IndexedDB, localStorage fallback)
  lib/videoExport.ts      real-time video recording (MediaRecorder) + PNG export
  lib/ffmpegExport.ts     offline render: draw each frame, pipe raw RGBA to ffmpeg (desktop)
  components/             MenuBar, Preview, LyricList, Inspector, Timeline, Transport
public/tags/              tag images for the Structure parts (intro, verse, chorus…)
electron/main.cjs         Electron shell, render/stems IPC, ffmpeg, gm.dls, UVR 6, YouTube via yt-dlp
electron/preload.cjs      contextBridge for render, stems, soundfont and yt-dlp
```

### Android build (phone)

The app is packaged with **Capacitor** (`android/`) and shares the UI code with the PC build.

```bash
npm install
npm run android:apk     # web build + sync + gradlew assembleDebug
```

The APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. It needs JDK 21 and the Android
SDK (`ANDROID_HOME` pointing to the SDK folder, `compileSdk 37`, `build-tools 37.0.0`).

**Phone layout**: below 860px the app switches to one column with a bottom tab bar —
**Lyrics / Preview / Style / Timeline**; buttons and inputs are larger for fingers, menus span the
full width, dialogs slide up from the bottom, and safe areas are kept for the notch and the
navigation bar.

**Differences from the PC build**: the phone build has no yt-dlp, ffmpeg, vocal separation (UVR) or
Windows soundfont. Video is recorded in real time (MediaRecorder), and exported files
(SRT/LRC/KRC/KAS/ASS/TTML/PNG/MP4) are written to temporary storage and then handed to the Android
share sheet to save into Downloads.

### Build a Windows .exe

```bash
npm install
npm run dist:win
```

Result: `release/Karaoke-Studio-<version>.exe` — a single portable executable (no install needed).
It is not code-signed, so the first launch may show Windows SmartScreen: “More info → Run anyway”.
The `release/win-unpacked/` folder holds the unpacked build if you want a faster start or to copy it
elsewhere.

### Technical notes

- The desktop build renders with **ffmpeg** (`ffmpeg-static`, an ~80 MB binary extracted to
  `app.asar.unpacked`): each frame is drawn at the exact time and sent as raw RGBA; ffmpeg encodes
  H.264 `-preset veryfast -crf 18` + AAC (MP4/MOV/MKV) or VP9 + Opus (WebM). It does not depend on
  the screen recording speed; 1080p30 measured ~9 ms/frame on the renderer side. The browser build
  (no Electron) still uses real-time MediaRecorder.
- Export resolutions are drawn by scaling the original frame (480p → 3840×2160), so the layout, text
  sizes and positions stay the same as in the preview.
- A background video is seeked to the exact frame during offline rendering; if the file cannot seek,
  that frame uses the current picture (up to 0.5 s wait per seek).
- MP4 is only available when the codec is supported (recent Chromium supports H.264/MP4 in
  MediaRecorder); otherwise the app falls back to WebM.
- Background images/videos are embedded into the project so it reopens complete; very large videos
  (>60 MB) only keep a temporary path for the session and are not embedded in the project file.
- Autosave uses IndexedDB (audio/background data can be tens of MB, beyond localStorage limits); if
  IndexedDB is not available, only the lyrics and style are kept in localStorage. There is only one
  draft (the latest); it is deleted on Discard or when a new project is created.
- Per-row singer colours live in `style.rows`, so they are saved in the project and used by the
  preview, ASS and styled SRT. A `.kas` file has no per-singer concept, so KAS export keeps only the
  position/alignment of the two rows.
- `.kas` is Sayatoo's UTF-16LE JSON (BOM `FF FE`) with times in milliseconds and 32-bit ARGB colours.
  Imported files keep `modules`, `project_setting` and any unknown style keys; export overwrites only
  the keys the app can edit. Sayatoo has no GUID for the Roll effect, so Roll is written as a
  cross-fade, and the second colour stops of the stroke are kept as they are.
- The project library and the draft use two separate IndexedDB databases; there is only one draft (the
  latest), deleted when a project is saved, on Discard, or when a new project is created. The chosen
  yt-dlp path is stored in `%APPDATA%/Karaoke Studio/ytdlp.json`; the `UVR_CLI.exe` path is stored in
  `stems.json` in the same folder.
- YouTube search uses `yt-dlp "ytsearch…" --dump-json`; downloads use `-x --audio-format …` for audio
  and `bv*+ba --merge-output-format` for video, with uniquely named temporary files so the result can
  be found again after yt-dlp merges or converts it.
- **UVR 6** separation: the app runs `UVR_CLI.exe list-models` to read the models, then
  `UVR_CLI.exe separate --method <method> --model <name> --defaults --format MP3 --set mp3_bit_set=320k --output <temp folder> <file>`,
  copies the resulting MP3 files to Downloads and removes the temp folder. Classic MDX-Net models
  still run inside the Electron process with `onnxruntime-node`.

### License

This project is released under the **GNU General Public License v3.0 (GPL-3.0)**. See the
[LICENSE](LICENSE) file for the full license text.
