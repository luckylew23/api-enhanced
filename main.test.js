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
})
