# DocFormat Checker — Extension & Apps Script Kiểm Tra Định Dạng Báo Cáo Đồ Án

Công cụ mở rộng trình duyệt (Manifest V3) chạy trên **Google Chrome, Microsoft Edge, Brave, Opera, Vivaldi** (và các trình duyệt nhân Chromium) kèm **Google Apps Script (`Code.gs`)** để kiểm tra, hiển thị cây cấu trúc, xem/tùy chỉnh quy chuẩn và tự động sửa lỗi định dạng cho **Google Docs** và tệp **`.docx`**.

---

## Tính năng chính

1. **Quét toàn tài liệu hoặc Quét khối theo nội dung chỉ định**:
   - **Toàn tài liệu**: Tự động đọc Google Docs đang mở (qua phiên đăng nhập trình duyệt, không cần cấu hình API) hoặc đọc qua Google Docs API.
   - **Quét khối chỉ định**: Lấy vùng đang bôi đen trong Google Docs, dán từ Clipboard, hoặc chọn từng Chương/Mục trong tab **Cấu trúc** để kiểm tra riêng khối đó (vẫn giữ ngữ cảnh Chương/Hình/Bảng của toàn tài liệu).
   - **Nạp tệp `.docx`**: Kiểm tra và xuất bản `.docx` đã sửa hoàn toàn offline.
2. **Phát hiện đầy đủ 7 lỗi trọng tâm & toàn bộ 5 bảng quy chuẩn (`checkdocreport.md`)**:
   - **1. Thiếu format loại văn bản**: Tiêu đề / đoạn văn chưa gán đúng Heading/Normal style.
   - **2. Lỗi gạch dài AI (`—`)**: Tự động phát hiện và thay bằng dấu trừ `-`.
   - **3. Lỗi ảnh bị format thành Tiêu đề**: Phát hiện ảnh nằm trong đoạn mang style Heading/Title và trả về `NORMAL_TEXT`.
   - **4. Lỗi đếm số & vị trí Figure / Table**: Kiểm tra số liên tục theo chương (`Figure 1.1.`, `Figure 2.1.`, `Table 1.1.`) và vị trí trên/dưới hình/bảng.
   - **5. Lỗi sai cấp độ Tiêu đề**: Ví dụ `1.1.` bị gán nhầm `Heading 1` thay vì `Heading 2`, hoặc nhảy cấp.
   - **6. Sai Font chữ**: `Times New Roman`, `Cambria Math` (Equation), `Consolas` (Inline Code / Code Block).
   - **7. Sai cỡ chữ (Size pt)** & kiểu chữ, căn lề, giãn dòng (Line Spacing, Before/After), thụt lề (Indent), khổ giấy A4 (`21 × 29.7 cm`, lề `3 - 2 - 2 - 2 cm`), căn chỉnh thủ công, trích dẫn IEEE `[1]`.
3. **Sửa từng lỗi hoặc Sửa tất cả (Fix 1 / Fix All)**:
   - Ghi trực tiếp vào Google Docs thông qua **Google Apps Script Web App Bridge** (`apps-script/Code.gs`) hoặc **Google Docs REST API (OAuth2)**.
   - Hoặc tải về tệp **`.docx` đã sửa** + xuất báo cáo chi tiết **`.md`**.
4. **Giao diện đầy đủ**:
   - Side Panel (Chrome / Edge Sidebar) gồm 4 tab: **Lỗi & Sửa**, **Cấu trúc**, **Quy chuẩn**, **Kết nối**.
   - Trang xem & tùy chỉnh toàn bộ 47 thành phần / 25 giãn dòng / Bố cục A4 (`src/ui/rules-viewer.html`).

---

## Hướng dẫn cài đặt Extension

### Trên Google Chrome
1. Mở `chrome://extensions`
2. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục:
   `c:\Tools\doc-format-tool\extension`
4. Ghim icon **DocFormat Checker** trên thanh công cụ và bấm để mở Side Panel bên cạnh Google Docs.

### Trên Microsoft Edge
1. Mở `edge://extensions`
2. Bật **Developer mode** ở cột bên trái.
3. Bấm **Load unpacked** và chọn thư mục `c:\Tools\doc-format-tool\extension`.
4. Bấm icon **DocFormat Checker** để mở ở Edge Sidebar.

### Trên Brave / Opera / Vivaldi / Cốc Cốc
- Mở `<browser>://extensions` → bật **Developer mode** → **Load unpacked** → chọn thư mục `c:\Tools\doc-format-tool\extension`.

---

## Cấu hình sửa trực tiếp trên Google Docs (Tuỳ chọn)

> **Lưu ý:** Chức năng **Đọc & Quét lỗi** trên Google Docs chạy **ngay lập tức không cần cài đặt**. Bạn chỉ cần cấu hình thêm 1 trong 2 cách dưới đây khi muốn bấm nút **Sửa lỗi / Sửa tất cả** ghi thẳng vào file Google Docs đang mở:

### Cách 1: Google Apps Script Bridge (Khuyên dùng — không cần Google Cloud)
1. Mở tài liệu Google Docs → menu **Tiện ích mở rộng (Extensions) → Apps Script**.
2. Xóa mã mặc định và dán nội dung tệp `apps-script/Code.gs` (hoặc bấm nút **Copy Code.gs** trong tab **Kết nối** của Extension).
3. Lưu lại (`Ctrl+S`). Reload trang Google Docs để có menu **DocFormat Checker** trực tiếp trong Docs.
4. Để điều khiển từ Extension: trong Apps Script bấm **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone (hoặc Anyone with Google account)
5. Copy URL `/exec` và dán vào ô **Web App URL** ở tab **Kết nối** trong Extension.

### Cách 2: Google Docs REST API (OAuth2 — dùng chung Chrome & Edge)
1. Tạo OAuth 2.0 Client ID (loại *Web application*) trên Google Cloud Console và bật **Google Docs API**.
2. Copy **Redirect URI** hiển thị sẵn trong tab **Kết nối** của Extension vào mục *Authorized redirect URIs*.
3. Dán Client ID vào Extension và bấm **Đăng nhập Google OAuth**.

---

## Chạy kiểm thử (Tests)

```bash
npm test
```
