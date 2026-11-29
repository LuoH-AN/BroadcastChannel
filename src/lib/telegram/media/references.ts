import type { CheerioAPI } from 'cheerio'
import type { ForwardedSource, MessageSelection, ReplyOptions } from '../types'
import { normalizeUrlAttribute } from '../url'

const forwardedSelector = '.tgme_widget_message_forwarded_from'
const forwardedNameClass = 'tgme_widget_message_forwarded_from_name'
const forwardedNameSelector = `.${forwardedNameClass}`

export function readForwardedSource(message: MessageSelection): ForwardedSource | undefined {
  const source = message.find(`${forwardedSelector} ${forwardedNameSelector}`).first()
  const name = source.text().trim()
  return name ? { name, href: source.attr('href') } : undefined
}

export function getReply($: CheerioAPI, message: MessageSelection, options: ReplyOptions): string {
  const { channel } = options
  const reply = message.find('.tgme_widget_message_reply')

  reply.wrapInner('<small></small>').wrapInner('<blockquote></blockquote>')

  const href = reply.attr('href')
  if (href) {
    const replyUrl = new URL(normalizeUrlAttribute(href), 'https://t.me')
    reply.attr('href', replyUrl.pathname.replace(new RegExp(`/${channel}/`, 'i'), '/posts/'))
  }

  return $.html(reply)
}

export async function getForwardedFrom(
  $: CheerioAPI,
  message: MessageSelection,
  loadSource?: () => Promise<ForwardedSource | undefined>,
): Promise<string> {
  const forwardedFrom = message.find(forwardedSelector).first()
  if (!forwardedFrom.length) {
    return ''
  }

  const current = forwardedFrom.find(forwardedNameSelector).first()
  if (!current.text().trim()) {
    const source = await loadSource?.()
    const href = source?.href || current.attr('href')
    const label = source?.name || (href ? 'Original post' : 'Source unavailable')
    const name = (href ? $('<a>') : $('<span>')).addClass(forwardedNameClass).text(label)
    if (href) {
      name.attr('href', href)
    }
    if (current.length) {
      current.replaceWith(name)
    }
    else {
      forwardedFrom.append(' ', name)
    }
  }

  for (const linkNode of forwardedFrom.find('a').toArray()) {
    const link = $(linkNode)
    const href = link.attr('href')

    if (href) {
      link.attr('href', normalizeUrlAttribute(href)).attr('target', '_blank').attr('rel', 'noopener')
    }
  }

  return $.html(forwardedFrom)
}
