// Địa chỉ thứ hai của MedFai trên Cloudflare, cho mạng di động không tới được máy chủ Vercel một cách ổn định:
// điện thoại nối tới Cloudflare ở gần, Cloudflare lấy trang từ Vercel. Không giữ bản sao nào nên luôn giống bản trên Vercel.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith('/api/');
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
      // Cloudflare tự lưu đệm theo đuôi tệp, kể cả .csv: API có dữ liệu riêng nên cấm hẳn. Tệp tĩnh thì theo Cache-Control của máy chủ.
      return await fetch(forwarded, isApi ? { cache: 'no-store' } : { cf: { cacheEverything: true } });
    } catch (err) {
      console.error('[worker]', err.message);
      const error = 'Không kết nối được tới máy chủ. Vui lòng thử lại.';
      return isApi ? Response.json({ error }, { status: 502 })
        : new Response(error, { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  },
};
