# DocFormat Desktop

Ứng dụng Windows x64 để xem và kiểm tra định dạng tệp Word `.docx` trên máy. DocFormat dùng Rust và Tauri cho cửa sổ, tệp và cấu hình. Phần đọc DOCX, kiểm tra quy tắc, hiển thị và chỉnh sửa được viết bằng JavaScript.

## Sử dụng

Nếu đã có bản biên dịch, mở `DocFormat-Desktop-0.1.0.exe` trong thư mục `dist`. Bản thử chạy trực tiếp trên máy có WebView2 và chưa ký số.

1. Nhấn **Ctrl+O** hoặc kéo thả tệp DOCX vào cửa sổ. Có thể kéo một tài liệu lên biểu tượng ứng dụng để mở ngay.
2. Ứng dụng bắt đầu ở chế độ **Xem**. Bên trái là tài liệu, bên phải là kết quả kiểm tra. Chọn **Đến đoạn** để đối chiếu, hoặc **Chỉ tài liệu** để mở rộng trang đọc.
3. Trong **Cấu hình đề**, chọn phông chữ, màu từng kiểu, lề, giãn dòng và các nhóm kiểm tra. Bấm **Lưu và áp dụng** để kiểm tra lại.
4. Để sửa, nhấn nút **Xem** để bật chỉnh sửa hoặc chọn lỗi ở bảng bên. **Ctrl+Z** hoàn tác, **Ctrl+Y** làm lại. Chọn **Lưu bản sao** hoặc **Ctrl+S** và giữ đuôi `_fixed.docx` để tránh ghi đè bản gốc.

Ứng dụng hỗ trợ tệp DOCX cục bộ. Tệp DOC, PDF, DOCX đặt mật khẩu và đường dẫn tài liệu trực tuyến chưa được hỗ trợ. Phân trang và bố cục phức tạp có thể khác Microsoft Word.

## Cấu hình và dữ liệu

**Cấu hình đề → Tệp cấu hình JSON → Mở thư mục cấu hình** mở `%APPDATA%\vn.docformat.desktop`.

- `config.json` lưu quy tắc đang áp dụng. Có thể chuyển quy tắc từ máy khác bằng **Nạp JSON**.
- `config.default.json` dùng để đặt lại. Bấm **Mặc định** để xem trước rồi **Lưu và áp dụng** để xác nhận.
- Các mẫu đã đặt tên và chiều rộng bảng kiểm tra được lưu riêng trong hồ sơ ứng dụng.

Xem [bảng quy chuẩn định dạng](docs/formatting-rules.md) để đối chiếu các thông số.

## Cấu trúc dự án

| Đường dẫn | Nội dung |
| --- | --- |
| `src/index.html`, `src/ui/` | Giao diện, xem trước, chỉnh sửa và thiết lập |
| `src/core/` | Xử lý Word, phân trang, kiểm tra và sửa lỗi |
| `src/desktop.js` | Giao tiếp giữa giao diện và các lệnh Rust |
| `src/config.default.json` | Cấu hình ban đầu đóng gói cùng ứng dụng |
| `src-tauri/src/` | Khởi động ứng dụng, đọc và lưu tệp, quản lý cấu hình |
| `tests/` | Kiểm thử JavaScript cho mã xử lý DOCX và giao diện |
| `docs/` | Tài liệu quy chuẩn |
| `dist/` | Bản chạy đã đóng gói trên máy, không đưa vào Git |

## Phát triển

Cài [công cụ phát triển Tauri trên Windows](https://v2.tauri.app/start/prerequisites/) gồm Rust stable MSVC, Microsoft C++ Build Tools, Windows SDK và WebView2. Các lệnh npm cần Node.js 22.12 trở lên. Chạy từ thư mục chứa `package.json`.

| Lệnh | Chức năng |
| --- | --- |
| `npm run dev` | Biên dịch và mở ứng dụng |
| `npm test` | Chạy kiểm thử JavaScript |
| `npm run test:rust` | Chạy kiểm thử Rust |
| `npm run build` | Biên dịch bản phát hành |

Có thể biên dịch trực tiếp bằng `cargo build --release --locked --manifest-path src-tauri/Cargo.toml`. Tệp thực thi mặc định là `src-tauri/target/release/docformat.exe`. Nếu có biến `CARGO_TARGET_DIR`, thư mục đó thay cho `src-tauri/target`. Khi phát hành, sao chép tệp vào `dist` và đặt tên theo phiên bản trong `src-tauri/Cargo.toml`.
