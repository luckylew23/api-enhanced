const logger = require('./logger')
const fs = require('fs')
const path = require('path')

// IP地址转换函数
function ipToInt(ip) {
  const parts = ip.split('.').map(Number)
  const a = (parts[0] << 24) >>> 0
  const b = parts[1] << 16
  const c = parts[2] << 8
  const d = parts[3]
  return a + b + c + d
}

function intToIp(int) {
  return [
    (int >>> 24) & 0xff,
    (int >>> 16) & 0xff,
    (int >>> 8) & 0xff,
    int & 0xff,
  ].join('.')
}

// 解析CIDR格式的IP段
function parseCIDR(cidr) {
  const [ipStr, prefixLengthStr] = cidr.split('/')
  const prefixLength = parseInt(prefixLengthStr, 10)

  const ipInt = ipToInt(ipStr)
  const mask = (0xffffffff << (32 - prefixLength)) >>> 0
  const start = (ipInt & mask) >>> 0
  const end = (start | (~mask >>> 0)) >>> 0
  const count = end - start + 1

  return { start, end, count, cidr }
}

// 从china_ip_ranges.txt加载中国IP段（CIDR格式）
const chinaIPRanges = (function loadChinaIPRanges() {
  try {
    const filePath = path.join(__dirname, '../data/china_ip_ranges.txt')
    const content = fs.readFileSync(filePath, 'utf-8')
    const lines = content
      .split('\n')
      .filter((line) => line.trim() && !line.startsWith('#'))

    const arr = []
    let total = 0

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()
      if (!line) continue

      const range = parseCIDR(line)
      arr.push(range)
      total += range.count
    }

    // 按IP段大小排序，提高随机选择效率
    arr.sort((a, b) => b.count - a.count)

    // attach total for convenience
    arr.totalCount = total

    // logger.info(
    //   `Loaded ${arr.length} Chinese IP ranges from china_ip_ranges.txt, total ${total} IPs`,
    // )
    return arr
  } catch (error) {
    logger.error('Failed to load china_ip_ranges.txt:', error.message)
    // 返回空数组，generateRandomChineseIP会使用兜底逻辑
    return { totalCount: 0 }
  }
})()
const floor = Math.floor
const random = Math.random
const keys = Object.keys

// 预编译encodeURIComponent以减少查找开销
const encode = encodeURIComponent

// ===================== 解灰增强 =====================
// 通用外链（music.163.com/song/media/outer/url）是网易云对未付费/试听歌下发的
// “假解灰”链接，VIP 歌通常播不了。解灰时应视为无效，继续尝试下一个真源。
const FAKE_UNBLOCK_URL_MARK = 'music.163.com/song/media/outer/url'

// 替代音源拿不到完整曲时，会下发几秒~十几秒的"提示音"文件：
//   "酷我音乐"、"请在酷我音乐 APP 内播放"、"未登录"、"需开通会员后畅听"…
// 客户端表现为刚开播就念播报。统一特征：URL rid 固定，且文件极短/极小。
// 2026-12-31 实测（ENABLE_FLAC=false）：
//   kuwo   M5000004Gmy54cGDqK.mp3  size=185336  br=128000  ≈11.6s  ← 提示音
//   bodian M800002oNoGe3tMWG6.mp3  size=8829613 br=320000  ≈220s   ← 整曲
const VOICE_PROMPT_URL_MARKS = ['M5000004Gmy54cGDqK']
const MIN_FULL_SONG_BYTES = 600 * 1024
const MIN_FULL_SONG_SECONDS = 45

// 解灰音源遍历顺序：unm 置首（2026-11-17 逐源实测：其余第三方 API 当前全部
// 拿不到歌，白等 ~4.2s 才轮到 unm；unm 背后 bodian/kuwo 命中率最佳）。
// 其余源保留作备胎（unm 偶发失效或对方恢复时可兜底），死源单轮通常 <1.5s 且
// 单源异常不中断遍历。不再包含 'bugpk'——解灰包 modules 中并无该模块（幻影条目）。
const UNBLOCK_SOURCE_ORDER = [
  'unm',
  'byfuns',
  'ddyr',
  'gdmusic',
  'msls',
  'oi',
  'qijieya',
]

// UNM 内部用 `if (process.env.X)` 判断开关，任何非空字符串都为真——
// 因此 `SELECT_MAX_BR=false` / `FOLLOW_SOURCE_ORDER=false` 会被误判成开启。
// SELECT_MAX_BR 模式要等全部音源返回再挑最高码率，实测把单曲解灰从
// ~180ms 拖到 ~5.2s（线上 5s+ 的元凶之一）。这里按常见假值写法归一化。
for (const key of ['SELECT_MAX_BR', 'FOLLOW_SOURCE_ORDER']) {
  const raw = process.env[key]
  if (
    typeof raw === 'string' &&
    ['false', '0', 'no', 'off', ''].includes(raw.trim().toLowerCase())
  ) {
    delete process.env[key]
  }
}

// unm 音源内部的 UNM provider 顺序与范围（沿用此前实测确定的结果）：
//   kuwo > bodian > pyncmd > bilivideo 命中率与响应最佳，其余作兜底。
// 不含 youtube / youtubedl（部署地域访问不通）。
// 2026-12-16 注释掉 pyncmd 与 joox（两首灰歌实测全部 FAIL，纯拖时间）：
//   pyncmd 挂 10.8s/11.5s 后返回空 url（{"url":"","br":0}，gdstudio 接口无新地址）；
//   joox 旧接口 api-jooxtt.sanook.com 已死（HTTP 000），稳定吃满超时。
//   等上游有新进展（server 0.29.0 的新 joox 搜索接口）再评估恢复。
// 顺序有讲究：bodian 在 kuwo 前——SELECT_MAX_BR 的 reduce 在 br 相同时保留
// 靠前者；bodian 同 br 会给整曲文件，而 kuwo 对未收录歌曲会返回 11s 试听
// （M5000004Gmy54cGDqK 等，带"酷我音乐语音提示"），bodian 在前可避免播报。
// 这是第一道防线；第二道是 matchByUnmProviders 的 size/br 提示音过滤 + 换源，
// 拦掉 bodian/其他源偶尔下发的"未登录"等短提示音。
const UNM_PROVIDERS = [
  'bodian',
  'kuwo',
  // 'pyncmd', // 2026-12-16 注释：只返回空 url，挂 10s+ 拖慢
  'bilivideo',
  'kugou',
  'migu',
  'qq',
  // 'joox', // 2026-12-16 注释：旧接口已死，稳定吃满超时
  'bilibili',
]

// 判断是否为“假解灰”通用外链
function isFakeUnblockUrl(url) {
  return typeof url === 'string' && url.includes(FAKE_UNBLOCK_URL_MARK)
}

// URL 命中的已知语音提示/试听片段 rid
function isVoicePromptUrl(url) {
  return (
    typeof url === 'string' &&
    VOICE_PROMPT_URL_MARKS.some((mark) => url.includes(mark))
  )
}

// 判定解灰结果是否为"语音提示/试听片段"。无体积信息时不误杀（放行）。
// audio 可为 UNM 的 audioData（{url,size,br,source}）或解灰包的 result.data。
function isVoicePromptAudio(audio) {
  if (!audio || typeof audio !== 'object') return false
  const url = audio.url || (audio.data && audio.data.url)
  if (isVoicePromptUrl(url)) return true
  const size = Number(audio.size || (audio.data && audio.data.size) || 0)
  const br = Number(audio.br || (audio.data && audio.data.br) || 0)
  if (!(size > 0)) return false
  if (size < MIN_FULL_SONG_BYTES) return true
  if (br > 0 && (size * 8) / br < MIN_FULL_SONG_SECONDS) return true
  return false
}

// 解灰包的 matchID 只返回 url，没有 size/br。用一次 Range 探测拿文件总大小，
// 短音频（提示音）直接丢弃。探测失败/拿不到长度时返回 0（不误杀）。
async function probeUnblockSize(url) {
  if (typeof url !== 'string' || isVoicePromptUrl(url)) return 0
  try {
    const axios = require('axios')
    const res = await axios.get(url, {
      headers: { range: 'bytes=0-0', 'accept-encoding': 'identity' },
      responseType: 'stream',
      timeout: 3000,
      maxRedirects: 3,
      validateStatus: () => true,
    })
    const cr = res.headers && res.headers['content-range']
    const cl = res.headers && res.headers['content-length']
    const total = Number(cr ? String(cr).split('/').pop() : cl)
    if (res.data && typeof res.data.destroy === 'function') res.data.destroy()
    return Number.isFinite(total) && total > 0 ? total : 0
  } catch (error) {
    return 0
  }
}

// 部分音源（oi / byfuns / ddyr 等）返回 http:// 明文链接。若播放器运行在 HTTPS 页面，
// 浏览器混合内容策略会拦截 http 音频，表现为“播放资源获取失败”。
// 统一升级为 https（126.net 两种协议 token 通用，已实测 https 可正常回源）。
function toHttpsUrl(url) {
  return typeof url === 'string' ? url.replace(/^http:\/\//i, 'https://') : url
}

// 校验单次解灰结果是否为可用真源；可用则顺带把 url 升级为 https，否则返回 null。
// matchID 各音源没有 size/br，补一次 Range 探测挡掉"未登录/酷我音乐"之类短提示音。
async function normalizeUnblockResult(result) {
  if (!result || result.code !== 200 || !result.data || !result.data.url) {
    return null
  }
  if (isFakeUnblockUrl(result.data.url) || isVoicePromptUrl(result.data.url)) {
    return null
  }
  const size = await probeUnblockSize(result.data.url)
  if (size > 0 && size < MIN_FULL_SONG_BYTES) {
    logger.warn('Unblock voice prompt skipped:', result.data.url)
    return null
  }
  return {
    ...result,
    data: { ...result.data, url: toHttpsUrl(result.data.url) },
  }
}

// 从解灰包自身的依赖树里解析 UNM server，用于按指定 provider 顺序解灰。
// 走解灰包的路径解析（该依赖由解灰包声明），因此无需为本项目新增依赖；
// 解析失败时返回 null，unm 音源自动退回解灰包自带实现。
let unmMatchCache
function getUnmMatch() {
  if (unmMatchCache !== undefined) return unmMatchCache
  try {
    const utilsEntry =
      require.resolve('@neteasecloudmusicapienhanced/unblockmusic-utils')
    const unmEntry = require.resolve('@unblockneteasemusic/server', {
      paths: [path.dirname(utilsEntry)],
    })
    unmMatchCache = require(unmEntry)
  } catch (error) {
    logger.error(
      'Load UNM server failed, fallback to bundled unm source:',
      error.message,
    )
    unmMatchCache = null
  }
  return unmMatchCache
}

// 按 UNM_PROVIDERS 指定的顺序解灰；命中语音提示/试听片段时跳过该源继续找。
// 两阶段：先整组调一次（find(id) 只请求一次网易详情，最快）；整组结果若是
// 提示音，再并行补试其余 provider——FOLLOW_SOURCE_ORDER 会短路在第一个"成功"
// 的源上，靠整组调用换不了源，必须拆开重试。find 结果已被 UNM 缓存，补试不
// 会重复请求网易详情。
async function matchByUnmProviders(id) {
  const match = getUnmMatch()
  if (!match) return null

  const pick = (response) => {
    if (!response || !response.url || isFakeUnblockUrl(response.url))
      return null
    const audio = { ...response, url: toHttpsUrl(response.url) }
    if (isVoicePromptAudio(audio)) {
      logger.warn('UNM voice prompt skipped:', audio.source, audio.url)
      return null
    }
    return {
      code: 200,
      message: 'success',
      data: {
        url: audio.url,
        source: 'unm',
        provider: audio.source,
        br: audio.br,
        size: audio.size,
      },
    }
  }

  let skipped = null
  try {
    const response = await match(id, UNM_PROVIDERS)
    const hit = pick(response)
    if (hit) return hit
    // 整组"成功"但给的是提示音：记下该源，补试时跳过
    if (response) skipped = response.source
  } catch (error) {
    // 整组全失败（所有源都没命中）：没必要再逐个重试
    logger.error(
      'UNM provider match failed:',
      (error && error.message) || error,
    )
    return null
  }

  const rest = UNM_PROVIDERS.filter((provider) => provider !== skipped)
  // 全部并发发起，但按 UNM_PROVIDERS 优先级依次取结果：既不让低优先级源
  // 抢答，也不必等最慢的失败源跑满超时。
  const pending = rest.map((provider) =>
    match(id, [provider]).catch(() => null),
  )
  for (let i = 0, len = pending.length; i < len; i++) {
    const hit = pick(await pending[i])
    if (hit) return hit
  }
  return null
}

// unm 的 FLAC 直链（kuwo/bodian 的 F000*.flac、官方 .flac）无播报、码率最高，
// 可直接采用；其余（M500/M800 试听、mp3）带播报或码率低，值得先试 qishui。
function isCleanFlac(url) {
  return (
    typeof url === 'string' && (/\.flac($|\?)/i.test(url) || /F000/i.test(url))
  )
}

// qishui 解灰封装：开关 ENABLE_QISHUI（默认开）+ 异常静默降级。
// 需要 opts.request 才能拿到网易歌名/歌手做匹配，缺省直接跳过。
async function matchQishui(id, opts) {
  if (process.env.ENABLE_QISHUI === 'false') return null
  if (!opts || typeof opts.request !== 'function') return null
  try {
    const { qishuiMatch } = require('./qishui')
    return await qishuiMatch(id, opts.query, opts.request)
  } catch (error) {
    logger.error('Qishui unblock failed:', error && error.message)
    return null
  }
}

/**
 * 解灰匹配（在解灰包 matchID 之上增加：假成功外链过滤、http→https 升级、UNM provider 顺序）
 * @param {Function} matchID 解灰包的 matchID 函数，由调用方注入（本文件不直接依赖解灰包）
 * @param {string} id 歌曲 id
 * @param {string} [source] 显式指定音源；不传则按 UNBLOCK_SOURCE_ORDER 依次尝试
 * @returns {Promise<{code:number,message:string,data:object|null}>} 与 matchID 同构的结果
 */
async function unblockMatch(matchID, id, source, opts) {
  // 云盘优先（ENABLE_CLOUD_UNBLOCK=true 且传入 query/request 时启用）：
  // 命中返回官方 CDN 直链，未命中透明落到下面的第三方池。
  if (!source && opts && opts.query && typeof opts.request === 'function') {
    try {
      const { cloudMatch } = require('./cloudUnblock')
      const viaCloud = await cloudMatch(id, opts.query, opts.request)
      if (viaCloud) return viaCloud
    } catch (error) {
      logger.error('Cloud unblock layer failed:', error && error.message)
    }
  }

  // 显式指定音源时只试该音源，保持 /song/url/match?source=xxx 的既有语义
  if (source) {
    if (source === 'qishui') {
      const viaQishui = await matchQishui(id, opts)
      return (
        viaQishui || {
          code: 500,
          message: 'No available source found from qishui',
          data: null,
        }
      )
    }
    if (source === 'unm') {
      const viaUnm = await matchByUnmProviders(id)
      if (viaUnm) return viaUnm
    }
    const only = await normalizeUnblockResult(await matchID(id, source))
    return (
      only || {
        code: 500,
        message: `No available source found from ${source}`,
        data: null,
      }
    )
  }

  // unm 置首（2026-11-17 逐源实测：其余第三方 API 当前全部拿不到歌）。
  // unm 拿到真 FLAC（无播报）直接采用；拿到试听/低码率（带播报）时优先试
  // qishui（完整曲、无播报），qishui 未命中再回退 unm 结果。
  let viaUnm = null
  try {
    viaUnm = await matchByUnmProviders(id)
  } catch (error) {
    logger.error('UNM provider match failed:', error && error.message)
  }
  if (viaUnm) {
    if (isCleanFlac(viaUnm.data && viaUnm.data.url)) return viaUnm
    const viaQishui = await matchQishui(id, opts)
    if (viaQishui) return viaQishui
    return viaUnm
  }
  const viaQishui = await matchQishui(id, opts)
  if (viaQishui) return viaQishui

  for (let i = 0, len = UNBLOCK_SOURCE_ORDER.length; i < len; i++) {
    const name = UNBLOCK_SOURCE_ORDER[i]
    // unm 已在上面单独处理；qishui 由 matchQishui 兜底调用
    if (name === 'unm') continue
    try {
      const hit = await normalizeUnblockResult(await matchID(id, name))
      if (hit) return hit
    } catch (error) {
      // 单个音源异常（超时 / 上游返回错误页）不应中断整轮遍历，继续试下一个
      logger.error(`Unblock source ${name} error:`, error.message)
    }
  }

  // 兜底：若解灰包升级后音源模块改名，上面的静态顺序会全部落空，
  // 此时回退到解灰包自身的默认遍历，保证功能不因模块改名而整体失效。
  const fallback = await normalizeUnblockResult(await matchID(id))
  return (
    fallback || { code: 500, message: 'No available source found', data: null }
  )
}

module.exports = {
  isFakeUnblockUrl,
  isVoicePromptUrl,
  isVoicePromptAudio,
  probeUnblockSize,
  toHttpsUrl,
  unblockMatch,

  toBoolean(val) {
    if (typeof val === 'boolean') return val
    if (val === '') return val
    return val === 'true' || val == '1'
  },

  cookieToJson(cookie) {
    if (!cookie) return {}
    let cookieArr = cookie.split(';')
    let obj = {}

    // 优化：使用for循环替代forEach，性能更好
    for (let i = 0, len = cookieArr.length; i < len; i++) {
      let item = cookieArr[i]
      let separator = item.indexOf('=')
      // 只按第一个等号拆分，保留 Cookie 值中的等号
      if (separator > 0) {
        obj[item.slice(0, separator).trim()] = item.slice(separator + 1).trim()
      }
    }
    return obj
  },

  hasCookie(cookie) {
    if (typeof cookie === 'string') return cookie.length > 0
    return (
      cookie !== null &&
      typeof cookie === 'object' &&
      Object.keys(cookie).length > 0
    )
  },

  getCookieHeader(headers) {
    if (!headers || typeof headers !== 'object') return ''

    if (typeof headers.get === 'function') {
      const cookie = headers.get('cookie')
      if (typeof cookie === 'string') return cookie
    }

    const headerName = Object.keys(headers).find(
      (name) => name.toLowerCase() === 'cookie',
    )
    if (!headerName) return ''

    const cookie = headers[headerName]
    if (Array.isArray(cookie)) return cookie.join('; ')
    return typeof cookie === 'string' ? cookie : ''
  },

  cookieObjToString(cookie) {
    // 优化：使用预绑定的keys函数和for循环
    const cookieKeys = keys(cookie)
    const result = []

    // 优化：使用for循环和预分配数组
    for (let i = 0, len = cookieKeys.length; i < len; i++) {
      const key = cookieKeys[i]
      result[i] = `${encode(key)}=${encode(cookie[key])}`
    }

    return result.join('; ')
  },

  getRandom(num) {
    // 优化：简化随机数生成逻辑
    // 原逻辑看起来有问题，这里保持原意但优化性能
    var randomValue = random()
    var floorValue = floor(randomValue * 9 + 1)
    var powValue = Math.pow(10, num - 1)
    var randomNum = floor((randomValue + floorValue) * powValue)
    return randomNum
  },

  generateRandomChineseIP() {
    // 从预定义的中国 IP 段中按权重随机选择一个段，然后在该段内生成随机 IP
    const total = chinaIPRanges.totalCount || 0
    if (!total) {
      // 兜底：回退到旧逻辑（随机 116.x 前缀）
      const fallback = `116.${getRandomInt(25, 94)}.${generateIPSegment()}.${generateIPSegment()}`
      logger.info('Generated Random Chinese IP (fallback):', fallback)
      return fallback
    }

    // 选择一个全局随机偏移（[0, total)）
    let offset = Math.floor(random() * total)
    let chosen = null
    for (let i = 0; i < chinaIPRanges.length; i++) {
      const seg = chinaIPRanges[i]
      if (offset < seg.count) {
        chosen = seg
        break
      }
      offset -= seg.count
    }

    // 如果没有选中（理论上不应该发生），回退到最后一个段
    if (!chosen) chosen = chinaIPRanges[chinaIPRanges.length - 1]

    // 在段内随机生成一个 IP（使用段真实的数值范围）
    const segSize = chosen.end - chosen.start + 1
    const ipInt = chosen.start + Math.floor(random() * segSize)
    const ip = intToIp(ipInt)
    logger.info('Generated Random Chinese IP:', ip, 'from CIDR:', chosen.cidr)
    return ip
  },
  // 生成chainId的函数
  generateChainId(cookie) {
    const version = 'v1'
    const randomNum = Math.floor(Math.random() * 1e6)
    const deviceId =
      getCookieValue(cookie, 'sDeviceId') || 'unknown-' + randomNum
    const platform = 'web'
    const action = 'login'
    const timestamp = Date.now()

    return `${version}_${deviceId}_${platform}_${action}_${timestamp}`
  },

  generateDeviceId() {
    const hexChars = '0123456789ABCDEF'
    const chars = []
    for (let i = 0; i < 52; i++) {
      const randomIndex = Math.floor(Math.random() * hexChars.length)
      chars.push(hexChars[randomIndex])
    }
    return chars.join('')
  },
}

// 优化：预先绑定函数
function getRandomInt(min, max) {
  // 优化：简化计算
  return floor(random() * (max - min + 1)) + min
}

// 优化：预先绑定generateIPSegment函数引用
function generateIPSegment() {
  // 优化：内联常量
  return getRandomInt(1, 255)
}

// 进一步优化版本（如果需要更高性能）：
/*
const cookieToJsonOptimized = (function() {
  // 预编译trim函数
  const trim = String.prototype.trim
  
  return function(cookie) {
    if (!cookie) return {}
    
    const cookieArr = cookie.split(';')
    const obj = {}
    
    for (let i = 0, len = cookieArr.length; i < len; i++) {
      const item = cookieArr[i]
      const eqIndex = item.indexOf('=')
      
      if (eqIndex > 0 && eqIndex < item.length - 1) {
        const key = trim.call(item.substring(0, eqIndex))
        const value = trim.call(item.substring(eqIndex + 1))
        obj[key] = value
      }
    }
    return obj
  }
})()
*/

// 用于从cookie字符串中获取指定值的辅助函数
function getCookieValue(cookieStr, name) {
  if (!cookieStr) return ''

  if (typeof cookieStr === 'object') return cookieStr[name] || ''

  const cookies = '; ' + cookieStr
  const parts = cookies.split('; ' + name + '=')
  if (parts.length === 2) return parts.pop().split(';').shift()
  return ''
}
