# Hướng dẫn thiết lập Supabase cho Life OS

## 📋 Tổng quan

Life OS hỗ trợ 2 chế độ lưu trữ:

| Chế độ | Mô tả | Ưu điểm | Nhược điểm |
|--------|-------|---------|------------|
| **Ngoại tuyến (LocalStorage)** | Dữ liệu lưu trong trình duyệt | Không cần cấu hình | Chỉ dùng trên 1 thiết bị |
| **Đám mây (Supabase)** | Dữ liệu lưu trên server | Đồng bộ đa thiết bị, bảo mật | Cần thiết lập Supabase |

## 🚀 Thiết lập Supabase (5 phút)

### Bước 1: Tạo project Supabase

1. Truy cập [supabase.com](https://supabase.com) và đăng nhập
2. Click **"New Project"**
3. Điền thông tin:
   - **Name**: `life-os` (hoặc tên bạn muốn)
   - **Database Password**: Tạo mật khẩu mạnh
   - **Region**: Chọn khu vực gần bạn nhất (ví dụ: Singapore)
4. Click **"Create new project"** và đợi 1-2 phút

### Bước 2: Thiết lập Database

1. Trong Supabase Dashboard, vào **SQL Editor**
2. Click **"New Query"**
3. Copy toàn bộ nội dung từ file `supabase-schema.sql` và chạy trong SQL Editor nếu đây là database mới.
4. Chạy tiếp `supabase/migrations/20261221000000_phase1_reliability.sql` để tạo lịch sử quỹ/nợ và các hàm giao dịch nguyên tử. Nếu database đã tồn tại, chỉ cần chạy các migration còn thiếu; có thể chạy lại an toàn.
5. Chạy `supabase/migrations/20261221010000_phase2_backup.sql` sau migration đợt 1 để bật xuất/nhập JSON trên Supabase. Nếu đã áp dụng trước đây, có thể chạy lại để loại quyền AI khỏi bản xuất.
6. Chạy `supabase/migrations/20261221020000_phase3_ai_event_links.sql` nếu database cũ chưa có cột liên kết công việc trong Lịch; migration này an toàn khi chạy lại.
7. Chạy `supabase/migrations/20261221030000_phase4_google_calendar.sql` để bật kết nối Google Calendar theo từng tài khoản; migration này an toàn khi chạy lại.
8. Chạy `supabase/migrations/20261221040000_phase5_google_calendar_edit.sql` sau đợt 4 để lưu quyền sửa và phiên bản sự kiện Google; migration này an toàn khi chạy lại. Kết nối cũ vẫn chỉ đọc cho đến khi người dùng cấp quyền lại.
9. Chạy `supabase/migrations/20261221050000_phase6_google_calendar_full_sync.sql` sau đợt 5 để đồng bộ nhiều lịch, lưu khách mời/địa điểm/nhắc nhở và phân biệt sự kiện Life OS đã đưa lên Google. Migration này an toàn khi chạy lại.
10. Nếu đã áp dụng đợt 6 trước khi có cột `end_date`, chạy `supabase/migrations/20261221060000_phase7_google_calendar_event_dates.sql` để sửa lỗi không lưu được sự kiện Google trên database cũ. Migration này an toàn khi chạy lại và giữ nguyên dữ liệu hiện có.
11. Click **"Run"** (hoặc Ctrl+Enter) cho từng file và đợi "Success".
12. Không chạy migration trực tiếp trên dữ liệu thật trước khi có bản sao lưu; nên kiểm tra trên project thử trước.

### Bước 3: Lấy API Keys

1. Vào **Settings** (biểu tượng bánh răng) > **API**
2. Copy các giá trị sau:
   - **Project URL**: `https://xxxxx.supabase.co`
   - **anon public key**: `eyJhbGciOiJIUzI1NiIs...`

### Bước 4: Cấu hình môi trường

1. Tạo file `.env` trong thư mục gốc dự án:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
```

2. Thay thế giá trị bằng URL và Key của bạn

### Bước 5: Khởi động lại ứng dụng

```bash
npm run dev
```

## 🌐 Triển khai Vercel

- Framework: **Vite**; lệnh build: `npm run build`; thư mục output: `dist`.
- Thiết lập `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` trong Vercel cho môi trường production/preview. Chỉ dùng anon/public key; không dùng service-role key trong frontend.
- `vercel.json` đã cấu hình fallback cho các route SPA và header bảo mật cơ bản. Favicon và metadata được build cùng ứng dụng.
- Nếu bật xác nhận email hoặc dùng **Quên mật khẩu?**, thêm URL production `/auth?reset=1` (và URL preview tương ứng nếu cần) vào Redirect URL của Supabase; Site URL vẫn là domain production. Email đặt lại mở trang đổi mật khẩu, không tự đăng nhập bằng mật khẩu mới.
- Migration đợt 1–7 không được tự động chạy khi deploy frontend. Hãy kiểm tra và áp dụng riêng theo quy trình đã được phê duyệt trước khi dùng lịch sử quỹ/nợ, xuất/nhập JSON, liên kết công việc–lịch hoặc Google Calendar trên database cũ.

## 📅 Google Calendar theo từng tài khoản (tùy chọn)

- Tích hợp chạy trực tiếp trong Life OS, không dùng connector Google Calendar của Arena. Mỗi tài khoản Life OS tự bấm **Kết nối Google Calendar** trong trang **Lịch** và chọn tài khoản Google riêng. OAuth dùng PKCE và state cookie ngắn hạn; token được mã hóa AES-256-GCM ở máy chủ và lưu theo `user_id` với RLS. API không trả token về trình duyệt.
- Tạo OAuth client loại **Web application** trong Google Cloud Console, bật Google Calendar API và thêm đúng URI callback: `https://<domain>/api/google-calendar/callback` (local: `http://localhost:5173/api/google-calendar/callback`). Nếu dùng preview, thêm URI preview tương ứng. Chỉ cần một OAuth client cho ứng dụng; không cần mỗi người dùng tạo client riêng.
- Đặt các biến server-only `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI` và `GOOGLE_CALENDAR_ENCRYPTION_KEY` trong Vercel hoặc `.env.local`. Tạo khóa mã hóa ngẫu nhiên bằng `openssl rand -hex 32`; không dùng tiền tố `VITE_`, không đưa secret vào chat hoặc mã nguồn. Không cần service-role key: API xác thực phiên Supabase và dùng RLS của chính tài khoản đó.
- Đồng bộ **tất cả lịch có quyền truy cập** của tài khoản Google (chính, phụ, chia sẻ), mặc định 90 ngày trước đến 365 ngày tới; tự đồng bộ khi mở trang Lịch, mỗi 60 giây khi trang đang mở và khi quay lại tab. Nút **Đồng bộ ngay** làm mới tất cả lịch; **Đồng bộ toàn bộ lịch sử** không giới hạn ngày nhưng mỗi lịch tối đa 5.000 sự kiện trong một lần đồng bộ để tránh quá tải. Có thể lọc lịch trên web, tìm kiếm trên Google và chọn lịch đích khi tạo/chuyển sự kiện. Giờ mặc định theo `Asia/Ho_Chi_Minh` và có thể dùng múi giờ của lịch Google.
- OAuth yêu cầu `openid`, `email`, `https://www.googleapis.com/auth/calendar.readonly` (danh sách lịch), `https://www.googleapis.com/auth/calendar.events` (sự kiện) và `https://www.googleapis.com/auth/calendar` (quản lý lịch). Trong Google Auth Platform → Data Access, thêm các scope tương ứng; nếu không thấy tên, nhập đúng URL đầy đủ. Kết nối cũ chỉ đọc hoặc chỉ sửa sự kiện cần bấm **Cấp quyền sửa**/**Cấp quyền quản lý lịch** để nâng cấp. Quyền thực tế của lịch chia sẻ vẫn do Google quyết định (chỉ xem, sửa, chủ lịch).
- Tạo sự kiện từ web chọn lịch Google để gửi trực tiếp; mặc định chọn lịch chính nếu có quyền. Mở sự kiện Google để sửa hoặc xóa; có thể sửa tiêu đề, ghi chú, địa điểm, thời gian/cả ngày, màu, khách mời, nhắc nhở, trạng thái bận/rảnh, quyền riêng tư, quyền khách, tệp đính kèm URL và Google Meet. Sự kiện lặp hỗ trợ lần này, toàn bộ chuỗi hoặc lần này và các lần sau; Google chỉ cho chuyển sự kiện đơn thông thường giữa lịch. Mặc định không gửi email khách; bật tùy chọn nếu muốn. Cập nhật chỉ gửi trường thay đổi và báo xung đột ETag nếu Google đã thay đổi từ nơi khác.
- Có thể tạo/đổi tên/xóa lịch phụ nếu là chủ lịch, bật/tắt hiển thị lịch trong Google, và đưa sự kiện Life OS hiện có lên lịch Google. Ngắt kết nối gỡ bản sao sự kiện nhập từ Google nhưng giữ sự kiện do Life OS tạo (gỡ liên kết), không xóa lịch Google. Sự kiện nhập từ Google không được đưa vào bản sao lưu; sự kiện Life OS tạo và đã đưa lên Google được sao lưu như sự kiện bản địa, không gồm mã Google/token.

## 🤖 Trợ lý AI Gemini (tùy chọn)

- Trang **Trợ lý AI** có trong menu và tại `/assistant`. Mặc định Gemini chỉ nhận nội dung bạn nhập và hướng dẫn AI bạn cấu hình. Nếu bạn bật **Cho phép AI đọc dữ liệu Life OS** trong chat hoặc **Cài đặt AI**, máy chủ xác minh quyền trong hồ sơ Supabase của tài khoản hiện tại và đọc dữ liệu của chính tài khoản đó khi bạn gửi tin nhắn; không dùng service-role key. Quyền không áp dụng cho các tài khoản khác, có thể tắt bất kỳ lúc nào, và không được khôi phục từ bản sao lưu. Chat giữ lịch sử và nội dung đang nhập trong phiên trình duyệt khi đổi trang hoặc tab; chỉ nút **Cuộc trò chuyện mới** xóa cuộc trò chuyện. Lịch sử không được lưu trong Supabase. Khi yêu cầu tạo/sửa hoặc lập kế hoạch hôm nay, chat có thể trả bản xem trước chỉnh sửa được để tạo công việc và bước nhỏ, lịch có/không có giờ, ghi chú, mục tiêu/thói quen/hoạt động, hoặc các nhóm nhạy cảm đã bật. AI không tự lưu; bạn chọn mục và bấm xác nhận. Tài chính chỉ ghi dữ liệu Life OS qua RPC hiện có; không thực hiện chuyển tiền/thanh toán bên ngoài. Báo cáo chỉ đọc; không hỗ trợ xóa hàng loạt, đổi mật khẩu hay gửi email/push bên ngoài.
- Các trang **Ghi chú, Công việc, Lịch, Giao dịch, Ngân sách/Nợ, Quỹ, Đầu tư, Báo cáo, Phát triển bản thân, Dashboard và Nhật ký** có nút **Hỏi AI**. Dữ liệu nguồn mặc định không được chọn; chỉ phạm vi/đoạn bạn chọn và xác nhận gửi mới tới Gemini. Ghi chú có thể chọn đoạn để tóm tắt hoặc đề xuất công việc; công việc có thể chia bước nhỏ; Lịch kiểm tra trùng bằng mã ứng dụng (bao gồm lịch lặp và bước nhỏ có giờ) trước khi lưu. Kết quả có thể được sửa hoặc bỏ chọn; công việc, bước, mốc, thói quen và danh mục đầu tiên có thể được chọn sẵn để tiết kiệm thao tác, nhưng chỉ lưu khi bạn bấm nút xác nhận. Khung giờ lịch vẫn cần chọn thủ công; thử lại dùng ID ổn định hoặc bỏ qua mục đã có để tránh tạo trùng.
- Nút Hỏi AI ở trang Tài chính chỉ giải thích dữ liệu đã chọn; gợi ý danh mục chỉ áp dụng vào biểu mẫu giao dịch sau xác nhận, không tự lưu giao dịch. Trong chat, khi bật quyền ghi tài chính, bạn có thể yêu cầu ghi giao dịch, ngân sách, nợ, quỹ hoặc đầu tư và xác nhận riêng; không có chuyển tiền thực tế. Kịch bản tiết kiệm/trả nợ được tính trong ứng dụng (ước tính 30 ngày/tháng, không tính lãi/phí); AI chỉ giải thích. Đầu tư chỉ giải thích dữ liệu người dùng nhập, không khuyến nghị mua/bán hoặc giao dịch. Nút Hỏi AI ở Nhật ký chỉ xử lý đoạn được chọn và vẫn không gửi nhật ký khóa. Trong chat, nhật ký khóa chỉ được gửi nếu bạn bật riêng **Bao gồm nhật ký khóa** trong Cài đặt AI; mặc định chỉ nhật ký không khóa được gửi.
- Trang **Cài đặt AI** tại `/assistant/settings` (cũng có trong menu và trong Cài đặt chung) cho phép chọn model Gemini, giọng điệu, độ dài, ngôn ngữ, mức suy luận, hỏi thêm khi thiếu dữ liệu, ưu tiên bước hành động và hướng dẫn riêng tối đa 1.000 ký tự. Tùy chọn được lưu trong `profiles.settings.ai` của tài khoản Supabase và áp dụng cho tin nhắn mới. Quyền đọc lưu riêng ở `profiles.settings.aiDataAccess` (`off`, `all`, `all_including_locked`). Quyền ghi độc lập ở `profiles.settings.aiWriteAccess`: công việc, lịch, ghi chú và phát triển bản thân mặc định bật; nhật ký, tài chính, thông báo, cài đặt an toàn và sửa nhật ký khóa mặc định tắt. Quyền ghi vẫn yêu cầu xem trước, chọn mục và bấm xác nhận; sửa/xóa nhật ký khóa cần đồng thời bật quyền đọc khóa. Nếu dùng tính năng sao lưu đám mây, áp dụng migration đợt 2 để khôi phục tùy chọn cùng hồ sơ; quyền đọc/ghi không được xuất hoặc nhập lại từ bản sao lưu để tránh bật lại ngoài ý muốn. Không nhập khóa API, mật khẩu hoặc dữ liệu nhạy cảm vào hướng dẫn riêng.
- Tạo khóa Gemini tại [Google AI Studio](https://aistudio.google.com/apikey), rồi thiết lập `GEMINI_API_KEY` ở **Vercel → Project Settings → Environment Variables** cho môi trường cần dùng. Chọn **Sensitive/Encrypted**, bật **Production** (và **Preview** nếu cần), lưu rồi **Redeploy** bản production mới nhất. Đây là khóa bí mật chỉ ở máy chủ: không dùng tiền tố `VITE_`, không đưa vào mã nguồn hoặc chat. Không dùng biến `AI_API_KEY` hoặc khóa OpenAI cho cấu hình Gemini.
- Mặc định hệ thống dùng model độ trễ thấp `gemini-3.5-flash-lite` và endpoint Gemini gốc `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`; không cần khóa hoặc SDK OpenAI. Quản trị viên có thể đặt `AI_MODEL` làm mặc định hệ thống; người dùng có thể chọn model riêng trong Cài đặt AI. Nếu mặc định hệ thống là `gemini-3.8-flash` và model đó timeout hoặc tạm lỗi, ứng dụng tự thử `gemini-3.5-flash-lite`; nếu người dùng chủ động chọn model cụ thể, ứng dụng không âm thầm đổi model. `AI_API_URL` chỉ cần khi dùng proxy Gemini HTTPS đáng tin cậy; không dùng endpoint OpenAI. Xem [danh sách model Gemini](https://ai.google.dev/gemini-api/docs/models), [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) và [generateContent](https://ai.google.dev/api/generate-content/generate-content).
- API kiểm tra phiên Supabase trước khi gọi Gemini; ở Vercel có thể dùng `SUPABASE_URL` và `SUPABASE_ANON_KEY` (server) hoặc tái sử dụng `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` đã cấu hình. Chỉ dùng anon/public key, không dùng service-role key.
- Với phát triển cục bộ, đặt các biến trên vào `.env.local` (đã được Git ignore), sau đó chạy `npm run dev`. API cùng origin có sẵn tại `/api/ai-chat` trong Vite; trong production Vercel dùng file `api/ai-chat.ts`. Nếu không có khóa, giao diện vẫn hoạt động và hiển thị trạng thái chưa cấu hình; không có phản hồi AI giả.
- Chat không giới hạn số tin nhắn hoặc số ký tự/tin; toàn bộ lịch sử trong phiên được gửi tới Gemini, không tự cắt 12 tin cuối. Nếu vượt ngữ cảnh của model, API báo rõ để bạn mở cuộc trò chuyện mới hoặc chọn model có ngữ cảnh lớn hơn. Action theo trang vẫn có tối đa 4.000 ký tự nội dung, 500 ký tự hướng dẫn, 20 mục dữ liệu được chọn và tổng dữ liệu tối đa 9.000 ký tự. Khi được cho phép, chat đọc các nhóm dữ liệu hiện có theo tài khoản (không giới hạn 30 ngày), ưu tiên dữ liệu liên quan và gần đây, tổng hợp giao dịch theo loại/danh mục và giới hạn chi tiết gửi tới Gemini; giao diện báo nếu dữ liệu bị rút gọn. Mỗi nhóm đọc tối đa 10.000 bản ghi và tổng thời gian đọc tối đa 8 giây; nếu không thể đọc an toàn, không gọi Gemini. Không gửi email, mật khẩu hoặc khóa API từ hồ sơ/xác thực, đường dẫn trong các trường đính kèm/âm thanh, hoặc dữ liệu tài khoản khác. Lịch sử quỹ/nợ là tùy chọn nếu database chưa có migration đợt 1. Giới hạn vận chuyển an toàn là 4 MiB/request (dưới giới hạn hạ tầng Vercel); vẫn giới hạn 15 yêu cầu/phút/tài khoản trên mỗi instance để chống lạm dụng (bộ đếm trong bộ nhớ, không phải quota toàn hệ thống). API không trả về khóa hoặc lỗi chi tiết từ nhà cung cấp. Kiểm tra quota và chi phí Gemini trước khi bật cho nhiều người dùng.
- `GET /api/ai-chat` chỉ xác nhận khóa có trong môi trường và trả model mặc định; nó không gọi Gemini và không chứng minh dự án có quyền tạo nội dung. `GET /api/ai-chat?diagnostic=1` trả `model` và kiểm tra metadata model qua Google (không tạo nội dung, không gửi dữ liệu người dùng, có cache 60 giây; `generationTested:false`); thêm `&model=gemini-...` để kiểm tra model người dùng chọn. Google có thể vẫn từ chối yêu cầu tạo nội dung nếu dự án chưa xác minh, chưa đủ quyền hoặc hết quota. Không dùng endpoint chẩn đoán với proxy tùy chỉnh; nó chỉ kiểm tra Google trực tiếp.
- Mỗi lần gọi Gemini có tối đa 20 giây (bao gồm đọc phản hồi), thử lại tối đa một lần khi lỗi tạm thời; Supabase xác thực tối đa 10 giây và trình duyệt chờ tối đa 55 giây. Nếu giao diện báo HTTP 404/HTML, kiểm tra route `/api/ai-chat` và deployment production mới nhất; nếu báo HTTP 401/403 của route, kiểm tra bảo vệ deployment Vercel. Mã `AI_NETWORK_ERROR`/`AI_TIMEOUT` cho biết máy chủ không kết nối được hoặc Google không phản hồi kịp; `AI_PROJECT_VERIFICATION`, `AI_PROJECT_ACCESS`, `AI_SERVICE_DISABLED` và `AI_BILLING_REQUIRED` chỉ ra trạng thái dự án Google, không nhất thiết là khóa bị sai. Nếu API trả JSON `configured:false`, route hoạt động nhưng deployment chưa có `GEMINI_API_KEY` trong môi trường Production.

## ✅ Kiểm tra

Khi mở ứng dụng, bạn sẽ thấy:
- Badge **"☁️ Chế độ đám mây (Supabase)"** màu xanh lá ở trang đăng nhập

Nếu vẫn thấy badge **"💾 Chế độ ngoại tuyến"** màu vàng:
- Kiểm tra file `.env` đã được tạo đúng chưa
- Kiểm tra URL và Key có chính xác không
- Khởi động lại server (`npm run dev`)

## 🔒 Bảo mật (Row Level Security)

Life OS sử dụng Row Level Security (RLS) của Supabase:

- ✅ Mỗi người dùng chỉ thấy dữ liệu của mình
- ✅ Không thể truy cập dữ liệu người khác
- ✅ Xóa dữ liệu chỉ ảnh hưởng đến tài khoản của mình

## 📱 Tính năng đồng bộ đa thiết bị

Sau khi thiết lập Supabase:
1. Đăng ký tài khoản trên thiết bị A
2. Xác nhận email (nếu được yêu cầu)
3. Đăng nhập trên thiết bị B với cùng tài khoản
4. Tất cả dữ liệu sẽ được đồng bộ tự động!

## ❓ Câu hỏi thường gặp

### Q: Tôi có thể dùng cả 2 chế độ không?
**A:** Không. Ứng dụng tự động chọn chế độ dựa trên việc có cấu hình Supabase hay không.

### Q: Dữ liệu cũ từ LocalStorage có được chuyển sang Supabase không?
**A:** Không tự động. Sau khi cấu hình Supabase và chạy migration đợt 2, dùng **Cài đặt → Dữ liệu → Nhập dữ liệu** để chọn tệp JSON cũ (`app_*`) hoặc tệp JSON Life OS mới. Xem trước, rồi xác nhận. Các bản ghi có cùng ID trong tài khoản hiện tại được bỏ qua; ID đã thuộc tài khoản khác bị từ chối để bảo vệ dữ liệu. Danh sách tài khoản toàn cục (`app_users`), email và mật khẩu không được nhập.

### Q: Sao lưu và khôi phục trên Supabase hoạt động thế nào?
**A:** **Cài đặt → Dữ liệu → Xuất dữ liệu (JSON)** tải toàn bộ dữ liệu của tài khoản hiện tại, không giới hạn 30 ngày, gồm lịch sử quỹ/nợ và hồ sơ/cài đặt (không gồm email, mật khẩu hoặc danh sách tài khoản). **Nhập dữ liệu** kiểm tra tệp tối đa 10 MB/20.000 bản ghi, hiển thị số lượng và chỉ thêm bản ghi mới sau khi bạn xác nhận. Nhập lặp lại không tạo bản sao; mọi thay đổi được rollback nếu có lỗi. Hồ sơ/cài đặt chỉ được khôi phục khi bạn chọn ô tương ứng. Đường dẫn đính kèm/âm thanh được lưu trong JSON nhưng tệp gốc không được tải kèm. Đây là tệp JSON thủ công, không tự động sao lưu lên Google Drive.

### Q: Email xác nhận không nhận được?
**A:** Kiểm tra thư mục Spam. Hoặc vào Supabase Dashboard > Authentication > Users để xác nhận thủ công.

### Q: Làm sao để tắt chế độ Supabase?
**A:** Xóa file `.env` hoặc bỏ trống các giá trị `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY`.

## 🆘 Hỗ trợ

Nếu gặp vấn đề, hãy kiểm tra:
1. Console của trình duyệt (F12 > Console) để xem lỗi
2. Supabase Dashboard > Database > Tables để xem dữ liệu
3. Supabase Dashboard > Authentication > Users để xem người dùng
