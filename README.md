# DocFormat Desktop

Ứng dụng Windows x64 để tạo, xem, chỉnh sửa và kiểm tra định dạng tệp Word `.docx` trên máy. Rust đọc và đóng gói DOCX, phân tích XML, nhận diện loại đoạn, kiểm tra định dạng và áp dụng các bản sửa tự động. Tauri hiển thị giao diện HTML, CSS và JavaScript. Phần giao diện dựng trang từ dữ liệu Word, xử lý thao tác gõ, vùng chọn, lịch sử chỉnh sửa và hiển thị kết quả kiểm tra.

## Tải cho Windows x64

1. Mở [bản phát hành mới nhất](https://github.com/Haruto1508/sep-doc-format-tool/releases/latest) hoặc chọn phiên bản trong [tất cả bản phát hành](https://github.com/Haruto1508/sep-doc-format-tool/releases).
2. Trong **Assets**, tải `DocFormat-Desktop-<phiên bản>-windows-x64.zip`. Mục **Source code** chứa mã nguồn.
3. Giải nén rồi mở tệp `.exe` bên trong. Ứng dụng cần Microsoft Edge WebView2 Runtime. Bản phát hành hiện chưa ký số.

Để kiểm tra tệp tải về, tải thêm tệp `.zip.sha256` cùng phiên bản. Dùng `Get-FileHash -Algorithm SHA256` với đường dẫn tệp ZIP trong PowerShell rồi đối chiếu với mã trong tệp `.sha256`.

## Sử dụng

- Dùng **Ctrl+N** để tạo tài liệu A4 trống. Nhấn **Ctrl+O**, kéo thả một tệp DOCX vào cửa sổ hoặc chọn **Tệp → Gần đây** để mở tài liệu.
- Tên tài liệu nằm trên thanh menu. Bấm tên để đổi tệp hoặc di chuột để xem tên đầy đủ. Chấm vàng báo tài liệu có thay đổi chưa lưu.
- Mặc định bạn có thể gõ ngay trên trang. Bôi đen để thay chữ hoặc định dạng. Dùng **Enter** để tạo đoạn, **Shift+Enter** để xuống dòng và **Tab** để sang ô kế tiếp trong bảng.
- **Ctrl+Z** hoàn tác tối đa 10 bước, **Ctrl+Y** làm lại. **Ctrl+S** mở hộp thoại **Lưu bản sao**. Ứng dụng gợi ý đuôi `_fixed.docx` cho tệp có sẵn. Chọn tên mới để giữ nguyên bản gốc.
- Vào **Tệp → Đã lưu** để mở lại các bản DOCX đã lưu từ ứng dụng. Tệp đã di chuyển hoặc đổi tên cần được mở lại bằng **Ctrl+O**.

| Thẻ | Công cụ |
| --- | --- |
| Trang đầu | Phông, cỡ, màu chữ, đậm, nghiêng, gạch chân, gạch ngang, chữ hoa, tô sáng, danh sách, căn lề, thụt lề, giãn dòng và kiểu tiêu đề |
| Chèn | Bảng tối đa 50 hàng và 12 cột, ảnh PNG/JPEG đến 20 MB, đường kẻ, ngắt trang (Ctrl+Enter), ngày, giờ và ký hiệu |
| Bố trí | Lề giấy, hướng dọc hoặc ngang, khổ A4 hoặc Letter và khoảng cách trước, sau đoạn |
| Xem lại | Kiểm tra và sửa lỗi định dạng theo cấu hình đề, đánh dấu lỗi, xem cấu trúc và xuất báo cáo |
| Xem | Chuyển giữa xem và sửa, ẩn hoặc hiện bảng kiểm tra, đổi mức thu phóng, chuyển trang và tìm kiếm |
| Cài đặt | Chọn chế độ mở mặc định, hiển thị dấu lỗi, bảng kiểm tra và ghi nhớ lịch sử |

**Ctrl+F** tìm trong tài liệu. **Ctrl+H** thay tất cả kết quả khớp chữ hoa và chữ thường trong phạm vi kiểm tra, bỏ qua đoạn có liên kết, hình, công thức hoặc nội dung chỉ đọc. Có thể hoàn tác cả lần thay bằng **Ctrl+Z**.

## Phạm vi hỗ trợ

Ứng dụng dùng tệp DOCX cục bộ. Tệp DOC, PDF, DOCX đặt mật khẩu và đường dẫn trực tuyến chưa được hỗ trợ. Công cụ sửa tự động tập trung vào định dạng theo quy tắc đã chọn. Chưa có kiểm tra chính tả, theo dõi thay đổi hoặc chỉnh sửa đầu trang và chân trang.

Đặt con trỏ trong đoạn văn bản thường bên ngoài bảng để chèn bảng, hình hoặc ngắt trang. Đoạn thuộc phần bỏ qua và một số trường tự động chỉ cho phép xem. Bố trí trang áp dụng cho phần cuối nếu tài liệu có nhiều phần. Phân trang và bố cục phức tạp có thể khác Microsoft Word. Bộ đọc giới hạn gói DOCX ở 16.384 mục và 512 MiB sau giải nén, bao gồm tên mục và thông tin độ dài.

## Cấu hình và dữ liệu

**Cấu hình đề → Tệp cấu hình JSON → Mở thư mục cấu hình** mở `%APPDATA%\vn.docformat.desktop`.

- `config.json` lưu quy tắc đang áp dụng. Có thể chuyển quy tắc từ máy khác bằng **Nạp JSON**.
- `config.default.json` dùng để đặt lại. Bấm **Mặc định** để xem trước rồi **Lưu và áp dụng** để xác nhận.
- `documents.json` lưu tối đa 20 đường dẫn gần đây và 20 đường dẫn đã lưu. Trong **Tệp**, nhấn × để gỡ một tài liệu khỏi lịch sử hoặc **Xóa lịch sử** để xóa cả hai danh sách. Tắt ghi nhớ trong **Cài đặt** cũng xóa lịch sử. Các thao tác này giữ nguyên tệp trên ổ đĩa.
- Các mẫu đã đặt tên, tùy chọn giao diện và chiều rộng bảng kiểm tra được lưu riêng trong hồ sơ ứng dụng.

Xem [bảng quy chuẩn định dạng](docs/formatting-rules.md) để đối chiếu các thông số.

## Chạy từ mã nguồn

Cài [công cụ phát triển Tauri trên Windows](https://v2.tauri.app/start/prerequisites/) gồm Rust stable MSVC, Microsoft C++ Build Tools, Windows SDK và WebView2. Cargo biên dịch và đóng gói giao diện có sẵn trong `frontend/`. Bạn có thể chạy và build ứng dụng mà không cần cài Node.js hay npm.

Từ PowerShell, tải dự án và mở ứng dụng bằng các lệnh sau.

```powershell
git clone https://github.com/Haruto1508/sep-doc-format-tool.git
cd sep-doc-format-tool
cargo run --locked
```

Nếu đã có mã nguồn, chạy các lệnh Cargo ngay tại thư mục chứa `Cargo.toml`.

| Lệnh | Chức năng |
| --- | --- |
| `cargo run --locked` | Mở ứng dụng |
| `cargo test --locked` | Kiểm thử Rust cho ứng dụng và thư viện DOCX |
| `cargo test -p docformat-engine --locked` | Chỉ kiểm thử thư viện DOCX |
| `cargo fmt --all --check` | Kiểm tra định dạng mã Rust |
| `cargo build --release --locked` | Biên dịch bản phát hành Windows |

Tệp thực thi mặc định là `target/release/docformat.exe`. Nếu đã đặt `CARGO_TARGET_DIR`, Cargo sử dụng thư mục đó thay cho `target/`.

## Cấu trúc dự án

| Đường dẫn | Nội dung |
| --- | --- |
| `Cargo.toml`, `Cargo.lock` | Cargo workspace, phiên bản và các thư viện phụ thuộc |
| `src/main.rs` | Khởi động cửa sổ và đăng ký các lệnh Tauri |
| `src/config.rs`, `src/files.rs`, `src/library.rs` | Quản lý cấu hình, mở tài liệu, lưu bản sao và lịch sử tệp |
| `crates/docformat-engine/` | Thư viện Rust đọc ZIP và XML, phân loại đoạn, kiểm tra định dạng và sửa DOCX |
| `build.rs`, `tauri.conf.json`, `icons/` | Cấu hình biên dịch, cửa sổ và biểu tượng |
| `frontend/` | Giao diện Tauri, xem trước, phân trang, nhập liệu và lịch sử chỉnh sửa |
| `frontend/config.default.json` | Cấu hình ban đầu đóng gói trong ứng dụng |
| `tests/` | Kiểm thử tích hợp giao diện với thư viện Rust |
| `docs/` | Tài liệu quy chuẩn |

Cargo và Tauri tự tạo `target/` và `gen/`. Thư mục `dist/` chứa tệp đóng gói trên máy. Cả ba thư mục đều được Git bỏ qua.

## Phát hành phiên bản mới

[Windows CI and release](https://github.com/Haruto1508/sep-doc-format-tool/actions/workflows/windows.yml) kiểm tra định dạng mã, chạy Clippy, kiểm thử Rust và kiểm thử tích hợp, sau đó biên dịch ứng dụng và đóng gói ZIP. Pull request vào `main` chỉ chạy kiểm tra và tạo gói thử. Có thể tải gói thử trong phần **Artifacts** của lần chạy trong 14 ngày.

1. Tăng `version` trong `[workspace.package]` của `Cargo.toml`, ví dụ từ `0.3.1` lên `0.3.2`.
2. Chạy `cargo check --workspace` để cập nhật `Cargo.lock`. Commit cả hai tệp cùng thay đổi mã nguồn.
3. Push hoặc gộp pull request vào `main`. Sau khi kiểm tra thành công, workflow tự tạo tag như `v0.3.2` tại commit đã build và đăng ZIP cùng mã SHA-256 lên GitHub Releases. Phiên bản có hậu tố như `0.3.2-beta.1` được đánh dấu thử nghiệm.

Nếu phiên bản đã phát hành, workflow giữ nguyên gói cũ. Để chạy lại sau khi sửa lỗi, chọn **Actions → Windows CI and release → Run workflow** trên `main`. Để tự đóng gói trên Windows, chạy `./scripts/package-windows.ps1` từ thư mục gốc.

## Kiểm thử giao diện

Để chạy thêm bộ kiểm thử tích hợp, dùng Node.js 22.12 trở lên. Hai lệnh này biên dịch chương trình kết nối với thư viện Rust và chạy các bài kiểm thử giao diện.

```powershell
cargo build --locked --release -p docformat-engine --example bridge
node --import ./tests/engine.js --test "tests/*.test.js"
```
