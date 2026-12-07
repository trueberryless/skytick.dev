import { cleanText, createList, createTask, splitMarkdownLink } from './values'
import type { ImportedList, ImportedTask } from './types'

const HEADING_RE = /^#{1,6}\s+(.+)$/
const LABEL_RE = /^([^:•\-*]{1,100}):$/
const ITEM_RE = /^(\s*)(?:[-*+]\s+|[•◦▪▫○●☐☑✓✔✅⬜]\s*|\d+[.)]\s+)?(?:\[([ xX])\]\s*)?(.*)$/
const DONE_BULLET_RE = /^\s*[☑✓✔✅]/

export function parseText(text: string, fallbackName: string): ImportedList[] {
  const lists: ImportedList[] = []
  let list: ImportedList | undefined
  let parent: ImportedTask | undefined
  let parentIndent = 0
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')

  for (const raw of lines) {
    const line = raw.replace(/\t/g, '  ')
    if (!line.trim()) continue
    const heading = HEADING_RE.exec(line.trim()) ?? LABEL_RE.exec(line.trim())
    if (heading) {
      list = createList(cleanText(heading[1]), 'text')
      lists.push(list)
      parent = undefined
      continue
    }
    const match = ITEM_RE.exec(line)!
    const { link, text: taskText } = splitMarkdownLink(cleanText(match[3]))
    if (!taskText) continue
    if (!list) {
      list = createList(fallbackName, 'text')
      lists.push(list)
    }
    const indent = match[1]!.length
    const task = createTask(taskText, {
      done: match[2]?.toLowerCase() === 'x' || DONE_BULLET_RE.test(line),
      link,
    })
    if (parent && indent > parentIndent) {
      parent.children.push(task)
      continue
    }
    list.tasks.push(task)
    parent = task
    parentIndent = indent
  }

  return lists.filter((l) => l.tasks.length)
}
