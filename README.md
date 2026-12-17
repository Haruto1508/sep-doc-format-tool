# DocFormat Desktop

Ứng dụng Rust để đọc, chỉnh sửa và kiểm tra định dạng tệp Word `.docx` trên Windows x64. Từ bản 0.4.0, giao diện dùng egui và eframe. wgpu vẽ cửa sổ bằng DirectX 12 hoặc Vulkan. Toàn bộ quá trình đọc, chỉnh sửa và lưu DOCX diễn ra trên máy.

## Dùng ứng dụng

1. Tải ZIP từ [GitHub Releases](https://github.com/Haruto1508/sep-doc-format-tool/releases) sau khi bản mong muốn được phát hành. Giải nén và mở tệp EXE. Các bản đóng gói hiện chưa ký số.
2. Nhấn **Ctrl+O** hoặc kéo tệp vào cửa sổ. Nhấn **Ctrl+N** để tạo tài liệu. Menu **Tệp** hiển thị danh sách **Gần đây** và **Đã lưu**.
3. Chọn **Trang đầu** để đổi phông, cỡ, kiểu, màu và căn lề. Khi bôi đen, định dạng chữ áp dụng cho vùng chọn. Khi chỉ đặt con trỏ, định dạng áp dụng cho cả đoạn.
4. Mở **Chèn** để thêm ảnh PNG/JPEG, bảng, ký hiệu, đường kẻ hoặc ngắt trang. Nhấn **Enter** để tách đoạn, **Shift+Enter** để xuống dòng và **Ctrl+Enter** để ngắt trang.
5. Dùng **Xem lại** để kiểm tra, sửa lỗi hoặc xuất báo cáo Markdown. Nhấn số đoạn ở bảng bên để di chuyển tới lỗi. **Ctrl+Z** và **Ctrl+Y** hoàn tác và làm lại.
6. Nhấn **Ctrl+S** để lưu bản sao DOCX. Ứng dụng giữ nguyên tệp nguồn đã mở. **Ctrl+F** hoặc **Ctrl+H** mở thanh tìm và thay thế phân biệt hoa thường.

## Quy tắc và dữ liệu cục bộ

Mở **Cài đặt → Từng kiểu chữ** để chọn một trong 47 kiểu, chẳng hạn Heading 1, Heading 2 hoặc Body Text. Có thể đổi phông, màu, cỡ, kiểu chữ và căn lề riêng. Những kiểu dùng chung nhóm giãn dòng sẽ dùng chung khoảng cách. Cài đặt xác định tiêu chí kiểm tra. Muốn sửa nội dung tệp, hãy xem từng lỗi hoặc dùng **Sửa tất cả** rồi lưu bản sao.

Thư mục `%APPDATA%\vn.docformat.desktop\` chứa các tệp sau.

| Tệp | Công dụng |
| --- | --- |
| `config.json` | Quy tắc áp dụng khi kiểm tra |
| `config.default.json` | Quy tắc khi chọn **Khôi phục mặc định** rồi lưu cấu hình |
| `documents.json` | Tối đa 20 đường dẫn cho mỗi danh sách nếu bật ghi nhớ |
| `preferences.json` | Chế độ xem, thu phóng và hiển thị bảng bên |

Có thể nhập và xuất JSON trong **Cài đặt**. Xem [bảng quy chuẩn](docs/formatting-rules.md).

## Giới hạn hiện tại

- Hỗ trợ DOCX cục bộ tối đa 100 MB. Chưa hỗ trợ DOC, PDF và đồng bộ Google Docs.
- Bản xem trước ước lượng phân trang. Bảng có ô gộp, hình nổi, đầu và chân trang, công thức, nhiều section và bố cục phức tạp có thể hiển thị khác Word. Kiểm tra bố cục trong Word trước khi in.
- Trình soạn thảo chọn văn bản trong từng đoạn. Đoạn có trường Word, liên kết, ảnh hoặc đối tượng phức tạp có thể chỉ xem. Ứng dụng giữ các thành phần gốc trong gói DOCX khi lưu.
- Phông chưa được cài hoặc chưa được nạp có thể hiển thị bằng phông dự phòng. Tên phông đã chọn vẫn được ghi vào DOCX.

## Phát triển trên Windows

Cài Rust stable MSVC, Visual Studio C++ Build Tools và Windows SDK. Dùng PowerShell tại thư mục dự án.

```powershell
git clone https://github.com/Haruto1508/sep-doc-format-tool.git
cd sep-doc-format-tool
cargo run --locked --release
```

Cũng có thể truyền đường dẫn làm đối số đầu tiên.

```powershell
cargo run --locked --release -- "C:\Docs\Báo cáo.docx"
cargo fmt --all --check
cargo clippy --workspace --release --all-targets --locked -- -D warnings
cargo test --workspace --release --locked
.\scripts\package-windows.ps1
```

Tệp EXE, ZIP và mã SHA-256 nằm trong `dist/`. Workflow [Windows CI and release](.github/workflows/windows.yml) chạy khi có pull request hoặc push vào main. Để phát hành phiên bản mới, tăng `workspace.package.version` trong `Cargo.toml`, cập nhật `Cargo.lock` bằng Cargo rồi đưa thay đổi lên main. Workflow tạo tag và GitHub Release theo phiên bản, giữ nguyên bản đã phát hành trước đó.

| Mã nguồn | Vai trò |
| --- | --- |
| `src/main.rs`, `src/ui.rs`, `src/settings.rs` | Cửa sổ native, menu, thanh công cụ và cài đặt |
| `src/paper.rs`, `src/editor.rs` | Dựng trang, nhập liệu, vùng chọn, lịch sử sửa |
| `src/config.rs`, `src/library.rs`, `src/files.rs` | Cấu hình, lịch sử mở tệp và lưu an toàn |
| `crates/docformat-engine/src/` | DOCX, XML, quy tắc, kiểm tra và sửa tài liệu |
| `crates/docformat-engine/resources/` | Quy tắc gốc và dữ liệu các kiểu chữ |
