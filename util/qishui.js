// ===================== 汽水音乐解灰 =====================
// 汽水音乐(抖音旗下 SodaMusic) 免费曲库取直链,作为第三方解灰音源。
// 全链路匿名可用(2026-12-16 实测):
//   1. Sug 搜索:  GET https://api.qishui.com/luna/pc/sug?q=<关键词>&suggest_type=track
//      → 返回 track 建议(带 track id)。搜索接口本身(/luna/search/*)被网关拒,
//      但 Sug 放行。
//   2. 取址:      GET https://api.qishui.com/luna/h5/track_v2?track_id=<id>&device_platform=web
//      → 返回 track_player.video_model(JSON 字符串),内含多档完整歌曲直链。
// 地址为 douyinvod.com 签名直链(约 24h 过期,audio/mp4,支持 Range),无需解密。
// 汽水侧 track id 是雪花 id,可能与网易 id 撞数字但语义无关,匹配靠 歌名/歌手。
const crypto = require('crypto')
const { URL, URLSearchParams } = require('url')
const axios = require('axios')
const logger = require('./logger')
const createOption = require('./option')

const QISHUI_API = 'https://api.qishui.com'
const QISHUI_APP_ID = '386088'
const QISHUI_APP_NAME = 'luna_pc'
const QISHUI_APP_VERSION = '3.7.0'
const QISHUI_CHANNEL = 'official'
const QISHUI_PACKAGE = 'com.soda.music'
const QISHUI_UA = `LunaPC/${QISHUI_APP_VERSION}(${QISHUI_CHANNEL})`
const QISHUI_WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const QISHUI_TIMEOUT = 4000

// 设备身份注册一次、模块级缓存(接口对同一 device 更友好)
let devicePromise = null

async function registerQishuiDevice() {
  const cdid = crypto.randomUUID()
  const payload = {
    header: {
      device_id: '',
      install_id: '',
      os: 'Windows',
      device_platform: 'PC',
      sdk_version: '1.0',
      sdk_version_code: 1,
      aid: Number(QISHUI_APP_ID),
      mc: '00:00:00:00:00:00',
      channel: QISHUI_CHANNEL,
      package: QISHUI_PACKAGE,
      language: 'zh-CN',
      app_version: QISHUI_APP_VERSION,
      os_version: 'Windows 10: 10.0',
      device_model: 'no detected',
      time_zone: 'Asia/Shanghai',
      tz_name: 'Asia/Shanghai',
      tz_offset: 0,
      resolution: 'no detected',
      app_region: 'cn',
      app_language: 'zh-CN',
      display_name: '汽水音乐',
      pc_uuid: cdid,
      pc_serial: '',
    },
    gen_time: Date.now(),
    magic_tag: 'ss_app_log',
  }
  const q = new URLSearchParams({
    aid: QISHUI_APP_ID,
    channel: QISHUI_CHANNEL,
    os: 'Windows',
    os_version: 'Windows 10: 10.0',
    device_platform: 'PC',
    app_version: QISHUI_APP_VERSION,
  })
  const res = await axios.post(
    `${QISHUI_API}/service/2/desktop/device_register/?${q}`,
    payload,
    {
      headers: { 'user-agent': QISHUI_UA, 'content-type': 'application/json' },
      timeout: QISHUI_TIMEOUT,
      responseType: 'text',
    },
  )
  let json = null
  try {
    json = JSON.parse(res.data)
  } catch (_) {}
  if (!json || !json.device_id_str) {
    throw new Error(
      `qishui device_register failed: ${res.status} ${String(res.data).slice(0, 160)}`,
    )
  }
  return {
    deviceId: String(json.device_id_str),
    installId: String(json.install_id_str || ''),
  }
}

function getQishuiDevice() {
  if (!devicePromise) devicePromise = registerQishuiDevice()
  return devicePromise
}

function qishuiCommonParams(device) {
  return {
    aid: QISHUI_APP_ID,
    app_name: QISHUI_APP_NAME,
    region: 'cn',
    geo_region: 'cn',
    os_region: 'cn',
    device_id: device.deviceId,
    iid: device.installId,
    version_name: QISHUI_APP_VERSION,
    version_code: QISHUI_APP_VERSION,
    channel: QISHUI_CHANNEL,
    build_mode: 'master',
    ac: 'wifi',
    tz_name: 'Asia/Shanghai',
    device_platform: 'windows',
    device_type: 'Windows',
    os_version: 'Windows 10 Pro',
    fp: device.deviceId,
  }
}

async function qishuiGet(path, query, headers = {}) {
  const url = new URL(path, QISHUI_API)
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null || v === '') continue
    url.searchParams.set(k, String(v))
  }
  const res = await axios.get(url.toString(), {
    headers: { accept: 'application/json', ...headers },
    timeout: QISHUI_TIMEOUT,
    responseType: 'text',
  })
  const text = String(res.data || '')
  if (!text) {
    throw new Error(`qishui empty body (http=${res.status}) ${path}`)
  }
  try {
    return JSON.parse(text)
  } catch (_) {
    throw new Error(`qishui non-json response (http=${res.status}) ${path}`)
  }
}

/** Sug 搜索(匿名):返回 track 建议 [{id,text}] */
async function qishuiSug(keyword, device) {
  const json = await qishuiGet(
    '/luna/pc/sug',
    {
      ...qishuiCommonParams(device),
      q: keyword,
      suggest_type: 'track',
      count: 20,
    },
    { 'user-agent': QISHUI_UA },
  )
  const out = []
  for (const s of json.sugs || []) {
    if (s.content_type === 'track' && s.entity && s.entity.track) {
      out.push({
        id: String(s.entity.track.id),
        text: String(s.suggestion || ''),
      })
    }
  }
  return out
}

/** h5 取址(匿名):返回 {name,artists,durationMs,videos:[{url,br,size,durationSec}]} */
async function qishuiTrackInfo(trackId) {
  const json = await qishuiGet(
    '/luna/h5/track_v2',
    { track_id: trackId, device_platform: 'web' },
    { 'user-agent': QISHUI_WEB_UA },
  )
  const track = json.track || {}
  const vm =
    json.track_player && json.track_player.video_model
      ? typeof json.track_player.video_model === 'string'
        ? JSON.parse(json.track_player.video_model)
        : json.track_player.video_model
      : null
  const videos = []
  if (vm) {
    for (const v of vm.video_list || []) {
      const url = v.main_url || v.backup_url
      if (!url) continue
      videos.push({
        url,
        br: Number((v.video_meta && v.video_meta.bitrate) || 0),
        size: Number((v.video_meta && v.video_meta.size) || 0),
        durationSec: Number(vm.video_duration || 0),
      })
    }
  }
  return {
    name: String(track.name || ''),
    artists: (track.artists || []).map((a) => String(a.name || '')),
    durationMs: Number(track.duration || 0),
    videos,
  }
}

/** 匹配打分:歌名必须沾边,且歌手必须对得上(防"同名不同歌"误配) */
function scoreMatch(neName, neArtists, qi) {
  const n = neName.toLowerCase()
  const qn = qi.name.toLowerCase()
  if (!n || !qn) return 0
  let nameScore = 0
  if (n === qn) nameScore = 4
  else if (n.includes(qn) || qn.includes(n)) nameScore = 2
  else return 0
  // 歌手一致性门槛:网易 34729301 "Daisy Lane"(Stereophonics)曾命中汽水
  // 同名不同歌 "DAISY LANE"(WrdUpB!),只对歌名会放错歌,必须核对歌手。
  // 任一侧缺歌手信息时才退化为仅按歌名匹配。
  if (neArtists.length && qi.artists.length) {
    const overlap = neArtists.some((a) => {
      const al = a.toLowerCase()
      return (
        al &&
        qi.artists.some((q) => {
          const ql = q.toLowerCase()
          return ql === al || ql.includes(al) || al.includes(ql)
        })
      )
    })
    if (!overlap) return 0
  }
  return nameScore + 2
}

/** 从取址结果挑完整曲目的最高码率直链;只有试听片段则返回 null */
function pickBestVideo(qi) {
  if (!qi.durationMs) return null
  const fullSec = qi.durationMs / 1000
  let best = null
  for (const v of qi.videos) {
    // 试听片段:URL 实际时长显著短于整曲时长,必须跳过(否则播放 30s 就断)
    if (v.durationSec && v.durationSec < fullSec * 0.85) continue
    if (!best || v.br > best.br) best = v
  }
  return best
}

/**
 * 汽水音乐解灰:按网易 歌名+歌手 搜索汽水并取完整直链。
 * @param {string|number} id 网易歌曲 id
 * @param {object} query 网易请求查询对象(仅用于 cookie/身份,不影响汽水)
 * @param {Function} request 网易模块注入的请求函数(用于拿歌名/歌手)
 * @returns {Promise<{code:number,message:string,data:object}|null>}
 */
async function qishuiMatch(id, query, request) {
  if (typeof request !== 'function') return null

  // 1. 网易歌曲详情 → 歌名/歌手(拿不到则放弃汽水,别凭 id 乱猜)
  let song = null
  try {
    const res = await request(
      '/api/v3/song/detail',
      { c: `[{"id":${id}}]` },
      createOption(query || {}, 'weapi'),
    )
    song = ((res && res.body && res.body.songs) || [])[0]
  } catch (error) {
    logger.debug &&
      logger.debug(
        `qishui: song detail miss for ${id}: ${error && error.message}`,
      )
  }
  if (!song || !song.name) return null
  const neName = String(song.name)
  const neArtists = (song.ar || [])
    .map((a) => String(a.name || '').trim())
    .filter(Boolean)

  // 2. 汽水 Sug 搜索(歌名 + 首位歌手)
  let sugs
  try {
    const device = await getQishuiDevice()
    sugs = await qishuiSug(
      [neName, ...neArtists.slice(0, 1)].join(' ').trim(),
      device,
    )
  } catch (error) {
    logger.debug &&
      logger.debug(`qishui: sug miss for ${id}: ${error && error.message}`)
    return null
  }

  // 3. 逐个候选取址并按歌名/歌手打分,取分数最高的完整直链
  let best = null
  let bestScore = 0
  for (const cand of sugs.slice(0, 6)) {
    try {
      const qi = await qishuiTrackInfo(cand.id)
      const video = pickBestVideo(qi)
      if (!video) continue
      const score = scoreMatch(neName, neArtists, qi)
      if (score > bestScore) {
        bestScore = score
        best = { qi, video, cand }
      }
    } catch (error) {
      logger.debug &&
        logger.debug(
          `qishui: track_v2 miss for ${cand.id}: ${error && error.message}`,
        )
    }
  }
  if (!best) return null

  return {
    code: 200,
    message: 'success',
    data: {
      url: best.video.url,
      source: 'qishui',
      br: best.video.br,
      size: best.video.size,
      name: best.qi.name,
      durationSec: best.video.durationSec,
      matchScore: bestScore,
      qishuiId: best.cand.id,
    },
  }
}

module.exports = {
  qishuiMatch,
  registerQishuiDevice,
  qishuiSug,
  qishuiTrackInfo,
}
