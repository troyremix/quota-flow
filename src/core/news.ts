import {z} from 'zod'

export const official={
  codex:'https://developers.openai.com/codex/changelog/',
  gemini:'https://antigravity.google/docs/changelog',
}
const announcement=z.strictObject({
  title:z.string().trim().min(1).max(160).regex(/^[^<>\x00-\x1f]+$/),
  anchor:z.string().regex(/^(?:#[a-z0-9_-]+)?$/i).max(150),
  date:z.number().int().nonnegative(),
})
const result=z.strictObject({at:z.number().int().nonnegative(),items:z.array(announcement).max(5)})
export type Announcement=z.infer<typeof announcement>
export const newsResponse=z.strictObject({codex:result,gemini:result})
export type News=z.infer<typeof newsResponse>
