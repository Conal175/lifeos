export function getErrorMessage(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object') {
    const details = error as { code?: string; message?: string; details?: string };
    if (details.code === 'PGRST202' || details.code === 'PGRST204' || details.code === 'PGRST205' || details.code === '42703' || details.code === '42P01') {
      const detail = details.message ? ` (${details.code}: ${details.message})` : ` (${details.code})`;
      return `Cơ sở dữ liệu chưa được cập nhật. Vui lòng áp dụng migration đợt 1 cho Supabase rồi thử lại.${detail}`;
    }
    if (details.code === '42501') return 'Bạn không có quyền thực hiện thao tác này.';
    if (details.code === '23505') return 'Dữ liệu này đã tồn tại hoặc đã được lưu trước đó.';
    if (details.code === '23514') return 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại số tiền hoặc thông tin đã nhập.';
    if (details.message === 'SUPABASE_NOT_CONFIGURED') return 'Chưa cấu hình kết nối Supabase.';
    if (details.message && /failed to fetch|networkerror|fetch failed|network request failed/i.test(details.message)) {
      return 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại; dữ liệu bạn đang nhập vẫn được giữ.';
    }
    if (details.message) return details.message;
    if (details.details) return details.details;
  }
  return 'Đã xảy ra lỗi. Vui lòng thử lại.';
}
