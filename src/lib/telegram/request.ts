import type { GetChannelInfoParams } from '../../types'
import type { ForwardedSource, ForwardedSourceLoader, LoadedChannelDocument } from './types'
import * as cheerio from 'cheerio'
import { defineCachedFunction } from 'ocache'
import { $fetch } from 'ofetch'
import { getBooleanEnv, getEnv, getStaticProxy, getTelegramHost } from '../env'
import { readForwardedSource } from './media/references'

const forwardedSourceBudgetMs = 2000
const forwardedSourceConcurrency = 4

interface TelegramHtmlParams {
  host: string
  channel: string
  id?: string
  before?: string
  after?: string
  q?: string
  headers: Record<string, string>
  lookupTimeout?: number
}

function getRequiredEnv(name: string): string {
  const value = getEnv(import.meta.env, name)
  if (!value) {
    throw new Error(`Missing required env: ${name}`)
  }
  return value
}

export function getTelegramRequestHeaders(): Record<string, string> {
  return {
    'accept': 'text/html,application/xhtml+xml',
    'user-agent': 'BroadcastChannel/0.2.0',
  }
}

async function fetchTelegramHtml({ host, channel, id, before, after, q, headers, lookupTimeout }: TelegramHtmlParams): Promise<string> {
  const requestUrl = id
    ? `https://${host}/${channel}/${id}?embed=1&mode=tme`
    : `https://${host}/s/${channel}`

  return await $fetch<string, 'text'>(requestUrl, {
    headers,
    query: {
      before: before || undefined,
      after: after || undefined,
      q: q || undefined,
    },
    responseType: 'text',
    timeout: lookupTimeout ?? 15000,
    retry: lookupTimeout === undefined ? 3 : 0,
    retryDelay: 100,
  })
}

const loadTelegramHtml = defineCachedFunction(fetchTelegramHtml, {
  name: 'telegram-html',
  maxAge: 60 * 5,
  // A detached refresh has no Cloudflare waitUntil context and can leave a stuck pending promise.
  swr: false,
  getKey: ({ host, channel, id, before, after, q, lookupTimeout }) => JSON.stringify({
    host,
    channel,
    id: id || '',
    before: before || '',
    after: after || '',
    q: q || '',
    // A short-deadline lookup must not share an in-flight full page request.
    ...(lookupTimeout === undefined ? {} : { forwardedLookup: true }),
  }),
})

export function createForwardedSourceLoader(host: string, channel: string, fromEmbed = false): ForwardedSourceLoader {
  // Telegram can omit a forward's name in one view while still exposing it in
  // another. Bound the total wait and concurrency for this optional metadata.
  const lanes = Array.from({ length: forwardedSourceConcurrency }, () => Promise.resolve<ForwardedSource | undefined>(undefined))
  let nextLane = 0
  let deadline = 0

  return async (id) => {
    if (!/^[1-9]\d{0,14}$/.test(id)) {
      return undefined
    }

    deadline ||= Date.now() + forwardedSourceBudgetMs
    const lane = nextLane++ % lanes.length
    const source = lanes[lane]!.then(async () => {
      const history = { before: String(Number(id) + 1) }
      const views = fromEmbed ? [history] : [{ id }, history]
      const postKey = `${channel}/${id}`.toLowerCase()

      for (const [index, view] of views.entries()) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) {
          break
        }
        // Leave time for the second view if the embed times out.
        const lookupTimeout = index < views.length - 1 ? Math.min(remaining, 1000) : remaining
        const html = await loadTelegramHtml({ host, channel, ...view, headers: getTelegramRequestHeaders(), lookupTimeout }).catch(() => undefined)
        if (html) {
          const $ = cheerio.load(html, {}, false)
          const message = $('.tgme_widget_message').filter((_index, node) => $(node).attr('data-post')?.toLowerCase() === postKey)
          const attribution = readForwardedSource(message)
          if (attribution) {
            return attribution
          }
        }
      }
      return undefined
    }).catch(() => undefined)
    lanes[lane] = source
    return source
  }
}

export async function loadChannelDocument(
  params: GetChannelInfoParams & { id?: string } = {},
): Promise<LoadedChannelDocument> {
  const { before, after, q, id } = params
  const host = getTelegramHost(import.meta.env)
  const channel = getRequiredEnv('CHANNEL')
  const staticProxy = getStaticProxy(import.meta.env)
  const reactionsEnabled = getBooleanEnv(import.meta.env, 'REACTIONS')
  const html = await loadTelegramHtml({
    host,
    channel,
    id,
    before,
    after,
    q,
    headers: getTelegramRequestHeaders(),
  })

  return {
    $: cheerio.load(html, {}, false),
    channel,
    telegramHost: host,
    staticProxy,
    reactionsEnabled,
  }
}
