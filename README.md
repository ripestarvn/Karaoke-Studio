# Karaoke Studio

Phần mềm làm phụ đề karaoke chạy trên PC (Electron + React + Canvas), mô phỏng quy trình của
Sayatoo SubtitleMaker 2: nạp nhạc, nạp ảnh/video nền, nhập lời, canh thời gian bằng tap sync,
xem trước hiệu ứng chạy chữ theo từng âm tiết, rồi xuất video hoặc SRT/LRC/TTML.

Toàn bộ xử lý diễn ra cục bộ trên máy — không upload file lên server nào.

## Chức năng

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
- Shift ±0.1s toàn bộ, xoá timing âm tiết, xoá dòng.

**Hiển thị (khớp thông số kiểu Sayatoo)**
- Preset khung hình 1920×1080, 1280×720, 4K, vuông, dọc.
- Font, cỡ chữ, độ đậm, màu chữ, **màu chạy karaoke**, viền (stroke), bóng đổ (shadow).
- Vị trí X/Y, canh trái/giữa/phải, khoảng cách 2 hàng, hiện dòng kế tiếp (thu nhỏ + mờ).
- **Màu riêng cho từng ca sĩ**: mỗi hàng lyric có tên ca sĩ và bộ màu chữ / màu chạy riêng (hàng
  nào không đặt thì dùng màu chung); màu này đi theo cả bản xem trước, video và file ASS/SRT.
- Hiệu ứng: sweep (chạy mượt), per word (nhảy từng chữ), fade in/out, làm tối nền.

**Xuất**
- **Video**: trên bản desktop, từng khung hình được vẽ rồi đẩy thẳng vào **ffmpeg** (H.264 + AAC,
  MP4) — không ghi màn hình, không rơi khung, chạy được cả khi cửa sổ ở nền. Bản web (dev) vẫn
  dùng MediaRecorder thời gian thực và ra WebM/MP4 tuỳ codec.
- **SRT**, **SRT (styled)** (`<font color face>` + `<b>`), **LRC**, **KRC** (karaoke Kugou, từng âm
  tiết), **ASS** (Aegisub, có `\k` từng âm tiết, `\pos`/`\an` theo 2 hàng và style riêng từng ca
  sĩ), **TTML** (có `<span>` cho từng âm tiết khi đã canh word).
- **KAS** (project Sayatoo KaraTitleMaker2, UTF-16LE): xuất đúng `rows`/`element` theo mili-giây và
  giữ nguyên 5 GUID module (Fill, Signals, Mask, Zoom, CrossFade) nên file mở lại được trong Sayatoo.
- **PNG** khung hình hiện tại.
- **Project .karaoke.json**.

## Chạy bản web (dev)

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # build tĩnh vào dist/
```

## Chạy như ứng dụng desktop (PC)

```bash
npm install
npm install --save-dev electron     # chỉ cần một lần
npm run build
npm run electron                    # mở cửa sổ app
```

Chế độ dev có hot reload:

```bash
npm install --save-dev electron concurrently wait-on cross-env
npm run electron:dev
```

Đóng gói thành file cài (.exe/.dmg/.AppImage) bằng `electron-builder` (tuỳ chọn):

```bash
npm install --save-dev electron-builder
npx electron-builder --dir     # bản chạy thử
npx electron-builder           # bộ cài
```

## Quy trình làm một bài (5 bước)

1. **File → Import audio** chọn file nhạc, hoặc **Browse YouTube** để tải bài hát về máy rồi bấm
   **Use as audio**.
2. **File → Import lyrics** (SRT/LRC/KRC/TTML/KAS/**MID|KAR**) hoặc **Paste** dán lời; nếu chỉ có chữ
   trơn thì bật “Spread across the audio”. Với .mid/.kar: chọn kênh melody trong hộp thoại, rồi canh
   giờ lời theo các nốt đã vẽ trên dải sóng.
3. Bấm ▶ nghe và bật **Line tap**, bấm `Enter` đúng lúc mỗi dòng bắt đầu. Nếu bài có 2 ca sĩ /
   hai bè chồng nhau, dùng **Edit → Split overlapping lines into 2 rows** sau khi canh xong.
4. Chọn từng dòng → **Syllables** → bật **Word tap** → bấm `Enter` theo từng chữ để chạy màu
   karaoke thật khớp; tinh chỉnh màu/viền/bóng ở panel bên phải.
5. **File → Render video** (hoặc Export SRT/LRC/TTML). Giữ cửa sổ ở foreground trong lúc render
   vì video được ghi theo thời gian thực.

Không cần bấm lưu giữa chừng: bản nháp được tự lưu liên tục. Nếu app treo hoặc bị đóng nhầm,
mở lại là thấy hộp thoại khôi phục; chọn **Discard draft** thì bản nháp bị xoá hẳn.

## Phím tắt

| Phím | Tác dụng |
| --- | --- |
| `Space` | Phát / tạm dừng |
| `Enter` | Đóng dấu tap (Line tap / Word tap) |
| `←` / `→` | Tua 1 giây (`Shift` = 5 giây) |
| `Del` | Xoá dòng đang chọn |
| `Ctrl` + `S` | Lưu project |
| Cuộn chuột trên timeline | Zoom (giữ `Shift` để zoom quanh con trỏ) |

## Cấu trúc mã nguồn

```
src/
  App.tsx                 điều phối toàn bộ ứng dụng
  types.ts                kiểu dữ liệu + style mặc định
  components/Welcome.tsx  màn hình chào: thao tác nhanh + dự án đã lưu / chưa lưu
  components/YouTubeDialog.tsx  duyệt YouTube, xem trước, tải audio/video
  lib/audioEngine.ts      phát nhạc, đo waveform, xuất audio track cho recorder
  lib/library.ts          thư viện dự án trên máy (IndexedDB: bản đã lưu + media nhúng)
  lib/ytdlp.ts            kiểu dữ liệu + cầu nối tới yt-dlp trong Electron
  lib/renderer.ts         render khung hình karaoke lên canvas
  lib/parsers.ts          đọc SRT / LRC / KRC / TTML / TXT
  lib/midi.ts             đọc .mid/.kar: kênh + nốt melody, lời KAR tự xuống dòng, sửa mã hoá
  lib/dls.ts              đọc soundfont gm.dls của Windows (instrument, sample, loop)
  lib/midiAudio.ts        render MIDI ra WAV bằng soundfont Windows (synth offline + ghi WAV)
  lib/exporters.ts        ghi SRT / LRC / KRC / TTML
  lib/kas.ts              đọc / ghi .kas (Sayatoo): UTF-16LE, style, 5 GUID module
  lib/autosave.ts         lưu nháp tự động + khôi phục (IndexedDB, fallback localStorage)
  lib/videoExport.ts      ghi video thời gian thực (MediaRecorder) + xuất PNG
  lib/ffmpegExport.ts     render offline: vẽ từng khung, đẩy raw RGBA sang ffmpeg (desktop)
  lib/autosave.ts         lưu nháp tự động + khôi phục (IndexedDB, fallback localStorage)
  components/             MenuBar, Preview, LyricList, Inspector, Timeline, Transport
electron/main.cjs         vỏ Electron, IPC render, ffmpeg, gm.dls, tìm/tải YouTube bằng yt-dlp
electron/preload.cjs      cầu contextBridge cho render, soundfont và yt-dlp
```

## Bản Android (điện thoại)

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

## Đóng gói thành file .exe cho Windows

```bash
npm install
npm run dist:win
```

Kết quả: `release/Karaoke-Studio-1.0.0.exe` — một file chạy trực tiếp (portable, không cần cài
đặt). Bản chưa ký số nên lần đầu Windows SmartScreen có thể hiện “More info → Run anyway”.
Thư mục `release/win-unpacked/` chứa bản đã giải nén nếu muốn chạy nhanh hơn hoặc copy đi nơi khác.

## Ghi chú kỹ thuật

- Bản desktop render bằng **ffmpeg** (`ffmpeg-static`, binary ~80 MB đi kèm, giải nén ra
  `app.asar.unpacked`): mỗi khung được vẽ ở đúng thời điểm rồi gửi dưới dạng raw RGBA, ffmpeg mã
  hoá H.264 `-preset veryfast -crf 18` và ghép audio AAC. Không phụ thuộc tốc độ ghi màn hình,
  1080p30 đo được ~9 ms/khung ở phía renderer. Bản chạy trên trình duyệt (không có Electron) vẫn
  dùng MediaRecorder thời gian thực.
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
  `%APPDATA%/Karaoke Studio/ytdlp.json`.
- Tìm kiếm YouTube dùng `yt-dlp "ytsearch…" --dump-json`; tải xuống dùng `-x --audio-format …` cho audio
  và `bv*+ba --merge-output-format` cho video, file tạm được đặt tên riêng để tìm lại chính xác sau khi
  yt-dlp ghép/đổi định dạng.
