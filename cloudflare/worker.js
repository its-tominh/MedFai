// Đường vào MedFai qua Cloudflare, cho mạng di động không tới được máy chủ Vercel một cách ổn định.
// Cloudflare tự gửi các tệp của frontend/. Mã này chỉ chạy cho API và mô hình 3D (wrangler.jsonc), và chuyển chúng tới Vercel.
// Cloudflare không nén .glb, còn Vercel nén được khoảng 3 lần: lấy bản đã nén của Vercel rồi giữ ở Cloudflare.
const isModel = (url) => url.pathname.endsWith('.glb') && url.searchParams.has('v');

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/') && !isModel(url)) return env.ASSETS.fetch(request);

    const headers = new Headers(request.headers);
    // Xoá trước, để người dùng không tự khai địa chỉ của mình.
    headers.delete('x-medfai-client-ip');
    headers.delete('x-medfai-proxy');
    if (env.PROXY_SECRET) {
      headers.set('x-medfai-proxy', env.PROXY_SECRET);
      headers.set('x-medfai-client-ip', request.headers.get('cf-connecting-ip') || '');
    }
    try {
      const forwarded = new Request(new URL(url.pathname + url.search, env.ORIGIN), new Request(request, { headers, redirect: 'manual' }));
      return await fetch(forwarded, isModel(url) ? { cf: { cacheEverything: true } } : undefined);
    } catch (err) {
      console.error('[worker]', err.message);
      return Response.json({ error: 'Không kết nối được tới máy chủ. Vui lòng thử lại.' }, { status: 502 });
    }
  },
};
