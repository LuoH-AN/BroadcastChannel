import type { ChannelInfo, GetChannelInfoParams, Post } from '../../types'
import { modifyHTMLContent } from './content'
import { extractPost } from './parse'
import { createForwardedSourceLoader, loadChannelDocument } from './request'
import { normalizeUrlAttribute } from './url'

export function isRenderablePost(post: Post | null | undefined): post is Post {
  return Boolean(post?.id && post.type === 'text' && post.content)
}

export async function getChannelPost(id: string): Promise<Post | null> {
  const { $, channel, telegramHost, staticProxy, reactionsEnabled } = await loadChannelDocument({ id })
  const loadForwardedSource = createForwardedSourceLoader(telegramHost, channel, true)
  const post = await extractPost($, null, { channel, telegramHost, staticProxy, reactionsEnabled, loadForwardedSource })

  return isRenderablePost(post) ? post : null
}

export async function getChannelInfo(params: GetChannelInfoParams = {}): Promise<ChannelInfo> {
  const { before = '', after = '', q = '' } = params
  const { $, channel, telegramHost, staticProxy, reactionsEnabled } = await loadChannelDocument({ before, after, q })
  const postNodes = $('.tgme_channel_history .tgme_widget_message_wrap').toArray()
  const avatar = $('.tgme_page_photo_image img').attr('src')
  const loadForwardedSource = createForwardedSourceLoader(telegramHost, channel)
  // Prefer recent posts for the optional lookups, while preserving media indices.
  const posts = (await Promise.all(
    postNodes.reverse().map((item, index) => extractPost($, item, {
      channel,
      telegramHost,
      staticProxy,
      index: postNodes.length - index - 1,
      reactionsEnabled,
      q,
      loadForwardedSource,
    })),
  )).filter(isRenderablePost)

  const channelInfo: ChannelInfo = {
    posts,
    title: $('.tgme_channel_info_header_title').text(),
    description: $('.tgme_channel_info_description').text(),
    descriptionHTML: (await modifyHTMLContent($, $('.tgme_channel_info_description'), { telegramHost, staticProxy })).html(),
    avatar: avatar ? normalizeUrlAttribute(avatar) : avatar,
  }

  return channelInfo
}
