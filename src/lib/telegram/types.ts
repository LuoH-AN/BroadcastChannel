import type { AnyNode, Cheerio, CheerioAPI } from 'cheerio'

export type MessageSelection = Cheerio<AnyNode>

export interface StaticProxyOptions {
  staticProxy?: string
}

export interface IndexedStaticProxyOptions extends StaticProxyOptions {
  index?: number
}

export interface ReplyOptions {
  channel: string
}

export interface MessageAssetOptions extends IndexedStaticProxyOptions {
  id?: string
  title?: string
}

export interface ForwardedSource {
  name: string
  href?: string
}

export type ForwardedSourceLoader = (id: string) => Promise<ForwardedSource | undefined>

export interface ExtractPostOptions {
  channel: string
  telegramHost: string
  staticProxy: string
  index?: number
  reactionsEnabled?: boolean
  loadForwardedSource?: ForwardedSourceLoader
  /** Search term used to highlight matches inside post content. */
  q?: string
}

export interface LoadedChannelDocument {
  $: CheerioAPI
  channel: string
  telegramHost: string
  staticProxy: string
  reactionsEnabled?: boolean
}
