/**
 * Cloudflare Worker 反向代理：剥掉腾讯云 SCF 默认测试域网关注入的
 * `Content-Disposition: attachment`（openresty 覆盖式注入，应用层去不掉），
 * 让 melotopia 等按 JSON 处理响应的客户端不再误判"连接不可用"。
 *
 * 部署（Dashboard 免 CLI，约 2 分钟）：
 *   1. https://dash.cloudflare.com 注册/登录 → Workers & Pages → Create Worker
 *   2. 名字随意（如 ncm-api）→ Deploy → Edit code → 全选粘贴本文件 → Deploy
 *   3. 得到地址 https://<名字>.<你的子域>.workers.dev
 *   4. 验证：浏览器打开 https://<地址>/search?keywords=test
 *      应当"直接渲染 JSON"而不是弹下载，即为成功
 *
 * 客户端（melotopia）里把 API 地址换成该 workers.dev 地址即可；
 * 内地设备可继续直连原 SCF 域名（那边没有此问题），两边互不影响。
 *
 * 注意：本文件未提交 git（未经显性触发不 commit）。
 */

const UPSTREAM = 'https://1302542075-6gn69gazqr.ap-guangzhou.tencentscf.com'

// 不应透传给上游的 CF 注入头（会让上游看到错误的客户端信息或被拒）
const STRIP_REQUEST_HEADERS = new Set([
  'host',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-worker',
  'cf-trace-id',
  'cf-ew-via',
  'cdn-loop',
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-real-ip',
  'true-client-ip',
])

export default {
  async fetch(request) {
    const url = new URL(request.url)
    const upstreamUrl = UPSTREAM + url.pathname + url.search

    const headers = new Headers()
    for (const [k, v] of request.headers) {
      if (!STRIP_REQUEST_HEADERS.has(k.toLowerCase())) headers.set(k, v)
    }

    const init = {
      method: request.method,
      headers,
      redirect: 'follow',
    }
    if (!['GET', 'HEAD'].includes(request.method)) init.body = request.body

    let resp
    try {
      resp = await fetch(upstreamUrl, init)
    } catch (e) {
      return new Response(
        JSON.stringify({
          code: 502,
          message: 'upstream fetch failed',
          detail: String(e),
        }),
        {
          status: 502,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        },
      )
    }

    const outHeaders = new Headers(resp.headers)
    // 关键：剥掉下载头；同时删掉编码/长度头——new Response(resp.body) 是已解码流，
    // 保留会令长度与实际不符
    outHeaders.delete('content-disposition')
    outHeaders.delete('content-encoding')
    outHeaders.delete('content-length')
    outHeaders.set('access-control-expose-headers', '*')

    return new Response(resp.body, { status: resp.status, headers: outHeaders })
  },
}
