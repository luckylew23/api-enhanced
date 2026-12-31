const assert = require('assert')
const main = require('./main')
const util = require('./util/index.js')

describe('methods in server.js', () => {
  it('has serveNcmApi', () => {
    assert.strictEqual(typeof main.serveNcmApi, 'function')
  })

  it('has getModulesDefinitions', () => {
    assert.strictEqual(typeof main.getModulesDefinitions, 'function')
  })
})

describe('methods in module', () => {
  it('has activate_init_profile', () => {
    assert.strictEqual(typeof main.activate_init_profile, 'function')
  })
})

describe('unblock voice prompt guard', () => {
  it('recognizes known kuwo voice prompt url', () => {
    assert.strictEqual(
      util.isVoicePromptUrl(
        'https://kw-er.kuwo.cn/resource/30106/trackmedia/M5000004Gmy54cGDqK.mp3',
      ),
      true,
    )
    assert.strictEqual(
      util.isVoicePromptUrl('https://example.com/full.mp3'),
      false,
    )
  })

  it('rejects short voice prompt audio by size/br', () => {
    // 实测: kuwo M5000004Gmy54cGDqK.mp3 = 185336B / 128000bps ≈ 11.6s
    assert.strictEqual(
      util.isVoicePromptAudio({
        size: 185336,
        br: 128000,
        url: 'https://x/a.mp3',
      }),
      true,
    )
    // 无 br 时按绝对体积兜底(320k / 11s ≈ 440KB)
    assert.strictEqual(util.isVoicePromptAudio({ size: 481000 }), true)
  })

  it('keeps full songs', () => {
    // 实测: bodian M800002oNoGe3tMWG6.mp3 = 8829613B / 320000bps ≈ 220s
    assert.strictEqual(
      util.isVoicePromptAudio({
        size: 8829613,
        br: 320000,
        url: 'https://x/a.mp3',
      }),
      false,
    )
    // 拿不到体积时不误杀
    assert.strictEqual(
      util.isVoicePromptAudio({ url: 'https://x/a.mp3' }),
      false,
    )
  })

  it('blacklists known lx/resource prompt files', () => {
    assert.strictEqual(
      util.isVoicePromptUrl(
        'https://kw-bj.kuwo.cn/lx/resource/n3/97/75/3057408327.mp3',
      ),
      true,
    )
    assert.strictEqual(
      util.isVoicePromptUrl(
        'https://kw-bj.kuwo.cn/lx/resource/n3/49/43/1325645003.mp3',
      ),
      true,
    )
  })
})

describe('unblock duration guard', () => {
  // 合成 MPEG1 Layer3 单声道帧头 + Xing 头（帧数=10994 → 287.19s @44100Hz）
  function xingFrame(frames) {
    const buf = Buffer.alloc(40, 0)
    buf[0] = 0xff
    buf[1] = 0xfb // MPEG1 Layer3 无CRC
    buf[2] = 0x90 // 128k, 44100Hz
    buf[3] = 0xc0 // 单声道 → sideInfo=17
    buf.write('Xing', 21, 'latin1')
    buf.writeUInt32BE(1, 25) // flags: frames 存在
    buf.writeUInt32BE(frames, 29)
    return buf
  }

  it('parses Xing frame count to exact duration', () => {
    const dur = util.parseMp3Duration(xingFrame(10994), 4595651)
    assert.ok(Math.abs(dur - 287.19) < 0.1, `got ${dur}`)
    // 提示音 442 帧 ≈ 11.55s
    const promo = util.parseMp3Duration(xingFrame(442), 185336)
    assert.ok(Math.abs(promo - 11.55) < 0.1, `got ${promo}`)
  })

  it('falls back to CBR estimate without Xing', () => {
    const buf = Buffer.alloc(40, 0)
    buf[0] = 0xff
    buf[1] = 0xfb
    buf[2] = 0x90 // 128k
    buf[3] = 0xc0
    // 无 Xing，按 totalSize 估算：4595651*8/128000 ≈ 287.2s
    const dur = util.parseMp3Duration(buf, 4595651)
    assert.ok(Math.abs(dur - 287.2) < 0.5, `got ${dur}`)
  })

  it('returns 0 for non-mp3 / empty buffer', () => {
    assert.strictEqual(util.parseMp3Duration(Buffer.alloc(0), 0), 0)
    assert.strictEqual(util.parseMp3Duration(null, 100), 0)
  })

  it('isShortTrial only guards kuwo family with known duration', async () => {
    // 非酷我源 / 期望时长未知 → 放行（不探测）
    assert.strictEqual(
      await util.isShortTrial({ url: 'https://example.com/a.mp3' }, 269),
      false,
    )
    assert.strictEqual(
      await util.isShortTrial(
        { url: 'https://kw-er.kuwo.cn/a.mp3', size: 185336, br: 128000 },
        0,
      ),
      false,
    )
  })
})
