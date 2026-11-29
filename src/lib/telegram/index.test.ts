import type { Post } from '../../types'
import { load } from 'cheerio'
import { $fetch } from 'ofetch'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizeContentHtml } from '../sanitize'
import { getChannelInfo, getChannelPost, isRenderablePost } from './index'

vi.mock('ofetch', () => ({ $fetch: vi.fn() }))

function createPost(overrides: Partial<Post> = {}): Post {
  return {
    id: '123',
    title: 'Title',
    type: 'text',
    datetime: '2026-01-02T03:04:05.000Z',
    tags: [],
    text: 'Text',
    content: '<p>Text</p>',
    reactions: [],
    ...overrides,
  }
}

describe('post renderability', () => {
  it('accepts text posts with an id and content', () => {
    expect(isRenderablePost(createPost())).toBe(true)
  })

  it('rejects posts without an id', () => {
    expect(isRenderablePost(createPost({ id: '' }))).toBe(false)
  })

  it('rejects posts without content', () => {
    expect(isRenderablePost(createPost({ content: '' }))).toBe(false)
  })

  it('rejects service posts', () => {
    expect(isRenderablePost(createPost({ type: 'service' }))).toBe(false)
  })

  it('rejects nullish posts', () => {
    expect(isRenderablePost(null)).toBe(false)
    expect(isRenderablePost(undefined)).toBe(false)
  })
})

const sourceClass = 'tgme_widget_message_forwarded_from_name'
const emptySource = `<span class="${sourceClass}"><span dir="auto"></span></span>`
const namedSource = `<a class="${sourceClass}" href="https://t.me/exampleorigin/7"><span dir="auto">Research &amp; Notes &lt;Archive&gt;</span></a>`

function messageHtml(channel: string, id: number, source?: string): string {
  const attribution = source === undefined
    ? ''
    : `<div class="tgme_widget_message_forwarded_from accent_color">Forwarded from&nbsp;${source}&nbsp;(<span class="tgme_widget_message_forwarded_from_author">Original author</span>)</div>`
  return `<div class="tgme_widget_message_wrap">
    <div class="tgme_widget_message" data-post="${channel}/${id}">
      ${attribution}<div class="tgme_widget_message_text js-message_text">Example post</div>
    </div>
  </div>`
}

function renderedSource(post: Post) {
  return load(sanitizeContentHtml(post.content))(`.${sourceClass}`)
}

describe('forwarded channel attribution', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetAllMocks()
  })

  it('recovers missing feed names from the same post without replacing existing attribution', async () => {
    const channel = 'ForwardingFeedTest'
    vi.stubEnv('CHANNEL', channel)
    vi.stubEnv('TELEGRAM_HOST', 't.me')
    const list = `https://t.me/s/${channel}`
    const embed = (id: number) => `https://t.me/${channel}/${id}?embed=1&mode=tme`
    const alreadyNamed = `<a class="${sourceClass}" href="https://t.me/anotherchannel/13">Already supplied</a>`
    vi.mocked($fetch).mockImplementation(async (url, options) => {
      if (url === embed(42)) {
        return messageHtml(channel, 42, namedSource)
      }
      if (url === embed(44)) {
        return messageHtml('OtherChannel', 44, namedSource)
      }
      if (url === list) {
        switch (options?.query?.before) {
          case '45':
            return messageHtml(channel, 44, namedSource)
          case '46':
            return messageHtml(channel, 44, namedSource)
          default:
            return `<section class="tgme_channel_history">
              ${messageHtml(channel, 42, emptySource)}${messageHtml(channel, 43, alreadyNamed)}${messageHtml(channel, 44, emptySource)}
              ${messageHtml(channel, 45, emptySource)}${messageHtml(channel, 46)}
            </section>`
        }
      }
      throw new Error('Post embed unavailable')
    })

    const { posts } = await getChannelInfo()
    const sources = posts.map(renderedSource)
    expect(posts.map(post => post.id)).toEqual(['46', '45', '44', '43', '42'])
    expect(sources.map(source => source.text())).toEqual([
      '',
      'Source unavailable',
      'Research & Notes <Archive>',
      'Already supplied',
      'Research & Notes <Archive>',
    ])
    expect(sources[2]?.attr('href')).toBe('https://t.me/exampleorigin/7')
    expect(sources[4]?.attr('rel')).toBe('noopener')
    expect(sources[4]?.parent().text()).toContain('(Original author)')
    expect(sources[1]?.attr('href')).toBeUndefined()
    expect(vi.mocked($fetch).mock.calls.map(([url, options]) => `${url}:${options?.query?.before ?? ''}`).sort()).toEqual([
      `${list}:`, `${list}:45`, `${list}:46`, `${embed(42)}:`, `${embed(44)}:`, `${embed(45)}:`,
    ].sort())
    expect($fetch).toHaveBeenCalledWith(embed(42), expect.objectContaining({ timeout: expect.any(Number), retry: 0 }))
  })

  it('restores the channel from history when an older post embed has an empty name', async () => {
    const channel = 'ForwardingDetailTest'
    vi.stubEnv('CHANNEL', channel)
    vi.stubEnv('TELEGRAM_HOST', 't.me')
    const embed = `https://t.me/${channel}/90?embed=1&mode=tme`
    const history = `https://t.me/s/${channel}`
    vi.mocked($fetch).mockImplementation(async (url, options) => {
      if (url === embed) {
        return messageHtml(channel, 90, emptySource)
      }
      if (url === history && options?.query?.before === '91') {
        return messageHtml(channel, 89, '<span>Not this post</span>') + messageHtml(channel, 90, namedSource)
      }
      throw new Error('Unexpected Telegram request')
    })

    const post = await getChannelPost('90')
    expect(post).not.toBeNull()
    expect(post && renderedSource(post).text()).toBe('Research & Notes <Archive>')
    expect(post && renderedSource(post).attr('href')).toBe('https://t.me/exampleorigin/7')
    expect($fetch).toHaveBeenCalledTimes(2)
  })
})
