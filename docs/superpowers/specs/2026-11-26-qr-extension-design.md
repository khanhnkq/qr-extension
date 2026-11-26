# Thiết Kế Hệ Thống: QR Studio — Chrome Extension (Manifest V3)

> **Ngày:** 2026-11-26  
> **Trạng thái:** Đã chốt thiết kế (kèm tiêu chuẩn Anti-AI-Slop)  
> **Nền tảng mục tiêu:** Google Chrome / Chromium (Manifest V3), phát hành trên Chrome Web Store

---

## 1. Mục Tiêu & Lý Do

Xây dựng một Chrome Extension chuyên dụng cho mã QR đáp ứng đồng thời hai tiêu chí: **tiện lợi tức thì** (thao tác 1-click qua Popup và Menu chuột phải) và **đầy đủ công cụ** (tạo QR, tạo QR có logo/tùy biến, quét từ trang web/vùng màn hình/file/clipboard, tự nhận diện QR trên trang, mẫu chuyên dụng, lịch sử và tạo hàng loạt). Toàn bộ quá trình tạo và giải mã chạy **100% cục bộ (offline)** trên trình duyệt để đảm bảo tốc độ, bảo mật dữ liệu và dễ qua vòng kiểm duyệt Chrome Web Store.

### Mục tiêu cụ thể (Goals)
- **Mở Popup là dùng ngay:** Tự động sinh QR cho URL tab hiện tại và tự động quét DOM của trang đang mở để liệt kê toàn bộ mã QR tìm thấy trên trang.
- **Menu chuột phải đa ngữ cảnh:** Giải mã QR từ ảnh trên trang; tạo QR nhanh từ liên kết, đoạn văn bản bôi đen hoặc trang hiện tại; kích hoạt kéo-chọn vùng màn hình để quét QR bất kỳ đâu.
- **Giải mã QR đa nguồn:** Từ DOM trang web (`<img>`, `<canvas>`, `<svg>`), quét vùng màn hình (Screen Region Snip), file ảnh (upload/kéo-thả PNG/JPG/WebP/SVG), và dán ảnh trực tiếp từ clipboard (`Ctrl/Cmd+V`).
- **Tạo & Tùy biến QR có logo:** Đổi màu/gradient, kiểu chấm & góc mắt, chèn logo (upload ảnh, chọn icon preset hoặc lấy favicon của trang hiện tại), tự nâng mức sửa lỗi (ECC) khi có logo, cảnh báo khi độ tương phản quá thấp.
- **Bộ mẫu (Templates) tiện dụng:** URL/Tab hiện tại, Văn bản, Wi-Fi, Danh thiếp vCard 3.0, Email/SMS, và VietQR (chuẩn EMVCo Napas 247 sinh cục bộ).
- **Xuất & Quản lý:** Copy ảnh PNG trực tiếp vào clipboard, tải PNG (256/512/1024/2048px) hoặc SVG vector, lưu lịch sử & ghim mã hay dùng cục bộ.
- **Tab mở rộng (`studio.html`):** Không gian rộng để thiết kế QR chi tiết và **tạo hàng loạt (Batch QR)** từ danh sách/CSV, xuất file ZIP.
- **Tự nhận diện trên trang + Quét vùng màn hình (Region Snip):** Khi người dùng bấm mở Popup, extension quét nhanh các ảnh/canvas/SVG có QR trên trang hiện tại; đồng thời cung cấp **Region Snip** làm công cụ chủ lực cho phép kéo chuột chọn bất kỳ vùng nào trên màn hình (kể cả trong video, PDF, `<canvas>`, `<svg>`, ảnh nền CSS) mà không cần chạy ngầm hay xin quyền `<all_urls>`.

### Ngoài phạm vi v1 (Non-Goals)
- Không chạy script ngầm tự động quét mọi trang web khi tải trang (`<all_urls>` / badge tự đếm liên tục).
- Không có backend, tài khoản người dùng, QR động (dynamic redirect URL) hay thống kê lượt quét từ xa.
- Không quét trực tiếp từ webcam/camera trong v1 (tránh xin quyền camera gây nhạy cảm khi xét duyệt Store).
- Không tập trung vào barcode 1D (EAN/UPC/Code128); chỉ xử lý QR Code.

### Nguyên tắc cấm (Anti-Goals)
- Không khai báo `<all_urls>` trong `host_permissions` hay `optional_host_permissions`; không chạy quét ngầm nền.
- Không gửi URL, nội dung trang hay hình ảnh QR của người dùng tới bất kỳ API bên ngoài nào.
- Không để các tác vụ nặng (như Batch QR) làm phình hoặc làm chậm Popup.

---

## 2. Phương Án Đã Chọn & Đánh Đổi

Đã cân nhắc 3 phương án kiến trúc:
1. **Phương án A — Popup + Chuột phải + Quét trang theo yêu cầu & Region Snip (`activeTab`) — *Đã chọn*:**  
   Khi mở Popup hoặc bấm chuột phải/phím tắt, extension chỉ dùng quyền `activeTab` + `scripting` để quét DOM trang hiện tại hoặc mở công cụ kéo-chọn vùng màn hình (Region Snip) xử lý mọi QR kể cả trong video, PDF, `<canvas>`, `<svg>`, ảnh nền CSS. Hoàn toàn không quét ngầm và không xin quyền `<all_urls>`.  
   *Lý do chọn:* Không hiện cảnh báo quyền nhạy cảm khi cài đặt, tối ưu khả năng duyệt nhanh trên Chrome Web Store, tiết kiệm tài nguyên nhưng vẫn đáp ứng trọn vẹn mọi công cụ.
2. **Phương án B — Content Script chạy ngầm trên mọi trang (`<all_urls>` bắt buộc) + Nút nổi trên ảnh:**  
   Bị loại ở mặc định vì yêu cầu quyền đọc mọi trang web ngay lúc cài đặt, tăng rủi ro bị Chrome Web Store kiểm tra khắt khe và tốn RAM/CPU.
3. **Phương án C — Popup & Chuột phải tối giản (không tự quét DOM trang):**  
   Bị loại vì thiếu khả năng tự nhận diện QR trên trang và khó quét QR trong canvas/SVG/video.

---

## 3. Ràng Buộc Kỹ Thuật & Quyền Hệ Thống (Manifest V3)

- **Phiên bản trình duyệt tối thiểu:** Chrome 116+ (`minimum_chrome_version: "116"` để đảm bảo hỗ trợ `OffscreenCanvas`, `chrome.storage.session`, `ClipboardItem` PNG).
- **Quyền bắt buộc (`permissions`):**
  - `activeTab`: truy cập URL/tiêu đề tab hiện tại, chụp màn hình `captureVisibleTab`, tiêm script quét DOM/hiển thị overlay khi người dùng bấm icon mở Popup, chọn Menu chuột phải hoặc nhấn phím tắt.
  - `contextMenus`: tạo các mục chuột phải cho ảnh, liên kết, chữ bôi đen và trang.
  - `scripting`: tiêm script quét QR và giao diện Shadow DOM (toast/snip overlay) theo nhu cầu.
  - `offscreen` *(quyết định kỹ thuật bổ sung)*: chạy Offscreen Document (`offscreen.html`) để Service Worker có quyền dùng `BarcodeDetector`, `DOMParser` / `Image` (giải mã `.svg`, Region Snip và ảnh từ menu chuột phải bằng đầy đủ Hybrid Decoder mà không làm phình bộ nhớ khi nhàn rỗi; không gây cảnh báo quyền khi cài từ Chrome Store).
  - `storage`: lưu lịch sử, mục đã ghim và cài đặt cục bộ (`chrome.storage.local` + `chrome.storage.session`).
  - `clipboardWrite`: hỗ trợ copy ảnh/nội dung từ context menu hoặc trang extension.
- **Không dùng quyền `<all_urls>`, `"tabs"` hay `"downloads"`:** Không chạy ngầm trên các trang web, tránh hiện cảnh báo lịch sử duyệt web hoặc quản lý tải xuống không cần thiết; tải file PNG/SVG/ZIP dùng Blob URL `<a download>` trực tiếp từ extension page.
- **Tuân thủ CSP MV3:** Không dùng `eval()`, `new Function()`, inline `<script>` hay inline event handler; mọi giao diện tiêm vào trang web phải bọc trong **Shadow DOM** để không xung đột CSS với website; không giữ state trong biến toàn cục của service worker (dùng `chrome.storage.session` / `local`).

---

## 4. Kiến Trúc Tổng Thể & Công Nghệ

### Tech Stack
- **Ngôn ngữ & Build:** TypeScript 5 + Vite (cấu hình multi-entry cho `popup`, `studio`, `service-worker`, và `content` scripts — không phụ thuộc plugin beta dễ vỡ với MV3).
- **UI Framework:** Preact + Tailwind CSS v4 (gọn nhẹ, popup khởi động nhanh < 100ms).
- **Xử lý QR 100% cục bộ:**
  - **Tạo & Tùy biến QR:** `qr-code-styling` (hỗ trợ kiểu chấm, kiểu góc mắt, gradient, chèn logo ở giữa, xuất Canvas/PNG/SVG).
  - **Giải mã QR (Hybrid Decoder):** Ưu tiên `BarcodeDetector` native của Chromium (`formats: ['qr_code']`) khi khả dụng để tốc độ nhanh và nhận diện tốt mã nghiêng/mờ; tự động fallback sang `jsQR` (thử thêm pass đảo màu nếu QR nền tối chữ sáng, và pass scale lại kích thước nếu ảnh quá lớn/nhỏ).
  - **VietQR:** Module thuần TypeScript tạo chuỗi chuẩn EMVCo + checksum CRC16-CCITT (không gọi API ngoài).
  - **Batch ZIP:** `jszip` (chỉ import trong `studio.html` để giữ bundle popup gọn nhẹ).
  - **Kiểm thử:** Vitest + Testing Library (unit test cho decoder pipeline, VietQR/Wi-Fi/vCard formatters, contrast checker, history store, batch CSV parser).

### Sơ Đồ Các Thành Phần & Luồng Dữ Liệu

```text
┌────────────────────────────────────────────────────────────────────┐
│                       Service Worker (MV3)                         │
│  - Đăng ký & xử lý contextMenus (image / link / selection / page)  │
│  - Điều phối captureVisibleTab cho Region Snip & PDF Snip fallback │
│  - Cầu nối tin nhắn tới Offscreen Document để giải mã Hybrid/SVG   │
│  - Xử lý phím tắt (commands) kích hoạt Popup / Region Snip         │
└──────────┬──────────────────────┬───────────────────────┬──────────┘
           │                      │                       │
  ┌────────▼────────┐    ┌────────▼─────────┐    ┌────────▼─────────┐
  │   Popup UI      │    │ On-Demand Content│    │ Offscreen Doc    │
  │  (popup.html)   │    │ Scripts (Shadow) │    │ (offscreen.html) │
  │  - Tạo & Logo   │    │ - Quét DOM (rAF) │    │ - BarcodeDetector│
  │  - Quét & File  │    │ - Region Snip    │    │ - jsQR + SVG     │
  │  - Lịch sử      │    │ - Toast/Modal KQ │    │   rasterize      │
  └────────┬────────┘    └──────────────────┘    └──────────────────┘
           │ mở tab riêng khi cần
  ┌────────▼────────────────────────────────┐
  │  Studio / Snip Fallback                 │
  │  - studio.html: Thiết kế lớn & Batch ZIP│
  │  - snip.html: Kéo vùng trên ảnh chụp tab│
  │    (dùng cho PDF viewer bị chặn script) │
  └─────────────────────────────────────────┘
```

---

## 5. Chi Tiết Chức Năng & Giao Diện

### 5.1. Popup (`popup.html`, rộng ~380px)
- **Thanh tiêu đề:** Logo + tên extension, nút chuyển sang tab `Studio / Hàng loạt`, nút `Cài đặt` (mở panel cài đặt gọn trong popup).
- **Tab 1 — Tạo QR (Mặc định khi mở):**
  - Tự động lấy URL tab hiện tại để sinh QR ngay lập tức (nếu là trang nội bộ `chrome://` thì để trống hoặc giữ draft gần nhất).
  - **Bộ chọn mẫu (Templates):**
    - `URL`: nhập link (mặc định URL tab hiện tại).
    - `Văn bản`: textarea tự do.
    - `Wi-Fi`: Tên mạng (SSID), Mật khẩu, Bảo mật (`WPA/WPA2`, `WEP`, `Không mật khẩu`), `Mạng ẩn` → xuất chuẩn `WIFI:T:...;S:...;P:...;H:...;;`.
    - `vCard`: Họ tên, SĐT, Email, Công ty, Chức danh, Website → xuất chuẩn `BEGIN:VCARD` v3.0.
    - `Email / SMS`: Người nhận, tiêu đề/nội dung.
    - `VietQR`: Chọn ngân hàng (danh sách BIN ngân hàng Việt Nam cục bộ), Số tài khoản, Số tiền (tùy chọn), Nội dung chuyển khoản → xuất chuỗi EMVCo QR hợp lệ.
  - **Hành động nhanh:** `Copy ảnh`, `Tải PNG` (chọn 256 / 512 / 1024 / 2048px), `Tải SVG`, `Lưu vào lịch sử`.
  - **Khu vực Tùy biến & Logo (thu gọn/mở rộng):**
    - Màu mã QR (đơn sắc hoặc gradient 2 màu), màu nền (hoặc nền trong suốt cho SVG/PNG).
    - Kiểu chấm (`square`, `dots`, `rounded`, `extra-rounded`, `classy`, `classy-rounded`) và kiểu khung/chấm góc mắt.
    - **Logo ở giữa:** Upload file ảnh, chọn icon preset có sẵn (Link, Wi-Fi, Card, Bank...), hoặc bấm `Dùng favicon trang` (`tab.favIconUrl`); chỉnh kích thước logo (`15%–30%`), khoảng đệm (margin). Khi bật logo, tự động đặt Error Correction Level lên `H` để đảm bảo quét được.
    - **Kiểm tra độ tương phản:** Tính tỷ lệ tương phản giữa màu mã và màu nền; hiện cảnh báo nhẹ nếu độ tương phản `< 3:1` hoặc logo vượt mức khuyến nghị.
- **Tab 2 — Quét QR:**
  - **Phần A — QR phát hiện trên trang hiện tại:** Khi mở Popup trên trang `http://` hoặc `https://` bình thường, tự động tiêm DOM scanner vào tab hiện tại. Hiển thị danh sách thẻ kết quả (ảnh thumbnail nhỏ, nguồn `<img>`/`<canvas>`/`<svg>`, nội dung giải mã, nút `Mở link` nếu là `http:`/`https:`, `Copy`, `Tạo lại QR`).
    - Với trang **PDF viewer** (chặn tiêm script nhưng cho phép `captureVisibleTab`): hiển thị gợi ý dùng **Quét vùng màn hình (Region Snip)**.
    - Với trang hệ thống bị Chrome khóa hoàn toàn cả `scripting` lẫn `captureVisibleTab` (`chrome://`, Chrome Web Store): vô hiệu hóa nút Quét trang/Region Snip và thông báo rõ để người dùng dùng **Upload/Dán ảnh từ File & Clipboard**.
  - **Phần B — Quét vùng màn hình (Region Snip):** Nút `Chọn vùng trên màn hình`. Khi bấm: kiểm tra khả năng tiêm script của tab hiện tại:
    - Tab web thường: lưu trạng thái chờ vào `chrome.storage.session`, tiêm overlay snip vào tab đang mở và đóng popup để người dùng kéo chọn vùng tự do trên trang.
    - Tab chặn script nhưng chụp được màn hình *(quyết định kỹ thuật cho PDF viewer)*: chụp `captureVisibleTab` ngay lúc user bấm, mở tab `snip.html` hiển thị ảnh chụp toàn tab để kéo-chọn vùng và giải mã bình thường.
  - **Phần C — Từ File & Clipboard:** Vùng kéo-thả / nút chọn file ảnh (PNG, JPG, WebP, SVG) + hỗ trợ nhấn `Ctrl/Cmd+V` bất kỳ lúc nào trong tab Quét để dán ảnh từ clipboard. Hỗ trợ phát hiện và liệt kê nhiều mã QR nếu ảnh có nhiều hơn 1 mã.
- **Tab 3 — Lịch sử:**
  - Lưu cục bộ trong `chrome.storage.local` tối đa 100 mục gần nhất (các mục đã **Ghim** không bị đẩy ra khi đầy giới hạn).
  - Thanh tìm kiếm + bộ lọc (`Tất cả`, `Đã ghim`, `Đã tạo`, `Đã quét`).
  - Mỗi mục cho phép: `Ghim/Bỏ ghim`, `Copy nội dung`, `Mở link` (an toàn), `Nạp lại vào Tạo QR` (khôi phục cấu hình template & style nếu có), `Xóa`.
- **Panel Cài đặt (trong Popup):**
  - Ngôn ngữ giao diện (`Tự động theo trình duyệt`, `Tiếng Việt`, `English` — dùng Chrome `_locales` + bộ từ điển UI).
  - Kích thước/định dạng tải mặc định (PNG 256/512/1024/2048px hoặc SVG).
  - Mức sửa lỗi mặc định khi không có logo (`L`/`M`/`Q`/`H`).

### 5.2. Menu Chuột Phải (`contextMenus`)
Tạo một nhóm menu cha **"QR Studio"** (hoặc mục top-level gọn gàng tùy ngữ cảnh):
- Khi chuột phải vào **Ảnh (`image`)**: `"Giải mã QR từ ảnh này"` → gửi `info.srcUrl` / dữ liệu ảnh sang **Offscreen Document** (`offscreen.html`) để giải mã bằng Hybrid Decoder (`BarcodeDetector` + `jsQR` + rasterize SVG nếu cần); hiện **Toast kết quả nổi** ngay trên trang (nội dung, nút Copy, nút Mở link nếu là URL `http/https`) và lưu vào Lịch sử. Nếu ảnh bị chặn CORS hoặc không chứa QR, hiện toast thông báo rõ kèm gợi ý dùng "Quét vùng màn hình".
- Khi chuột phải vào **Liên kết (`link`)**: `"Tạo QR cho liên kết này"` → hiện **Modal QR nổi** ngay góc trang web với ảnh QR, nút `Copy ảnh`, `Tải PNG`, `Mở trong Studio`.
- Khi chuột phải vào **Văn bản bôi đen (`selection`)**: `"Tạo QR cho văn bản đã chọn"` → hiện Modal QR nổi tương tự.
- Khi chuột phải vào **Trang (`page`)**:
  - `"Tạo QR cho trang này"` → hiện Modal QR nổi.
  - `"Quét QR theo vùng màn hình"` → kích hoạt Region Snip overlay ngay lập tức.

*Lưu ý an toàn URL:* Khi giải mã được URL, chỉ cho phép nút `Mở link` mở các giao thức an toàn (`http:`, `https:`); tuyệt đối không tự động mở hay cho click trực tiếp `javascript:`, `data:`, `file:` (chỉ hiển thị dạng text để người dùng xem/copy).

### 5.3. Xử Lý Tiêm Script Trang Web (`content/`)
- **DOM Scanner (chạy theo batch `requestAnimationFrame`):**
  - Quét `<img>` (kiểm tra `complete && naturalWidth >= 24`), `<canvas>`, và `<svg>` (kích thước hiển thị >= 24×24px, ưu tiên các phần tử gần hình vuông trước). Giới hạn tối đa số phần tử quét mỗi lượt (ví dụ 80 phần tử ứng viên đầu tiên) để tránh treo trên trang chứa hàng nghìn icon.
  - Với ảnh `<img>` bị CORS taint khi vẽ lên canvas trong content script: không quét ngầm hay fetch hàng loạt; chỉ gửi tối đa danh sách ứng viên QR rõ ràng đang hiển thị để Popup/Offscreen thử decode hoặc cắt từ vùng hiển thị hiện tại nếu nằm trong viewport, trường hợp ảnh bị khóa CORS vẫn nhắc người dùng dùng **Quét vùng màn hình (Region Snip)**.
- **Region Snip Overlay (Shadow DOM) & PDF Fallback (`snip.html`):**
  - Trên trang web tiêm được script: lớp phủ tối mờ toàn màn hình, vẽ khung chọn sáng khi kéo chuột, hiển thị kích thước vùng chọn (`W × H`), nhấn `Esc` hoặc chuột phải để hủy. Khi thả chuột (`mouseup`): ẩn overlay trước 1 frame (`requestAnimationFrame`), gửi tọa độ `{ x, y, width, height, devicePixelRatio }` về Service Worker → gọi `chrome.tabs.captureVisibleTab` → gửi ảnh chụp + vùng cắt sang **Offscreen Document** để cắt và giải mã bằng Hybrid Decoder → tiêm Toast kết quả lên trang và lưu Lịch sử.
  - Trên tab PDF viewer (Chrome chặn `scripting` nhưng `captureVisibleTab` thành công): mở `snip.html` chứa ảnh chụp tab vừa lấy, cho phép kéo chọn vùng tương tự và hiển thị kết quả + nút Copy/Mở link ngay trên `snip.html`.
  - Lưu ý khóa trạng thái: mọi thao tác `captureVisibleTab` và `offscreen.createDocument` (chỉ được tồn tại tối đa 1 offscreen document cùng lúc) phải có lock trạng thái qua `chrome.storage.session` hoặc hàng đợi tuần tự để tránh lỗi gọi trùng khi bấm nhanh.
- **Toast / Quick QR Modal (Shadow DOM):**
  - Mọi thông báo kết quả từ chuột phải hoặc snip đều hiển thị trực quan trên trang (tự đóng sau khi copy hoặc người dùng bấm đóng), không thao tác ngầm im lặng.

### 5.4. Trang Mở Rộng Studio & Tạo Hàng Loạt (`studio.html`)
- **Chế độ Studio đơn lẻ:** Giao diện 2 cột rộng rãi (trái: form template + tùy biến màu/logo chi tiết; phải: preview QR cỡ lớn + kiểm tra độ tương phản + xuất nhiều kích thước).
- **Chế độ Tạo Hàng Loạt (Batch QR):**
  - Nhập dữ liệu theo 2 cách: dán danh sách (mỗi dòng 1 nội dung hoặc `tên_file,nội_dung`) hoặc tải lên file `.csv` / `.txt`.
  - Giới hạn an toàn khuyến nghị mỗi batch (ví dụ cảnh báo nếu > 200 mã, vẫn xử lý bất đồng bộ theo batch nhỏ để không đơ tab).
  - Áp dụng chung cấu hình màu sắc, kiểu chấm, logo cho toàn bộ danh sách.
  - Xem trước dạng lưới, chọn định dạng xuất (`PNG` hoặc `SVG`), tải về một file `.zip` duy nhất qua `jszip`.

### 5.5. Phím Tắt (`commands` trong `manifest.json`)
- `_execute_action`: Mở Popup nhanh (gợi ý mặc định `Alt+Q` / `Ctrl+Shift+Q` — kiểm tra không trùng phím tắt hệ thống Chrome).
- `trigger-region-snip`: Kích hoạt ngay Quét vùng màn hình trên tab hiện tại (gợi ý `Alt+Shift+Q`).

### 5.6. Chuẩn Bị Phát Hành Chrome Web Store
- Tạo sẵn `CHROMEWEBSTORE.md` ở thư mục gốc theo mẫu chuẩn:
  - Tên, Mô tả ngắn (≤ 132 ký tự), Mô tả chi tiết tập trung vào lợi ích người dùng (không nhắc chi tiết kỹ thuật như Shadow DOM hay tên thư viện).
  - Giải trình cụ thể từng permission (`activeTab`, `contextMenus`, `scripting`, `offscreen`, `storage`, `clipboardWrite`). Không xin `host_permissions` hay `optional_host_permissions`.
  - Khai báo Data Use: Không thu thập, không truyền ra ngoài, không bán dữ liệu người dùng.
  - Tạo sẵn mẫu `PRIVACY.md` để tác giả có thể host lên GitHub Pages làm Privacy Policy URL khi nộp Store.
  - Bộ icon PNG đúng kích thước `16×16`, `32×32`, `48×48`, `128×128` được tạo bằng script xác thực tồn tại thực tế.

---

## 6. Tiêu Chuẩn Chống AI Slop (UI, Copy & Code)

Mọi giao diện, câu chữ và mã nguồn bắt buộc tuân thủ các quy tắc cụ thể sau để tránh cảm giác "sản phẩm AI làm hàng loạt":

### 6.1. Giao diện (UI / Visual Craft)
- **Bảng màu tiết chế, có chủ đích:** Nền trung tính sạch (Zinc/Slate sáng hoặc tối rõ ràng, đồng nhất nhiệt độ màu — không pha warm gray với cool gray), **tối đa 1 màu nhấn (accent)** (ví dụ `#0F766E` Teal hoặc `#1D4ED8` Cobalt) giữ nguyên xuyên suốt Popup, Studio, Snip Overlay và Toast. **Cấm tuyệt đối** dải gradient tím-xanh kiểu AI mặc định, hiệu ứng glow phát sáng vô nghĩa, nền mesh/aurora trang trí, hay glassmorphism mờ đục chồng chất không cần thiết.
- **Không gian & Mật độ công cụ thực dụng:** Đây là tiện ích thao tác nhanh (tool-first), không phải landing page — không chèn hero banner, không nhét thẻ "tính năng nổi bật" quảng cáo, không dùng card lồng card khi đường kẻ `1px` (`border-b`/`divide-y`) và khoảng trắng gọn đã phân cấp rõ. Giữ thống nhất một hệ bo góc duy nhất (ví dụ `6px` cho input/button, `8px` cho khung xem trước/panel).
- **Typography & Số liệu chuẩn xác:** Dùng sans-serif hệ thống hoặc bộ font cố định gọn gàng (`Inter` hoặc system-ui + `JetBrains Mono` / `ui-monospace` cho URL, payload thô, mã màu hex, kích thước px), dùng `tabular-nums` cho thông số kích thước/tỷ lệ tương phản. Nhãn input luôn đặt **phía trên** ô nhập (không dùng placeholder thay label).
- **Icon & Ký hiệu:** Chọn **duy nhất 1 bộ icon vector** đồng nhất nét (ví dụ `@tabler/icons-react` hoặc `lucide` SVG tree-shakeable cho Preact, đồng bộ `strokeWidth={1.75}`). **Cấm dùng emoji** làm icon trang trí trong tab, nút bấm, tiêu đề hay thông báo.
- **Đầy đủ mọi trạng thái tương tác:** Bắt buộc thiết kế rõ trạng thái Loading (skeleton gọn, không spinner quay vô định), Empty State ngắn gọn chỉ rõ bước tiếp theo, Error State inline gần ô nhập sai (VD: thiếu số tài khoản VietQR, contrast < 3:1), và phản hồi xúc giác nhẹ khi copy/tải xong.

### 6.2. Câu chữ & Store Copy
- **Trực diện, trung thực, không sáo rỗng:** Nhãn nút 1–3 từ, không wrap dòng. Cấm hoàn toàn các cụm marketing sáo rỗng ("Nâng tầm trải nghiệm", "Sức mạnh AI", "Tất cả trong một giải pháp đột phá").
- **Tôn trọng ngữ cảnh sử dụng:** Giải thích lỗi ngắn gọn bằng tiếng Việt/Anh tự nhiên, chỉ đúng nguyên nhân và cách xử lý (VD: *"Trang nội bộ Chrome không hỗ trợ quét trực tiếp — hãy dán ảnh hoặc chọn file."*).

### 6.3. Chất lượng mã nguồn (SOLID, DRY & Giới hạn kích thước file)
- **Nguyên tắc SOLID & Phân tách lớp rõ ràng:**
  - `src/core/` chứa toàn bộ logic nghiệp vụ thuần (encoder, decoder, templates, contrast, batch-parser, url-safety, storage, i18n) — không phụ thuộc trực tiếp vào DOM/UI; giao tiếp qua interface/type rõ ràng (Dependency Inversion & Interface Segregation).
  - `src/components/` chứa các UI component dùng chung giữa `popup/`, `studio/` và `snip/` (TemplateForm, StyleCustomizer, QrPreviewCard) để **tuyệt đối không lặp code** giữa Popup và Studio.
  - `src/background/`, `src/offscreen/`, `src/content/` tách đúng trách nhiệm đơn lẻ (Single Responsibility): điều phối thông điệp, xử lý giải mã nặng, quét/hiển thị trên trang.
- **Giới hạn cứng <= 600 dòng / file:** Mọi file mã nguồn dưới `src/` không được vượt quá **600 dòng** (khuyến khích tách nhỏ ~100–250 dòng/file theo chức năng).
- **Không code lặp (DRY) & Không rác:** Dùng chung helper/component cho các phần giống nhau (xử lý kéo chọn vùng, copy/tải QR, hiển thị cảnh báo tương phản, kiểm tra URL an toàn). Không comment giải thích hiển nhiên hay `// TODO` / placeholder bỏ ngỏ; không mock qua loa trong test.

---

## 7. Những Quyết Định Dành Cho Người Triển Khai (Builder)
- Lựa chọn cụ thể hệ theme Light mặc định (hoặc theo hệ thống `prefers-color-scheme`) trong phạm vi bảng màu trung tính + 1 màu nhấn đã quy định ở mục 6.1.
- Cấu trúc chi tiết tên file, hook/component bên trong `src/` miễn tách bạch rõ ràng các lớp: `core/` (decoder, encoder, templates, contrast, storage), `background/`, `content/`, `offscreen/`, `popup/`, `studio/`, `snip/`.
- Cách đóng gói build ZIP cuối cùng cho Chrome Web Store (loại bỏ `.git`, `node_modules`, `docs`, `CHROMEWEBSTORE.md` khỏi gói `.zip` nộp Store).
