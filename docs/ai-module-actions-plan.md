# Kế hoạch AI tác động theo từng mục trong Life OS

## 1. Mục tiêu và nguyên tắc

Cho phép bạn yêu cầu AI tạo, sửa hoặc sắp xếp dữ liệu trong Life OS bằng ngôn ngữ tự nhiên. Ví dụ: “Lập kế hoạch hôm nay, tạo 3 công việc có bước nhỏ và đặt 2 khung giờ vào lịch; cho tôi xem trước khi lưu.”

- **Chỉ hành động khi bạn yêu cầu rõ ràng.** “Gợi ý”, “phân tích” hoặc “lập kế hoạch” không tự động đồng nghĩa với ghi dữ liệu; nếu muốn tạo, dùng “tạo”, “thêm”, “lưu”, “đặt lịch” hoặc xác nhận trong bản xem trước.
- **Luôn xem trước và xác nhận trước khi ghi.** Mỗi mục có thể sửa, bỏ chọn hoặc hủy; không tự lưu khi Gemini trả lời, khi mở trang, hoặc khi bạn chỉ đọc kế hoạch.
- **Quyền đọc và quyền ghi tách riêng.** Quyền đọc hiện có không tự cấp quyền sửa/xóa. Mọi thao tác vẫn dùng phiên Supabase và RLS của tài khoản hiện tại; không dùng service-role key từ trình duyệt. Quyền đọc mặc định tắt; quyền ghi nhạy cảm nếu được thêm sau cũng mặc định tắt.
- **Không bịa dữ liệu.** Nếu thiếu ngày, giờ, số tiền, đối tượng hoặc mục tiêu cần sửa, AI hỏi lại hoặc để trống; không tự suy ra số tiền, hạn nợ, tiến độ hay lịch bận. Nếu dữ liệu cần đọc không khả dụng, AI thông báo thay vì giả định lịch trống.
- **Không tự chuyển tiền, thanh toán ngoài ứng dụng, mua/bán đầu tư, gửi email/push, đổi mật khẩu hoặc xóa dữ liệu hàng loạt.** Ghi nhận giao dịch trong app có thể làm khi bạn yêu cầu và xác nhận; giao dịch thực tế bên ngoài ứng dụng không thuộc phạm vi.

## 2. Hiện trạng sau triển khai

- **Chat `/assistant`:** có đề xuất có cấu trúc, xem trước chỉnh sửa/chọn mục, xác nhận riêng cho thao tác nhạy cảm, lịch sử trạng thái trong phiên và liên kết tới trang đã lưu. Quyền đọc vẫn tắt mặc định và độc lập với quyền ghi.
- **Hỏi AI theo trang:** đã có xem trước và xác nhận cho công việc tạo từ ghi chú, thêm bước nhỏ cho công việc, thêm mốc mục tiêu, tạo thói quen và lưu khung giờ lịch. Lịch kiểm tra trùng với sự kiện, lịch lặp và bước nhỏ có giờ; các thao tác có ID ổn định để tránh tạo trùng khi thử lại.
- **Tài chính, ngân sách/nợ, quỹ, đầu tư và báo cáo:** chat có thể ghi dữ liệu được yêu cầu rõ sau khi bật quyền tài chính và xác nhận; quỹ/nợ dùng RPC hiện có. Nút Hỏi AI theo trang vẫn chỉ giải thích hoặc điền biểu mẫu khi bạn xác nhận; báo cáo chỉ đọc.
- **Nhật ký:** nút Hỏi AI theo trang không gửi nhật ký khóa. Chat có thể tạo bài mới khóa mặc định; sửa/xóa nhật ký khóa cần quyền ghi nhật ký, quyền khóa riêng và quyền đọc khóa.
- **Quyền đọc theo nhóm:** quyền đọc hiện có vẫn là tắt, toàn bộ dữ liệu được cho phép, hoặc toàn bộ kèm nhật ký khóa. Ví dụ “chỉ đọc công việc và lịch” trong bảng dưới vẫn là khả năng đề xuất cho tương lai, chưa có trong cài đặt hiện tại. Quyền ghi theo nhóm đã được triển khai độc lập.

## 3. Kế hoạch theo từng mục

| Mục | AI có thể làm khi bạn yêu cầu | Xác nhận / giới hạn | Ví dụ yêu cầu |
|---|---|---|---|
| **Dashboard** | Tóm tắt hôm nay; chọn việc ưu tiên; đề xuất lịch và công việc liên quan; dẫn tới các mục đã tạo. | Dashboard không tự sửa dữ liệu; thao tác được chuyển tới Công việc/Lịch và hiển thị kết quả từng mục. | “Tóm tắt hôm nay và đề xuất 3 việc quan trọng; chỉ tạo khi tôi xác nhận.” |
| **Trợ lý AI** | Chat nhận yêu cầu đa mục; đề xuất công việc, lịch, ghi chú hoặc mục phát triển; cho bạn chọn, sửa và lưu. | Có bản xem trước và xác nhận; không ghi dữ liệu khi chỉ tạo phản hồi hoặc hủy bản xem trước. | “Lập kế hoạch hôm nay, chia công việc và tạo lịch; cho tôi xem trước.” |
| **Cài đặt AI** | Quản lý quyền đọc dữ liệu, quyền đọc nhật ký khóa, cấu hình mô hình và quyền ghi theo nhóm. | Không bật quyền ghi khi bật quyền đọc; không bật quyền nhật ký khóa hoặc quyền nhạy cảm ngầm. | “Cho AI tạo công việc; không cho sửa dữ liệu tài chính.” |
| **Công việc** | Tạo công việc mới; chia thành bước nhỏ; đặt ưu tiên, hạn, danh mục, người phụ trách, thời lượng; sửa trạng thái hoặc hoàn thành khi bạn chỉ rõ. | Xem trước từng việc và bước; chống trùng tên; không xóa hoặc đánh dấu hoàn thành chỉ vì AI suy đoán. | “Tạo công việc ‘Soạn báo cáo’ với 4 bước, hạn thứ Sáu, ưu tiên cao.” |
| **Lịch & sự kiện** | Tạo, sửa, dời hoặc xóa sự kiện khi được chỉ rõ; tạo khung giờ từ kế hoạch ngày; liên kết sự kiện với công việc nếu có. | Kiểm tra trùng lịch, lịch lặp và bước nhỏ có giờ; dùng múi giờ Việt Nam; hỏi lại nếu thiếu ngày/giờ; không tự dời lịch đã có. Xóa từng sự kiện chỉ khi chỉ rõ và xác nhận riêng. | “Đặt 09:00–10:00 ngày mai để viết báo cáo; nếu trùng thì hỏi tôi.” |
| **Ghi chú** | Tạo ghi chú từ nội dung bạn đưa; thêm đoạn vào ghi chú đã chọn; tạo công việc từ ghi chú; tóm tắt không ghi nếu bạn chỉ yêu cầu tóm tắt. | Với ghi chú hiện có, xem trước phần thêm/thay; không ghi đè toàn bộ nếu bạn không nói rõ. | “Tạo ghi chú cuộc họp từ nội dung này và đề xuất công việc follow-up.” |
| **Nhật ký cá nhân** | Tạo bài mới từ nội dung bạn chủ động đưa; thêm hoặc sửa bài đã chọn; ghi mood, giấc ngủ, cân nặng chỉ khi bạn cung cấp. | Bài mới mặc định khóa; không mở khóa, xóa hoặc sửa nhật ký khóa nếu không có yêu cầu riêng và quyền tương ứng; không chẩn đoán sức khỏe. | “Tạo nhật ký hôm nay từ đoạn này, giữ khóa.” |
| **Giao dịch / Tài chính** | Tạo giao dịch thu/chi khi bạn cung cấp số tiền, ngày, loại và danh mục; sửa/xóa giao dịch khi bạn chỉ rõ; gợi ý danh mục. | Xác nhận số tiền và loại giao dịch; không tự ghi giao dịch từ kế hoạch hoặc lời khuyên; giao dịch liên kết quỹ/nợ phải dùng luồng hiện có. | “Ghi chi 120.000 ₫ ăn trưa hôm nay, danh mục Ăn uống.” |
| **Ngân sách & Nợ** | Tạo/sửa ngân sách và khoản nợ; ghi thanh toán nợ khi bạn cung cấp số tiền/ngày; giải thích kịch bản trả nợ. | Dùng RPC hiện có cho thanh toán/hoàn tác; kiểm tra số tiền và trạng thái; không tự thanh toán hoặc tạo giao dịch liên kết nếu bạn chưa chọn. | “Tạo ngân sách ăn uống 3.000.000 ₫/tháng; chỉ lưu sau khi tôi xác nhận.” |
| **Quỹ tiết kiệm** | Tạo/sửa quỹ và hạn; đề xuất kế hoạch tiết kiệm; ghi nạp/rút khi bạn yêu cầu rõ số tiền và ngày. | Dùng RPC nguyên tử; không rút quá số dư; không tự nạp/rút hoặc tạo giao dịch chuyển tiền nếu chưa xác nhận. | “Tạo quỹ dự phòng 10.000.000 ₫; hạn 31/12.” |
| **Đầu tư** | Tạo/sửa tài sản và ghi giá, số lượng, giá vốn do bạn cung cấp; giải thích danh mục và lãi/lỗ từ dữ liệu đã nhập. | Không mua/bán, không đặt lệnh, không lấy giá thị trường tự động và không khuyến nghị giao dịch; không tự cập nhật giá. | “Cập nhật giá hiện tại VNM thành 130.000 ₫ sau khi tôi xác nhận.” |
| **Mục tiêu phát triển** (trong Phát triển bản thân) | Tạo mục tiêu; chia mốc; thêm mốc vào mục tiêu đã chọn; đánh dấu mốc hoàn thành khi bạn yêu cầu. | Không tự đánh dấu hoàn thành; chống trùng mốc; hỏi lại nếu có nhiều mục tiêu cùng tên. | “Chia mục tiêu ‘Học tiếng Anh’ thành 5 mốc trong 4 tuần.” |
| **Thói quen** (trong Phát triển bản thân) | Tạo thói quen hằng ngày/hằng tuần; sửa tên/tần suất; đánh dấu ngày hoàn thành khi bạn yêu cầu. | Không tự đánh dấu dựa trên suy đoán; chống trùng tên; giữ lịch sử ngày đã hoàn thành. | “Tạo thói quen đọc 20 phút mỗi ngày.” |
| **Hoạt động** (trong Phát triển bản thân) | Tạo hoạt động và mục tiêu/ngày; ghi log ngày, giá trị, đơn vị khi bạn cung cấp; sửa log đã chọn. | Không bịa số liệu sức khỏe/tập luyện; xác nhận ngày và giá trị; không tự ghi log từ nhật ký. | “Ghi hôm nay chạy 3 km.” |
| **Báo cáo** | Giải thích thu/chi, so sánh kỳ, tóm tắt quỹ/ngân sách; đề xuất công việc hoặc ngân sách liên quan. | Báo cáo là dữ liệu chỉ đọc; không sửa số liệu lịch sử hoặc tạo giao dịch để “làm đẹp” báo cáo. | “So sánh chi tiêu tháng này với tháng trước và đề xuất 3 việc cần làm.” |
| **Thông báo** | Đánh dấu đã đọc khi bạn yêu cầu; đề xuất nhắc việc trong ứng dụng nếu được triển khai. | Không tự gửi email/push hoặc tạo nhắc hàng loạt; không đổi trạng thái thông báo chỉ vì AI đã đọc. | “Đánh dấu các thông báo đã xem là đã đọc.” |
| **Cài đặt & hồ sơ** | Đổi giao diện, ngôn ngữ hoặc tiền tệ khi bạn yêu cầu; quản lý quyền đọc/ghi qua Cài đặt AI. | Không đổi email/mật khẩu; không bật quyền đọc nhật ký khóa hoặc quyền ghi nhạy cảm ngầm; sao lưu/khôi phục vẫn cần xác nhận riêng. | “Đổi giao diện sang tối và giữ quyền đọc dữ liệu hiện tại.” |

## 4. Luồng thao tác trong chat

1. **Nhận yêu cầu:** AI phân biệt “chỉ gợi ý” với “tạo/sửa/lưu”. Nếu thiếu dữ liệu bắt buộc, hỏi lại.
2. **Đề xuất có cấu trúc:** trả danh sách thao tác theo mục, ví dụ `task.create`, `task.add_steps`, `event.create`; không cho Gemini gọi SQL trực tiếp.
3. **Xem trước:** hiển thị nhóm Công việc/Lịch/Ghi chú…; cho sửa từng trường, chọn/bỏ chọn mục, xem cảnh báo trùng hoặc thiếu dữ liệu.
4. **Xác nhận:** chỉ khi bấm **Xác nhận & lưu**, ứng dụng gọi các hàm Supabase hiện có với phiên đăng nhập của bạn.
5. **Kết quả:** báo rõ đã lưu, đã bỏ qua vì trùng, hoặc thất bại; làm mới dữ liệu các trang liên quan. Thử lại không tạo bản sao.
6. **Lịch sử:** lưu trạng thái thao tác trong phiên chat; nếu cần lịch sử lâu dài, thêm nhật ký thao tác riêng, không lưu nội dung nhạy cảm không cần thiết.

### Ví dụ ưu tiên: kế hoạch ngày → công việc + lịch

Yêu cầu: “Lập kế hoạch hôm nay, tạo công việc chi tiết và đặt lịch; cho tôi xem trước.”

- AI đọc dữ liệu đã được cấp quyền: công việc chưa xong, hạn hôm nay/quá hạn, lịch hiện có và mục tiêu liên quan.
- Đề xuất tối đa 3–5 công việc ưu tiên, mỗi việc có bước nhỏ; đề xuất khung giờ chỉ khi có giờ phù hợp và không trùng.
- Xem trước nhóm **Công việc** và **Lịch** riêng; bạn có thể bỏ một việc, sửa giờ hoặc chỉ lưu công việc.
- Khi xác nhận, tạo công việc trước, sau đó tạo sự kiện liên kết nếu được chọn; nếu một phần lỗi, báo rõ phần đã lưu và không tạo lại khi thử lại.

## 5. Các giai đoạn đã triển khai

1. **Ưu tiên 1 — Chat tạo kế hoạch ngày:** hợp đồng thao tác có cấu trúc; xem trước/chọn/sửa/xác nhận; tạo công việc + bước nhỏ và sự kiện; kiểm tra trùng, chống lặp, làm mới Dashboard/Công việc/Lịch.
2. **Ưu tiên 2 — Ghi chú & phát triển bản thân:** tạo ghi chú; thêm mốc mục tiêu; tạo/sửa thói quen và hoạt động; ghi nhật ký khi bạn yêu cầu rõ.
3. **Ưu tiên 3 — Tài chính có kiểm soát:** tạo/sửa giao dịch, ngân sách, nợ, quỹ và danh mục đầu tư theo dữ liệu bạn nhập; dùng RPC cho quỹ/nợ; không giao dịch thực tế.
4. **Ưu tiên 4 — Hoàn thiện:** thông báo, cài đặt an toàn, lịch sử thao tác trong phiên, xử lý lỗi từng mục và kiểm thử tự động/luồng trình duyệt với dữ liệu giả lập.

## 6. Tiêu chí hoàn thành

- Chat có thể đề xuất và áp dụng công việc + lịch trong cùng một yêu cầu, sau xác nhận.
- Không có ghi dữ liệu khi người dùng chỉ hỏi/gợi ý, hủy xem trước, thiếu dữ liệu bắt buộc hoặc phiên đăng nhập hết hạn.
- Mỗi thao tác có ID ổn định; thử lại không tạo trùng; lỗi một mục không làm mất trạng thái các mục đã lưu.
- Không truy cập dữ liệu tài khoản khác; nhật ký khóa vẫn bị loại trừ khi chưa có quyền riêng; quyền đọc riêng không tự cấp quyền sửa.
- Có kiểm thử cho xác thực, schema, chống trùng, lịch trùng/lặp, tài chính/RPC, quyền riêng tư và giao diện mobile.

Tài liệu này mô tả phạm vi và các ranh giới an toàn. Nó không tự bật quyền ghi, không thay đổi dữ liệu cá nhân và không coi các thao tác chưa triển khai là đã hoạt động. Kiểm thử trình duyệt sử dụng dữ liệu giả lập; chưa kiểm chứng trực tiếp với Gemini hoặc Supabase thật.
