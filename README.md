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

## Hướng dẫn sử dụng (HDSD)

### 1. Mở công cụ bên cạnh Google Docs
1. Mở tài liệu Google Docs cần kiểm tra (hoặc bất kỳ tab nào nếu bạn muốn nạp tệp `.docx`).
2. Bấm vào icon **DocFormat Checker** trên thanh công cụ trình duyệt để mở **Side Panel** (hoặc nhấn `↻` ở góc trên phải của panel nếu vừa chuyển tab).

### 2. Chọn phạm vi quét (Tab **Lỗi & Sửa**)
- **Toàn tài liệu**: Tự động đọc toàn bộ Google Docs đang mở.
  - Có thể tích **Bỏ quét trang đầu (Trang bìa)** nếu trang 1 là trang bìa có font/size/căn lề riêng.
- **Quét khối chỉ định**:
  - Bôi đen đoạn văn bản trên Google Docs rồi bấm **Lấy vùng chọn Docs** (hoặc `Ctrl+C` → **Dán Clipboard**, hoặc gõ/dán trực tiếp vào ô văn bản).
  - Bấm **Quét định dạng ngay** — tool sẽ đối chiếu đoạn đó với toàn bộ tài liệu để kiểm tra đầy đủ font, size, cấp heading, số thứ tự Figure/Table theo chương.
- **Tệp DOCX**: Chọn hoặc kéo thả file `.docx` từ máy để kiểm tra và sửa offline.

### 3. Xem lỗi, nhảy tới đoạn lỗi, bỏ qua & sửa lỗi
- Các lỗi nằm **cùng một đoạn văn** sẽ được **gộp chung vào 1 card** (`N lỗi cùng vị trí`) để danh sách gọn gàng.
- Trên mỗi card bạn có thể:
  - **🎯 Nhảy tới đoạn**: Tự động mở hộp thoại Tìm kiếm của Google Docs, cuộn màn hình và tô sáng đúng đoạn đang lỗi (nếu Docs chưa mở sẵn Find bar, tool cũng copy sẵn cụm chữ để bạn nhấn `Ctrl+F → Ctrl+V`).
  - **✨ Sửa** / **✨ Sửa hết (N)** / **Sửa tất cả**: Sửa từng lỗi con, sửa toàn bộ lỗi của một đoạn, hoặc sửa toàn bộ tài liệu (ghi thẳng vào Google Docs nếu đã kết nối Apps Script / OAuth, hoặc áp dụng vào bản `.docx` để tải về).
  - **🙈 Bỏ qua** / **🙈 Bỏ qua tất cả**: Bỏ qua các trường hợp ngoại lệ đặc biệt (được lưu theo từng tài liệu, trừ khỏi điểm tuân thủ và không bị sửa khi bấm *Sửa tất cả*). Tích **Hiện lỗi đã bỏ qua** hoặc bấm **Khôi phục tất cả** để bật lại.
  - **⬇ Tải DOCX đã sửa** & **📄 Xuất báo cáo `.MD`**: Xuất file Word đã áp dụng các bản sửa hoặc báo cáo tổng hợp Markdown.

### 4. Kiểm tra cấu trúc tài liệu (Tab **Cấu trúc**)
- Hiển thị cây **Chương, Heading 1–6, Figure, Table** theo thứ tự từ trên xuống, tự động gắn nhãn đỏ **Sai cấp!** nếu đề mục gán sai Heading level.
- Bấm **🎯 Nhảy tới** để cuộn tới mục đó trong Google Docs, hoặc **Quét mục** để kiểm tra riêng nội dung của chương/mục đó.

### 5. Tùy chỉnh cấu hình chung & bảng quy chuẩn (Tab **Quy chuẩn**)
- Ở khung **Cấu hình chung**, bạn có thể chỉnh và bấm **Lưu cấu hình**:
  - **Font mặc định**, **Size nội dung (pt)**, **Màu chữ chuẩn** (chọn màu hoặc nhập mã Hex).
  - **Cỡ chữ Tiêu đề / Heading (`Title`, `Chapter`, `H1`–`H6`)**.
  - **Số thứ tự ảnh (Figure)**: chọn **Theo chương (`1.1, 2.1...`)** hoặc **Tăng dần từ trên xuống (`1, 2, 3...`)**.
  - **Format ảnh**: Căn lề (`Center`/`Left`/`Right`/`Không ép`), khoảng cách `Before`/`After` (pt), **Cấm ảnh làm Heading**, **Bắt buộc Caption dưới ảnh**.
  - **Số trang (Footer)**: Bật/tắt kiểm tra số trang trong Footer, vị trí (`Center`/`Right`/`Left`) và size chữ.
- Phía dưới là 5 bảng quy chuẩn tra cứu nhanh (47 thành phần, 25 giãn dòng, 21 bố cục A4, 24 quy chuẩn đánh số, 19 thiết lập Word/Docs) hoặc bấm **Mở toàn trang** để chỉnh sửa từng thành phần chi tiết.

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
