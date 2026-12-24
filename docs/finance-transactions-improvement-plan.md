# Phương án cải tiến phần Giao dịch

## Mục tiêu

- Ghi một khoản chi/thu thông thường nhanh, ít nhầm số tiền và danh mục, nhất là trên điện thoại.
- Tìm lại giao dịch và hiểu ngay các tổng đang hiển thị thuộc phạm vi nào.
- Giữ nguyên dữ liệu và các quy tắc tài chính hiện có; không biến giao dịch thành một trang báo cáo thứ hai.

## Hiện trạng đã kiểm tra

| Điểm hiện tại | Ảnh hưởng |
| --- | --- |
| Trang `/finance` mặc định tải toàn bộ lịch sử; thẻ thu–chi luôn ghi “Toàn bộ lịch sử” dù người dùng có thể lọc. | Khó biết các tổng đang áp dụng cho kỳ nào. |
| Loại, ngày, danh mục, thẻ và sắp xếp đều nằm trong “Bộ lọc nâng cao”; chỉ hiện số lượng bộ lọc đang bật. | Phải mở panel để xem hoặc thay đổi các bộ lọc thường dùng. |
| Danh sách dùng một bảng 7 cột và cuộn ngang; mô tả bị cắt, nút sửa/xóa ở cuối bảng. | Khó đọc và thao tác trên điện thoại. |
| Form thêm mặc định chọn chi tiêu nhưng ngày, mô tả và thẻ nằm trong phần chi tiết; số tiền là input số chưa hỗ trợ nhập dấu phân tách theo thói quen Việt Nam. | Nhập giao dịch ngày cũ hoặc số tiền lớn cần thêm thao tác; dễ nhầm cách nhập. |
| Trang Giao dịch lấy danh mục từ ngân sách và lịch sử; Thêm nhanh chỉ lấy danh mục từ ngân sách hoặc “Chưa phân loại”. | Cùng một thao tác có thể thấy danh mục khác nhau. |
| Xóa giao dịch thường diễn ra ngay; giao dịch từ quỹ/nợ chỉ có nhãn chung “Từ quỹ/nợ”. | Dễ xóa nhầm; khó biết đi đâu để sửa hoặc hoàn tác giao dịch liên kết. |

Nguồn kiểm tra: `src/pages/Finance.tsx`, `src/pages/Finance.test.tsx`, `src/components/QuickAdd.tsx`, `src/components/Layout.tsx`, `src/utils/finance.ts`, `src/lib/supabase.ts` và migration tài chính.

## Đề xuất ưu tiên

### 1. Ghi giao dịch nhanh — ưu tiên cao

- Mở form tại ô số tiền; mặc định **Chi tiêu**, **Hôm nay** và danh mục gần nhất phù hợp nếu có; giữ lựa chọn Thu/Chuyển nội bộ rõ ràng.
- Hiển thị ngay: **Số tiền, Loại, Danh mục, Ngày**. Mô tả có ô ngắn, thẻ là tùy chọn; không bắt mở phần chi tiết để sửa ngày.
- Hỗ trợ nhập VND quen thuộc: `50000` và `50.000` đều là `50.000 ₫`. Nếu hỗ trợ số lẻ, quy ước rõ dấu thập phân và không tự đoán khi đầu vào mơ hồ; giữ khả năng lưu tối đa 2 chữ số thập phân như hiện tại.
- Đưa danh mục thường dùng lên đầu, giữ danh mục ngân sách và danh mục lịch sử; không tự đổi tên hoặc gộp danh mục vì ngân sách đang đối chiếu theo chuỗi danh mục.
- Thêm **Lưu & thêm tiếp** chỉ khi tạo mới; giữ loại/danh mục/ngày, xóa số tiền và mô tả sau khi lưu thành công. Nếu lưu lỗi, giữ nguyên dữ liệu và cho thử lại.
- Dùng chung logic form/danh mục/kiểm tra số tiền cho trang Giao dịch và Thêm nhanh. Khi đang ở `/finance`, nút Thêm toàn cục có thể mặc định mở Giao dịch; các trang khác giữ hành vi hiện tại.

### 2. Tìm và đọc giao dịch dễ hơn — ưu tiên cao

- Đưa các lọc thường dùng ra ngoài: **Tất cả / Thu / Chi / Chuyển nội bộ** và **Tháng này / Tuần này / Hôm nay / Tất cả thời gian**; giữ bộ lọc nâng cao cho ngày tùy chỉnh, danh mục, thẻ và sắp xếp.
- Đề xuất mặc định **Tháng này** để tổng có ý nghĩa ngay; luôn có **Tất cả thời gian** để xem lịch sử. Nếu người dùng đã chọn bộ lọc, giữ lựa chọn khi quay lại trang; không xóa dữ liệu lịch sử.
- Hiển thị nhãn phạm vi đúng thực tế, ví dụ `Tháng 12/2026 · 12 giao dịch`; chip cho từng bộ lọc và nút **Xóa lọc**. Thẻ thu–chi phải cập nhật cùng phạm vi, không còn ghi cố định “Toàn bộ lịch sử”.
- Tìm kiếm theo mô tả, danh mục, thẻ và số tiền; giữ khả năng tìm không dấu hiện có. Đổi placeholder thành ví dụ `Tìm mô tả, danh mục hoặc số tiền`; thêm nút xóa tìm kiếm.
- Trên điện thoại: dùng danh sách/thẻ nhóm theo ngày; mỗi dòng có mô tả/danh mục, số tiền nổi bật và menu thao tác. Không bắt cuộn ngang để sửa/xóa. Trên máy tính: giữ bảng, có thể ẩn cột thẻ phụ nếu cần.
- Thu gọn 4 thẻ tổng thành bố cục 2×2 trên điện thoại; chuyển nội bộ vẫn tách riêng và không cộng vào thu/chi. Đặt tìm kiếm và lọc trước danh sách, không bị đẩy xuống bởi AI hoặc thẻ tổng.

### 3. An toàn và rõ nguồn giao dịch — ưu tiên cao

- Xóa giao dịch thường cần xác nhận, hiển thị số tiền và mô tả; chỉ xóa sau khi xác nhận. Nếu có hoàn tác, chỉ áp dụng cho giao dịch thường và phải xử lý an toàn khi thất bại/mất mạng.
- Giao dịch liên kết quỹ/nợ vẫn chỉ đọc: hiển thị rõ **Từ quỹ tiết kiệm** hoặc **Từ khoản nợ**, hướng đi nếu có (nạp/rút, trả/thu nợ) và liên kết tới phần nguồn. Không cho sửa/xóa trực tiếp; giữ ràng buộc database hiện có.
- Tách rõ trạng thái: chưa có giao dịch, không có kết quả phù hợp bộ lọc, khoảng ngày không hợp lệ và lỗi tải dữ liệu; chỉ trạng thái lỗi mới có nút thử lại.
- Form và menu thao tác có nhãn trợ năng, focus đúng, đóng bằng Escape, khôi phục focus và vùng chạm đủ lớn. Giữ dữ liệu đã nhập nếu đóng nhầm hoặc lưu lỗi; không tự gửi dữ liệu cho AI.

### 4. Đợt sau — tùy chọn, không chặn đợt đầu

- Giao dịch mẫu/nhập lại giao dịch thường xuyên và cảnh báo khả năng trùng khi cùng ngày, số tiền và mô tả gần giống; chỉ cảnh báo, không tự chặn hoặc gộp.
- Xuất CSV theo bộ lọc nếu cần; không thêm tài khoản ngân hàng hoặc đồng bộ ngân hàng. Ngoài cột giờ tùy chọn cần cho yêu cầu chỉnh giờ khi tạo, không thay đổi mô hình tài chính.

## Bố cục đề xuất

```text
Giao dịch                         [Thêm giao dịch]
Tìm mô tả, danh mục hoặc số tiền
Tất cả | Thu | Chi | Chuyển nội bộ
Tháng này | Tuần này | Hôm nay | Tất cả thời gian | Bộ lọc nâng cao
Chip bộ lọc đang bật                         [Xóa lọc]
Thu – chi | Tổng thu | Tổng chi | Chuyển nội bộ
Danh sách theo ngày / bảng trên máy tính
[AI giải thích — tùy chọn, thu gọn]
```

## Ràng buộc dữ liệu và AI

- Không xóa hoặc đổi loại dữ liệu hiện có. Để lưu giờ do người dùng sửa, bổ sung cột `transaction_time` tùy chọn; giữ nguyên `date` và `created_at`, không backfill giao dịch cũ hoặc giao dịch liên kết. Thu/chi/chuyển nội bộ vẫn dùng quy tắc `summarizeTransactions`; chuyển nội bộ không tính vào thu/chi.
- Ngân sách vẫn tính theo danh mục và chu kỳ hiện tại; giao dịch từ quỹ/nợ vẫn phải được sửa/hoàn tác tại phần nguồn.
- AI chỉ hoạt động khi người dùng mở và chọn dữ liệu; gợi ý danh mục chỉ áp dụng vào form sau xác nhận. Không tự tạo, sửa hoặc xóa giao dịch.

## Thứ tự triển khai và nghiệm thu

1. **Đợt 1 — nhập nhanh:** form dùng chung, danh mục nhất quán, ngày dễ chọn, định dạng VND, lưu & thêm tiếp; kiểm tra thêm/sửa, lỗi mạng và dữ liệu được giữ.
2. **Đợt 2 — tìm/đọc:** bộ lọc nhanh và chip, phạm vi tổng động, danh sách điện thoại, bảng desktop; kiểm tra tổng khớp bộ lọc, tìm không dấu, khoảng ngày một phía, phân trang và không cuộn ngang ở 390 px.
3. **Đợt 3 — an toàn:** xác nhận xóa, nhãn/liên kết nguồn quỹ/nợ, trợ năng và trạng thái rỗng/lỗi; kiểm tra giao dịch liên kết không thể sửa/xóa từ trang Giao dịch.
4. **Chỉ số kiểm tra đề xuất:** giao dịch chi thường ngày hôm nay có thể lưu sau tối đa 3 thao tác chính (nhập tiền, chọn danh mục nếu cần, lưu); không có cuộn ngang ở màn hình 390 px; mọi tổng đều khớp với bộ lọc đang hiển thị; không mất dữ liệu khi lưu lỗi.

Trạng thái: đã triển khai các ưu tiên 1–3 trong nhánh hiện tại; migration tùy chọn cho giờ giao dịch đã được áp dụng và xác minh trên Supabase LifeOS. Dữ liệu cũ vẫn giữ nguyên ngày và không bị gán giờ giả định.
